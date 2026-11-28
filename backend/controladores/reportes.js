// Consultas funcionales para la pestaña Reportes (Administrador).
// Combinan las DOS bases de datos:
//   - MySQL: GROUP BY, COUNT, SUM(CASE ...), JOIN, LEFT JOIN e IN (...)
//   - MongoDB: pipeline de agregación ($match, $group, $avg, $project, $sort)
// y se unen en el servidor por el id de la mascota.
const mongoose = require('mongoose');
const Mascota = require('../modelos/Mascota');
const Solicitud = require('../modelos/Solicitud');
const { enviarOk } = require('../utilidades/respuestas');
const { leerFiltroTexto } = require('../utilidades/validaciones');

// Trae de MongoDB los datos de varias mascotas y los deja en un Map por id
async function mascotasPorId(ids) {
  const mascotas = await Mascota.find({ _id: { $in: [...new Set(ids)] } })
    .select('nombre especie ciudad estado')
    .lean();
  return new Map(mascotas.map((m) => [String(m._id), m]));
}

// GET /api/reportes/solicitudes-por-mascota
// SQL: GROUP BY id_mascota con COUNT y SUM(CASE) · MongoDB: especie, ciudad y estado
async function solicitudesPorMascota(req, res) {
  const resumen = await Solicitud.resumenPorMascota();
  const mascotas = await mascotasPorId(resumen.map((r) => r.mascota_id));
  enviarOk(res, 200, resumen.map((r) => {
    const m = mascotas.get(r.mascota_id);
    return { ...r, especie: m?.especie ?? '—', ciudad: m?.ciudad ?? '—', estado: m?.estado ?? 'Eliminada' };
  }));
}

// GET /api/reportes/adopciones-por-ciudad
// SQL: solicitudes aprobadas · MongoDB: $match de esas mascotas + $group por ciudad
async function adopcionesPorCiudad(req, res) {
  const ids = await Solicitud.idsMascotasAdoptadas();
  const objectIds = ids.map((id) => new mongoose.Types.ObjectId(id));
  const datos = await Mascota.aggregate([
    { $match: { _id: { $in: objectIds } } },
    { $group: { _id: '$ciudad', adopciones: { $sum: 1 } } },
    { $project: { _id: 0, ciudad: '$_id', adopciones: 1 } },
    { $sort: { adopciones: -1, ciudad: 1 } },
  ]);
  enviarOk(res, 200, datos);
}

// GET /api/reportes/solicitudes-detalle?estado=Pendiente,Aprobada
// SQL: JOIN USUARIO + LEFT JOIN USUARIO (admin) + WHERE estado IN (...) · MongoDB: ciudad y especie
async function solicitudesDetalle(req, res) {
  const estados = (leerFiltroTexto(req.query, 'estado') || '')
    .split(',').map((e) => e.trim()).filter(Boolean);
  const filas = await Solicitud.detalle(estados);
  const mascotas = await mascotasPorId(filas.map((f) => f.id_mascota));
  enviarOk(res, 200, filas.map((f) => {
    const m = mascotas.get(f.id_mascota);
    return {
      solicitud_id: f.id_solicitud,
      fecha_solicitud: f.fecha_solicitud,
      estado_solicitud: f.estado_solicitud,
      usuario: f.usuario,
      correo: f.correo,
      resuelta_por: f.resuelta_por,
      mascota: f.mascota_nombre,
      especie: m?.especie ?? '—',
      ciudad: m?.ciudad ?? '—',
    };
  }));
}

// GET /api/reportes/mascotas-por-especie   (solo MongoDB: $group + $avg)
async function mascotasPorEspecie(req, res) {
  const datos = await Mascota.aggregate([
    {
      $group: {
        _id: '$especie',
        total: { $sum: 1 },
        disponibles: { $sum: { $cond: [{ $eq: ['$estado', 'Disponible'] }, 1, 0] } },
        adoptadas: { $sum: { $cond: [{ $eq: ['$estado', 'Adoptada'] }, 1, 0] } },
        edad_promedio: { $avg: '$edad_aprox' },
      },
    },
    {
      $project: {
        _id: 0, especie: '$_id', total: 1, disponibles: 1, adoptadas: 1,
        edad_promedio: { $round: ['$edad_promedio', 1] },
      },
    },
    { $sort: { total: -1 } },
  ]);
  enviarOk(res, 200, datos);
}

module.exports = { solicitudesPorMascota, adopcionesPorCiudad, solicitudesDetalle, mascotasPorEspecie };
