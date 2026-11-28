// RF04, RF07, RF08, RF10: solicitudes de adopción.
// La solicitud vive en MySQL y la mascota en MongoDB: este controlador une las dos bases.
const Mascota = require('../modelos/Mascota');
const Solicitud = require('../modelos/Solicitud');
const Usuario = require('../modelos/Usuario');
const correo = require('../servicios/correo');
const almacenamiento = require('../servicios/almacenamiento');
const AppError = require('../utilidades/ErrorApp');
const { enviarOk } = require('../utilidades/respuestas');
const { leerPaginacion, armarPaginacion } = require('../utilidades/paginacion');
const { esObjectId, leerFiltroTexto } = require('../utilidades/validaciones');

// Agrega a cada solicitud (MySQL) los datos actuales de su mascota (MongoDB)
async function adjuntarMascotas(solicitudes) {
  const ids = [...new Set(solicitudes.map((s) => s.mascota_id))];
  const mascotas = await Mascota.find({ _id: { $in: ids } });
  const porId = new Map(mascotas.map((m) => [m.id, m.toJSON()]));
  return solicitudes.map((s) => {
    const m = porId.get(s.mascota_id);
    return {
      ...s,
      mascota: m
        ? { id: m.id, nombre: m.nombre, especie: m.especie, ciudad: m.ciudad, estado: m.estado, foto_portada: m.foto_portada }
        : { id: s.mascota_id, nombre: s.mascota_nombre }, // por si la mascota ya no existe
    };
  });
}

// Envía los correos después del COMMIT, sin hacer esperar la respuesta
function avisarPorCorreo(afectados) {
  if (!correo.configurado() || afectados.length === 0) return;
  Usuario.buscarContactos(afectados.map((a) => a.id_usuario))
    .then((contactos) => {
      const porId = new Map(contactos.map((c) => [c.id_usuario, c]));
      return Promise.all(afectados.map((a) => {
        const c = porId.get(a.id_usuario);
        return c && correo.avisarCambioDeEstado({ correo: c.correo, nombre: c.nombre, mascota: a.mascota, estado: a.estado });
      }));
    })
    .catch((error) => console.warn('No se pudieron enviar los correos:', error.message));
}

// Control 3 (Riesgo 1): al adoptarse una mascota se liberan sus archivos en R2 para no pasar
// los 10 GB gratuitos. Se conserva solo la foto principal, para el historial del refugio.
function liberarArchivos(mascotaId) {
  (async () => {
    const mascota = await Mascota.findById(mascotaId);
    if (!mascota || (mascota.fotos_keys.length <= 1 && !mascota.video_key)) return;
    const antes = mascota.clavesDeArchivos();
    mascota.fotos_keys = mascota.fotos_keys.slice(0, 1);
    mascota.video_key = null;
    await mascota.save();
    const quedan = new Set(mascota.clavesDeArchivos());
    await almacenamiento.eliminarArchivos(antes.filter((clave) => !quedan.has(clave)));
  })().catch((error) => console.warn('No se pudieron liberar los archivos de la mascota:', error.message));
}

// POST /api/solicitudes  body: { "mascota": "<id>" }   (rol Usuario)
// El usuario sale del token: nadie puede postular en nombre de otra persona.
async function crear(req, res) {
  const mascotaId = req.body?.mascota;
  if (!esObjectId(mascotaId)) {
    throw AppError.badRequest('DATOS_INVALIDOS', 'Debes indicar el id de la mascota en el campo "mascota"', [
      { campo: 'mascota', mensaje: 'Id inválido' },
    ]);
  }

  const mascota = await Mascota.findById(mascotaId); // MongoDB
  if (!mascota) throw AppError.notFound('MASCOTA_NO_ENCONTRADA', 'La mascota no existe');
  if (mascota.estado !== 'Disponible') {
    throw AppError.conflict('MASCOTA_NO_DISPONIBLE', 'Esta mascota ya fue adoptada o no está disponible');
  }

  // RF10 (aviso amistoso; el índice único de MySQL cubre el caso de dos peticiones a la vez)
  if (await Solicitud.existePendiente(req.usuario.id, mascota.id)) {
    throw AppError.conflict('SOLICITUD_DUPLICADA', 'Ya tienes una solicitud pendiente para esta mascota');
  }

  const solicitud = await Solicitud.crear(req.usuario.id, { id: mascota.id, nombre: mascota.nombre }); // MySQL
  enviarOk(res, 201, solicitud, 'Solicitud enviada correctamente');
}

// GET /api/solicitudes/mias  -> historial del usuario (RF08)
async function listarMias(req, res) {
  const solicitudes = await Solicitud.listarDeUsuario(req.usuario.id);
  enviarOk(res, 200, await adjuntarMascotas(solicitudes));
}

// GET /api/solicitudes?estado=Pendiente&page=&limit=  (Administrador)
async function listarTodas(req, res) {
  const estado = leerFiltroTexto(req.query, 'estado');
  if (estado && !Solicitud.ESTADOS.includes(estado)) {
    throw AppError.badRequest('FILTRO_INVALIDO', 'El estado debe ser Pendiente, Aprobada o Rechazada');
  }
  const { page, limit } = leerPaginacion(req.query, 20);
  const { items, total } = await Solicitud.listarTodas({ estado, page, limit });
  enviarOk(res, 200, { items: await adjuntarMascotas(items), paginacion: armarPaginacion(total, page, limit) });
}

// PATCH /api/solicitudes/:id/aprobar  (Administrador) -> transacción, ver modelos/Solicitud.js
async function aprobar(req, res) {
  // Paso en MongoDB dentro de la transacción SQL: la mascota pasa a Adoptada solo si
  // seguía Disponible. Devuelve cómo deshacerlo por si el COMMIT de MySQL fallara.
  const marcarAdoptada = async (mascotaId) => {
    const cambio = await Mascota.updateOne({ _id: mascotaId, estado: 'Disponible' }, { estado: 'Adoptada' });
    if (cambio.modifiedCount !== 1) {
      throw AppError.conflict('MASCOTA_YA_ADOPTADA', 'La mascota ya fue adoptada o no está disponible');
    }
    return () => Mascota.updateOne({ _id: mascotaId, estado: 'Adoptada' }, { estado: 'Disponible' });
  };

  const { solicitud, rechazadas, afectados } = await Solicitud.aprobar(
    Number(req.params.id), req.usuario.id, marcarAdoptada
  );
  avisarPorCorreo(afectados);
  liberarArchivos(solicitud.mascota_id);
  enviarOk(res, 200, { solicitud, rechazadas },
    'Adopción aprobada. Las demás solicitudes pendientes de la mascota fueron rechazadas');
}

// PATCH /api/solicitudes/:id/rechazar  (Administrador)
async function rechazar(req, res) {
  const { solicitud, afectado } = await Solicitud.rechazar(Number(req.params.id), req.usuario.id);
  avisarPorCorreo([afectado]);
  enviarOk(res, 200, solicitud, 'Solicitud rechazada');
}

// DELETE /api/solicitudes/:id  (Usuario) -> retira su postulación mientras siga pendiente
async function cancelar(req, res) {
  await Solicitud.cancelar(Number(req.params.id), req.usuario.id);
  enviarOk(res, 200, { id: Number(req.params.id) }, 'Solicitud cancelada');
}

module.exports = { crear, listarMias, listarTodas, aprobar, rechazar, cancelar };
