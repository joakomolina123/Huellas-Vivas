// BASE DE DATOS RELACIONAL (MySQL / TiDB Cloud) · tabla SOLICITUD_ADOPCION.
// Las solicitudes son el corazón transaccional del sistema: por eso viven en SQL, con
// llaves foráneas hacia USUARIO, transacciones ACID y bloqueos de fila (SELECT ... FOR UPDATE).
// Todas las consultas son ENMASCARADAS (marcadores "?").
const { consultar, consultarPagina, obtenerConexion } = require('../configuracion/mysql');
const Notificacion = require('./Notificacion');
const AppError = require('../utilidades/ErrorApp');

const ESTADOS = ['Pendiente', 'Aprobada', 'Rechazada'];

const COLUMNAS = `
  s.id_solicitud, s.fecha_solicitud, s.estado_solicitud, s.id_usuario, s.id_mascota,
  s.mascota_nombre, s.id_admin_resolucion, s.fecha_resolucion,
  a.nombre AS admin_nombre`;

function aJson(fila) {
  if (!fila) return null;
  const json = {
    id: fila.id_solicitud,
    fecha_solicitud: fila.fecha_solicitud,
    estado_solicitud: fila.estado_solicitud,
    usuario_id: fila.id_usuario,
    mascota_id: fila.id_mascota,
    mascota_nombre: fila.mascota_nombre,
    resuelta_por: fila.id_admin_resolucion ? { id: fila.id_admin_resolucion, nombre: fila.admin_nombre } : null,
    fecha_resolucion: fila.fecha_resolucion,
  };
  // Cuando la consulta trae los datos del postulante (JOIN con USUARIO)
  if (fila.usuario_nombre !== undefined) {
    json.usuario = {
      id: fila.id_usuario,
      nombre: fila.usuario_nombre,
      correo: fila.usuario_correo,
      telefono: fila.usuario_telefono,
    };
  }
  return json;
}

async function buscarPorId(id) {
  const filas = await consultar(
    `SELECT ${COLUMNAS} FROM SOLICITUD_ADOPCION s
     LEFT JOIN USUARIO a ON a.id_usuario = s.id_admin_resolucion
     WHERE s.id_solicitud = ?`,
    [id]
  );
  return aJson(filas[0]);
}

// RF10: ¿ya tiene una solicitud pendiente por esta mascota?
async function existePendiente(usuarioId, mascotaId) {
  const filas = await consultar(
    `SELECT COUNT(*) AS total FROM SOLICITUD_ADOPCION
     WHERE id_usuario = ? AND id_mascota = ? AND estado_solicitud = 'Pendiente'`,
    [usuarioId, mascotaId]
  );
  return Number(filas[0].total) > 0;
}

// RF04: crea la solicitud. Si llegan dos a la vez, el índice uq_solicitud_pendiente rechaza
// la segunda (error ER_DUP_ENTRY -> 409 SOLICITUD_DUPLICADA).
async function crear(usuarioId, mascota) {
  const resultado = await consultar(
    'INSERT INTO SOLICITUD_ADOPCION (id_usuario, id_mascota, mascota_nombre) VALUES (?, ?, ?)',
    [usuarioId, mascota.id, mascota.nombre]
  );
  return buscarPorId(resultado.insertId);
}

// RF08: historial del usuario, de la más nueva a la más antigua
async function listarDeUsuario(usuarioId) {
  const filas = await consultar(
    `SELECT ${COLUMNAS} FROM SOLICITUD_ADOPCION s
     LEFT JOIN USUARIO a ON a.id_usuario = s.id_admin_resolucion
     WHERE s.id_usuario = ?
     ORDER BY s.fecha_solicitud DESC, s.id_solicitud DESC`,
    [usuarioId]
  );
  return filas.map(aJson);
}

// RF07: listado del panel con el postulante (JOIN) y quién resolvió (LEFT JOIN)
async function listarTodas({ estado, page, limit }) {
  const where = estado ? 'WHERE s.estado_solicitud = ?' : '';
  const valores = estado ? [estado] : [];
  const [filas, conteo] = await Promise.all([
    consultarPagina(
      `SELECT ${COLUMNAS}, u.nombre AS usuario_nombre, u.correo AS usuario_correo, u.telefono AS usuario_telefono
       FROM SOLICITUD_ADOPCION s
       JOIN USUARIO u ON u.id_usuario = s.id_usuario
       LEFT JOIN USUARIO a ON a.id_usuario = s.id_admin_resolucion
       ${where}
       ORDER BY s.fecha_solicitud DESC, s.id_solicitud DESC LIMIT ? OFFSET ?`,
      [...valores, limit, (page - 1) * limit]
    ),
    consultar(`SELECT COUNT(*) AS total FROM SOLICITUD_ADOPCION s ${where}`, valores),
  ]);
  return { items: filas.map(aJson), total: Number(conteo[0].total) };
}

// Bloquea la solicitud (FOR UPDATE) y revisa que siga pendiente
async function bloquearPendiente(conexion, id) {
  const [filas] = await conexion.execute(
    `SELECT id_solicitud, id_usuario, id_mascota, mascota_nombre, estado_solicitud
     FROM SOLICITUD_ADOPCION WHERE id_solicitud = ? FOR UPDATE`,
    [id]
  );
  const solicitud = filas[0];
  if (!solicitud) throw AppError.notFound('SOLICITUD_NO_ENCONTRADA', 'La solicitud no existe');
  if (solicitud.estado_solicitud !== 'Pendiente') {
    throw AppError.conflict('SOLICITUD_YA_RESUELTA', 'La solicitud ya fue aprobada o rechazada');
  }
  return solicitud;
}

// RF07 + RNF02: aprobar una adopción. Es una TRANSACCIÓN SQL:
//   START TRANSACTION
//   1) SELECT ... FOR UPDATE de la solicitud y de las demás pendientes de esa mascota
//   2) UPDATE de la solicitud a 'Aprobada' (con el administrador y la fecha)
//   3) UPDATE de las demás pendientes a 'Rechazada'
//   4) INSERT de una notificación por cada postulante afectado
//   5) La mascota (en MongoDB) pasa de 'Disponible' a 'Adoptada'  -> función marcarAdoptada
//   COMMIT  (si algo falla antes: ROLLBACK y no se guarda nada)
// Como la mascota está en otra base de datos, si el COMMIT fallara después de cambiarla en
// MongoDB, se ejecuta la compensación (vuelve a 'Disponible') para no dejar datos a medias.
async function aprobar(id, adminId, marcarAdoptada) {
  const conexion = await obtenerConexion();
  let deshacerMongo = null;
  try {
    await conexion.beginTransaction();
    const solicitud = await bloquearPendiente(conexion, id);

    const [otras] = await conexion.execute(
      `SELECT id_solicitud, id_usuario FROM SOLICITUD_ADOPCION
       WHERE id_mascota = ? AND id_solicitud <> ? AND estado_solicitud = 'Pendiente' FOR UPDATE`,
      [solicitud.id_mascota, id]
    );

    await conexion.execute(
      `UPDATE SOLICITUD_ADOPCION
       SET estado_solicitud = 'Aprobada', id_admin_resolucion = ?, fecha_resolucion = NOW()
       WHERE id_solicitud = ?`,
      [adminId, id]
    );
    await conexion.execute(
      `UPDATE SOLICITUD_ADOPCION
       SET estado_solicitud = 'Rechazada', id_admin_resolucion = ?, fecha_resolucion = NOW()
       WHERE id_mascota = ? AND id_solicitud <> ? AND estado_solicitud = 'Pendiente'`,
      [adminId, solicitud.id_mascota, id]
    );

    await Notificacion.crear(conexion, solicitud.id_usuario, id,
      `¡Tu solicitud para adoptar a ${solicitud.mascota_nombre} fue aprobada! El refugio te contactará.`);
    for (const otra of otras) {
      await Notificacion.crear(conexion, otra.id_usuario, otra.id_solicitud,
        `Tu solicitud para adoptar a ${solicitud.mascota_nombre} no fue aprobada: la mascota ya encontró hogar.`);
    }

    deshacerMongo = await marcarAdoptada(solicitud.id_mascota);
    await conexion.commit();

    return {
      solicitud: await buscarPorId(id),
      rechazadas: otras.length,
      afectados: [
        { id_usuario: solicitud.id_usuario, estado: 'Aprobada', mascota: solicitud.mascota_nombre },
        ...otras.map((o) => ({ id_usuario: o.id_usuario, estado: 'Rechazada', mascota: solicitud.mascota_nombre })),
      ],
    };
  } catch (error) {
    await conexion.rollback().catch(() => {});
    if (deshacerMongo) await deshacerMongo().catch((e) => console.error('No se pudo compensar MongoDB:', e));
    throw error;
  } finally {
    conexion.release();
  }
}

// RF07: rechazar una solicitud pendiente (UPDATE + notificación en una transacción)
async function rechazar(id, adminId) {
  const conexion = await obtenerConexion();
  try {
    await conexion.beginTransaction();
    const solicitud = await bloquearPendiente(conexion, id);
    await conexion.execute(
      `UPDATE SOLICITUD_ADOPCION
       SET estado_solicitud = 'Rechazada', id_admin_resolucion = ?, fecha_resolucion = NOW()
       WHERE id_solicitud = ?`,
      [adminId, id]
    );
    await Notificacion.crear(conexion, solicitud.id_usuario, id,
      `Tu solicitud para adoptar a ${solicitud.mascota_nombre} no fue aprobada.`);
    await conexion.commit();
    return {
      solicitud: await buscarPorId(id),
      afectado: { id_usuario: solicitud.id_usuario, estado: 'Rechazada', mascota: solicitud.mascota_nombre },
    };
  } catch (error) {
    await conexion.rollback().catch(() => {});
    throw error;
  } finally {
    conexion.release();
  }
}

// DELETE: el usuario retira (cancela) su propia solicitud mientras siga pendiente.
// Las resueltas no se pueden borrar: son el historial del refugio.
async function cancelar(id, usuarioId) {
  const resultado = await consultar(
    `DELETE FROM SOLICITUD_ADOPCION
     WHERE id_solicitud = ? AND id_usuario = ? AND estado_solicitud = 'Pendiente'`,
    [id, usuarioId]
  );
  if (resultado.affectedRows === 1) return;

  const solicitud = await buscarPorId(id);
  if (!solicitud) throw AppError.notFound('SOLICITUD_NO_ENCONTRADA', 'La solicitud no existe');
  if (solicitud.usuario_id !== usuarioId) {
    throw AppError.forbidden('SIN_PERMISO', 'Solo puedes cancelar tus propias solicitudes');
  }
  throw AppError.conflict('SOLICITUD_YA_RESUELTA', 'Solo se pueden cancelar solicitudes pendientes');
}

// ¿Cuántas solicitudes (de cualquier estado) tiene una mascota? Para permitir borrarla.
async function contarPorMascota(mascotaId) {
  const filas = await consultar(
    'SELECT COUNT(*) AS total FROM SOLICITUD_ADOPCION WHERE id_mascota = ?',
    [mascotaId]
  );
  return Number(filas[0].total);
}

// ¿Tiene solicitudes pendientes? (antes de cambiar el estado de la mascota a mano)
async function contarPendientesPorMascota(mascotaId) {
  const filas = await consultar(
    "SELECT COUNT(*) AS total FROM SOLICITUD_ADOPCION WHERE id_mascota = ? AND estado_solicitud = 'Pendiente'",
    [mascotaId]
  );
  return Number(filas[0].total);
}

/* ---------------- Consultas de reportes (GROUP BY, JOIN, IN) ---------------- */

// Consulta 20 (parte SQL): solicitudes por mascota con COUNT y SUM(CASE ...)
async function resumenPorMascota() {
  const filas = await consultar(
    `SELECT id_mascota, MAX(mascota_nombre) AS nombre, COUNT(*) AS total,
            SUM(CASE WHEN estado_solicitud = 'Pendiente' THEN 1 ELSE 0 END) AS pendientes,
            SUM(CASE WHEN estado_solicitud = 'Aprobada' THEN 1 ELSE 0 END) AS aprobadas
     FROM SOLICITUD_ADOPCION
     GROUP BY id_mascota
     ORDER BY total DESC, nombre ASC`
  );
  return filas.map((f) => ({
    mascota_id: f.id_mascota,
    nombre: f.nombre,
    total: Number(f.total),
    pendientes: Number(f.pendientes),
    aprobadas: Number(f.aprobadas),
  }));
}

// Consulta 21 (parte SQL): ids de las mascotas con adopción aprobada
async function idsMascotasAdoptadas() {
  const filas = await consultar(
    "SELECT id_mascota FROM SOLICITUD_ADOPCION WHERE estado_solicitud = 'Aprobada'"
  );
  return filas.map((f) => f.id_mascota);
}

// Consulta 22: detalle con JOIN de USUARIO (postulante) y LEFT JOIN (administrador) + IN (...)
async function detalle(estados) {
  const validos = estados.filter((e) => ESTADOS.includes(e));
  const filtro = validos.length > 0
    ? `WHERE s.estado_solicitud IN (${validos.map(() => '?').join(', ')})`
    : '';
  const filas = await consultar(
    `SELECT s.id_solicitud, s.fecha_solicitud, s.estado_solicitud, s.id_mascota, s.mascota_nombre,
            u.nombre AS usuario, u.correo, a.nombre AS resuelta_por
     FROM SOLICITUD_ADOPCION s
     JOIN USUARIO u ON u.id_usuario = s.id_usuario
     LEFT JOIN USUARIO a ON a.id_usuario = s.id_admin_resolucion
     ${filtro}
     ORDER BY s.fecha_solicitud DESC
     LIMIT 100`,
    validos
  );
  return filas;
}

module.exports = {
  ESTADOS,
  buscarPorId,
  existePendiente,
  crear,
  listarDeUsuario,
  listarTodas,
  aprobar,
  rechazar,
  cancelar,
  contarPorMascota,
  contarPendientesPorMascota,
  resumenPorMascota,
  idsMascotasAdoptadas,
  detalle,
};
