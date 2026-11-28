// Se registran con router.param('id', ...): comprueban el :id antes de llegar al controlador.
//  - validarObjectId: mascotas (MongoDB, 24 caracteres hexadecimales)
//  - validarIdNumerico: usuarios, solicitudes y notificaciones (MySQL, entero positivo)
const AppError = require('../utilidades/ErrorApp');
const { esObjectId, esIdNumerico } = require('../utilidades/validaciones');

function validarObjectId(req, res, next, valor) {
  if (!esObjectId(valor)) {
    throw AppError.badRequest('ID_INVALIDO', 'El identificador indicado no es válido');
  }
  next();
}

function validarIdNumerico(req, res, next, valor) {
  if (!esIdNumerico(valor)) {
    throw AppError.badRequest('ID_INVALIDO', 'El identificador indicado no es válido');
  }
  req.params.id = Number(valor);
  next();
}

module.exports = { validarObjectId, validarIdNumerico };
