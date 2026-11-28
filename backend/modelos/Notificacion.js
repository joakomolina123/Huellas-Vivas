// BASE DE DATOS RELACIONAL (MySQL / TiDB Cloud) · tabla NOTIFICACION.
// Avisos internos para el adoptante cuando su solicitud cambia de estado.
// CRUD completo: se CREAN al aprobar/rechazar, el usuario las LEE, las ACTUALIZA (marca como
// leídas) y las ELIMINA. Todas las consultas usan marcadores "?".
const { consultar } = require('../configuracion/mysql');
const AppError = require('../utilidades/ErrorApp');

function aJson(fila) {
  return {
    id: fila.id_notificacion,
    solicitud_id: fila.id_solicitud,
    mensaje: fila.mensaje,
    leida: Boolean(fila.leida),
    fecha: fila.fecha_creacion,
  };
}

// Se usa DENTRO de las transacciones de aprobar/rechazar (recibe la conexión de la transacción)
async function crear(conexion, usuarioId, solicitudId, mensaje) {
  await conexion.execute(
    'INSERT INTO NOTIFICACION (id_usuario, id_solicitud, mensaje) VALUES (?, ?, ?)',
    [usuarioId, solicitudId, mensaje.slice(0, 255)]
  );
}

async function listarDeUsuario(usuarioId) {
  const filas = await consultar(
    `SELECT id_notificacion, id_solicitud, mensaje, leida, fecha_creacion
     FROM NOTIFICACION WHERE id_usuario = ?
     ORDER BY fecha_creacion DESC, id_notificacion DESC LIMIT 50`,
    [usuarioId]
  );
  return filas.map(aJson);
}

async function contarNoLeidas(usuarioId) {
  const filas = await consultar(
    'SELECT COUNT(*) AS total FROM NOTIFICACION WHERE id_usuario = ? AND leida = 0',
    [usuarioId]
  );
  return Number(filas[0].total);
}

// UPDATE solo si la notificación es del usuario conectado
async function marcarLeida(id, usuarioId) {
  const resultado = await consultar(
    'UPDATE NOTIFICACION SET leida = 1 WHERE id_notificacion = ? AND id_usuario = ?',
    [id, usuarioId]
  );
  if (resultado.affectedRows === 0) {
    throw AppError.notFound('NOTIFICACION_NO_ENCONTRADA', 'La notificación no existe');
  }
}

async function marcarTodasLeidas(usuarioId) {
  const resultado = await consultar(
    'UPDATE NOTIFICACION SET leida = 1 WHERE id_usuario = ? AND leida = 0',
    [usuarioId]
  );
  return resultado.affectedRows;
}

// DELETE solo si la notificación es del usuario conectado
async function eliminar(id, usuarioId) {
  const resultado = await consultar(
    'DELETE FROM NOTIFICACION WHERE id_notificacion = ? AND id_usuario = ?',
    [id, usuarioId]
  );
  if (resultado.affectedRows === 0) {
    throw AppError.notFound('NOTIFICACION_NO_ENCONTRADA', 'La notificación no existe');
  }
}

module.exports = { crear, listarDeUsuario, contarNoLeidas, marcarLeida, marcarTodasLeidas, eliminar };
