// RF06: mantenedor de usuarios (solo Administrador). Datos en MySQL.
const Usuario = require('../modelos/Usuario');
const AppError = require('../utilidades/ErrorApp');
const { enviarOk } = require('../utilidades/respuestas');
const { leerPaginacion, armarPaginacion } = require('../utilidades/paginacion');
const { seleccionar, leerFiltroTexto, leerFiltroBooleano, validarUsuario } = require('../utilidades/validaciones');

async function buscarOFallar(id) {
  const usuario = await Usuario.buscarPorId(id);
  if (!usuario) throw AppError.notFound('USUARIO_NO_ENCONTRADO', 'El usuario no existe');
  return usuario;
}

// GET /api/usuarios?activo=true&rol=Usuario&page=&limit=
async function listar(req, res) {
  const activo = leerFiltroBooleano(req.query, 'activo');
  const rol = leerFiltroTexto(req.query, 'rol');
  if (rol && !Usuario.ROLES.includes(rol)) {
    throw AppError.badRequest('FILTRO_INVALIDO', 'El rol debe ser Usuario o Administrador');
  }
  const { page, limit } = leerPaginacion(req.query, 20);
  const { items, total } = await Usuario.listar({ activo, rol, page, limit });
  enviarOk(res, 200, { items, paginacion: armarPaginacion(total, page, limit) });
}

// PUT /api/usuarios/:id  -> solo datos de contacto (nombre, correo, teléfono)
async function actualizar(req, res) {
  const id = Number(req.params.id);
  await buscarOFallar(id);
  const datos = validarUsuario(seleccionar(req.body, ['nombre', 'correo', 'telefono']), { parcial: true });
  const usuario = await Usuario.actualizarContacto(id, datos);
  enviarOk(res, 200, usuario, 'Usuario actualizado correctamente');
}

// PATCH /api/usuarios/:id/estado  body: { "activo": false }  (suspender o reactivar)
async function cambiarEstado(req, res) {
  const id = Number(req.params.id);
  const { activo } = req.body || {};
  if (typeof activo !== 'boolean') {
    throw AppError.badRequest('DATOS_INVALIDOS', 'El campo "activo" debe ser true o false', [
      { campo: 'activo', mensaje: 'Debe ser booleano' },
    ]);
  }
  if (id === req.usuario.id && activo === false) {
    throw AppError.conflict('AUTOSUSPENSION', 'No puedes suspender tu propia cuenta');
  }
  await buscarOFallar(id);
  const usuario = await Usuario.cambiarActivo(id, activo);
  enviarOk(res, 200, usuario, activo ? 'Cuenta reactivada' : 'Cuenta suspendida');
}

module.exports = { listar, actualizar, cambiarEstado };
