// Notificaciones internas del adoptante (MySQL). Siempre sobre las del usuario conectado.
const Notificacion = require('../modelos/Notificacion');
const { enviarOk } = require('../utilidades/respuestas');

// GET /api/notificaciones
async function listar(req, res) {
  const [items, noLeidas] = await Promise.all([
    Notificacion.listarDeUsuario(req.usuario.id),
    Notificacion.contarNoLeidas(req.usuario.id),
  ]);
  enviarOk(res, 200, { items, no_leidas: noLeidas });
}

// GET /api/notificaciones/no-leidas  (para el contador del menú)
async function contarNoLeidas(req, res) {
  enviarOk(res, 200, { no_leidas: await Notificacion.contarNoLeidas(req.usuario.id) });
}

// PATCH /api/notificaciones/:id/leida
async function marcarLeida(req, res) {
  await Notificacion.marcarLeida(Number(req.params.id), req.usuario.id);
  enviarOk(res, 200, { id: Number(req.params.id) }, 'Notificación marcada como leída');
}

// PATCH /api/notificaciones/leidas  (todas)
async function marcarTodasLeidas(req, res) {
  const cantidad = await Notificacion.marcarTodasLeidas(req.usuario.id);
  enviarOk(res, 200, { actualizadas: cantidad }, 'Notificaciones marcadas como leídas');
}

// DELETE /api/notificaciones/:id
async function eliminar(req, res) {
  await Notificacion.eliminar(Number(req.params.id), req.usuario.id);
  enviarOk(res, 200, { id: Number(req.params.id) }, 'Notificación eliminada');
}

module.exports = { listar, contarNoLeidas, marcarLeida, marcarTodasLeidas, eliminar };
