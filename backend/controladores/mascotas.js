// RF02, RF03 (catálogo y filtros) y RF05 (mantenedor de mascotas).
// Las mascotas viven en MongoDB Atlas; sus fotos y video, en Cloudflare R2.
const Mascota = require('../modelos/Mascota');
const Solicitud = require('../modelos/Solicitud');
const almacenamiento = require('../servicios/almacenamiento');
const AppError = require('../utilidades/ErrorApp');
const { enviarOk } = require('../utilidades/respuestas');
const { leerPaginacion, armarPaginacion } = require('../utilidades/paginacion');
const {
  seleccionar,
  leerFiltroTexto,
  leerFiltroBooleano,
} = require('../utilidades/validaciones');

const CAMPOS_EDITABLES = [
  'nombre', 'especie', 'raza', 'sexo', 'edad_aprox', 'tamano',
  'ciudad', 'esterilizado', 'descripcion', 'fotos_keys', 'video_key',
];

async function buscarOFallar(id) {
  const mascota = await Mascota.findById(id);
  if (!mascota) throw AppError.notFound('MASCOTA_NO_ENCONTRADA', 'La mascota no existe');
  return mascota;
}

// Revisa que las claves de archivos tengan el formato que entrega el servidor
function validarArchivos(datos) {
  if (datos.fotos_keys !== undefined) {
    const ok = Array.isArray(datos.fotos_keys)
      && datos.fotos_keys.length <= almacenamiento.MAX_FOTOS
      && datos.fotos_keys.every((k) => typeof k === 'string' && almacenamiento.REGEX_FOTO.test(k));
    if (!ok) {
      throw AppError.badRequest('DATOS_INVALIDOS', 'Las fotos indicadas no son válidas', [
        { campo: 'fotos_keys', mensaje: `Máximo ${almacenamiento.MAX_FOTOS} claves entregadas por el servidor` },
      ]);
    }
  }
  if (datos.video_key !== undefined && datos.video_key !== null) {
    if (typeof datos.video_key !== 'string' || !almacenamiento.REGEX_VIDEO.test(datos.video_key)) {
      throw AppError.badRequest('DATOS_INVALIDOS', 'El video indicado no es válido', [
        { campo: 'video_key', mensaje: 'Clave entregada por el servidor' },
      ]);
    }
  }
}

// GET /api/mascotas  (público: solo las disponibles, filtros opcionales, paginado)
async function listarCatalogo(req, res) {
  const filtro = { estado: 'Disponible' };
  for (const campo of ['ciudad', 'especie', 'tamano', 'sexo']) {
    const valor = leerFiltroTexto(req.query, campo);
    if (valor) filtro[campo] = valor;
  }
  const esterilizado = leerFiltroBooleano(req.query, 'esterilizado');
  if (esterilizado !== undefined) filtro.esterilizado = esterilizado;

  const { page, limit, skip } = leerPaginacion(req.query);
  const [items, total] = await Promise.all([
    Mascota.find(filtro).sort({ fecha_ingreso: -1 }).skip(skip).limit(limit),
    Mascota.countDocuments(filtro),
  ]);
  enviarOk(res, 200, { items, paginacion: armarPaginacion(total, page, limit) });
}

// GET /api/mascotas/ciudades
async function listarCiudades(req, res) {
  const ciudades = await Mascota.distinct('ciudad', { estado: 'Disponible' });
  enviarOk(res, 200, ciudades.sort((a, b) => a.localeCompare(b, 'es')));
}

// GET /api/mascotas/gestion (Administrador: también las adoptadas)
async function listarGestion(req, res) {
  const filtro = {};
  for (const campo of ['estado', 'ciudad', 'especie']) {
    const valor = leerFiltroTexto(req.query, campo);
    if (valor) filtro[campo] = valor;
  }
  const { page, limit, skip } = leerPaginacion(req.query, 20);
  const [items, total] = await Promise.all([
    Mascota.find(filtro).sort({ fecha_modificacion: -1 }).skip(skip).limit(limit),
    Mascota.countDocuments(filtro),
  ]);
  enviarOk(res, 200, { items, paginacion: armarPaginacion(total, page, limit) });
}

// GET /api/mascotas/:id
async function obtener(req, res) {
  enviarOk(res, 200, await buscarOFallar(req.params.id));
}

// POST /api/mascotas/urls-subida  body: { "fotos": 3, "video": "video/mp4" }  (Administrador)
// Entrega URLs firmadas (10 min) para subir los archivos directo a Cloudflare R2.
async function urlsSubida(req, res) {
  const fotos = req.body?.fotos ?? 0;
  const tipoVideo = req.body?.video ?? null;
  if (!Number.isInteger(fotos) || fotos < 0 || fotos > almacenamiento.MAX_FOTOS) {
    throw AppError.badRequest('DATOS_INVALIDOS', `"fotos" debe ser un número entre 0 y ${almacenamiento.MAX_FOTOS}`);
  }
  if (tipoVideo !== null && !almacenamiento.TIPOS_VIDEO[tipoVideo]) {
    throw AppError.badRequest('DATOS_INVALIDOS', 'El video debe ser MP4 (video/mp4) o WebM (video/webm)');
  }
  if (fotos === 0 && !tipoVideo) {
    throw AppError.badRequest('DATOS_INVALIDOS', 'Indica al menos una foto o un video');
  }
  enviarOk(res, 200, await almacenamiento.prepararSubida({ fotos, tipoVideo }), 'URLs de subida generadas');
}

// POST /api/mascotas
async function crear(req, res) {
  const datos = seleccionar(req.body, CAMPOS_EDITABLES);
  validarArchivos(datos);
  const mascota = await Mascota.create(datos);
  enviarOk(res, 201, mascota, 'Mascota registrada correctamente');
}

// PUT /api/mascotas/:id  -> si cambian las fotos o el video, los archivos que ya no se usan
// se borran de R2 DESPUÉS de guardar (así nunca queda una ficha apuntando a algo borrado)
async function actualizar(req, res) {
  const mascota = await buscarOFallar(req.params.id);
  const datos = seleccionar(req.body, CAMPOS_EDITABLES);
  validarArchivos(datos);

  const antes = new Set(mascota.clavesDeArchivos());
  mascota.set(datos);
  await mascota.save();

  const ahora = new Set(mascota.clavesDeArchivos());
  await almacenamiento.eliminarArchivos([...antes].filter((clave) => !ahora.has(clave)));
  enviarOk(res, 200, mascota, 'Mascota actualizada correctamente');
}

// PATCH /api/mascotas/:id/estado
async function cambiarEstado(req, res) {
  const estado = req.body?.estado;
  if (typeof estado !== 'string') {
    throw AppError.badRequest('DATOS_INVALIDOS', 'Debes indicar el "estado" (Disponible o Adoptada)', [
      { campo: 'estado', mensaje: 'Obligatorio' },
    ]);
  }
  const mascota = await buscarOFallar(req.params.id);
  // Una mascota con postulaciones pendientes se adopta aprobando una de ellas (RF07)
  if (estado === 'Adoptada' && mascota.estado !== 'Adoptada'
      && await Solicitud.contarPendientesPorMascota(mascota.id) > 0) {
    throw AppError.conflict('TIENE_SOLICITUDES_PENDIENTES',
      'Esta mascota tiene solicitudes pendientes: apruébala desde la pestaña Solicitudes');
  }
  mascota.estado = estado;
  await mascota.save();
  enviarOk(res, 200, mascota, 'Estado de la mascota actualizado');
}

// DELETE /api/mascotas/:id  -> borrado FÍSICO en MongoDB + sus archivos en R2.
// Solo se permite si ninguna solicitud (tabla en MySQL) apunta a la mascota: así se protege
// el historial, igual que un ON DELETE RESTRICT entre las dos bases de datos.
async function eliminar(req, res) {
  const mascota = await buscarOFallar(req.params.id);
  const solicitudes = await Solicitud.contarPorMascota(mascota.id);
  if (solicitudes > 0) {
    throw AppError.conflict('MASCOTA_CON_SOLICITUDES',
      `No se puede eliminar: ${mascota.nombre} tiene ${solicitudes} solicitud(es) registradas. Cambia su estado en su lugar`);
  }
  const archivos = mascota.clavesDeArchivos();
  await Mascota.deleteOne({ _id: mascota._id });
  await almacenamiento.eliminarArchivos(archivos);
  enviarOk(res, 200, { id: mascota.id }, `Mascota ${mascota.nombre} eliminada`);
}

module.exports = {
  listarCatalogo,
  listarCiudades,
  listarGestion,
  obtener,
  urlsSubida,
  crear,
  actualizar,
  cambiarEstado,
  eliminar,
};
