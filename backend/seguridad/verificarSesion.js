// Exige una sesión válida. El token JWT viaja en la cookie httpOnly "hv_sesion"
// (el navegador la envía solo; JavaScript no la puede leer).
// Con el "sub" del token se busca al usuario en la BASE DE DATOS RELACIONAL (MySQL):
// si ya no existe o fue suspendido, pierde el acceso al instante aunque el token no haya vencido.
const jwt = require('jsonwebtoken');
const { jwtSecret } = require('../configuracion/variables');
const Usuario = require('../modelos/Usuario');
const AppError = require('../utilidades/ErrorApp');
const { leerCookieSesion, borrarCookieSesion } = require('../utilidades/cookieSesion');

// Devuelve el usuario dueño del token o lanza el error correspondiente
async function usuarioDelToken(token) {
  const payload = jwt.verify(token, jwtSecret, { algorithms: ['HS256'] }); // si falla => 401
  const usuario = await Usuario.buscarPorId(Number(payload.sub));
  if (!usuario) throw AppError.unauthorized('TOKEN_INVALIDO', 'La sesión ya no es válida');
  if (!usuario.activo) {
    throw AppError.forbidden('USUARIO_SUSPENDIDO', 'Tu cuenta está suspendida. Contacta al refugio');
  }
  return usuario;
}

async function autenticar(req, res, next) {
  const token = leerCookieSesion(req);
  if (!token) {
    throw AppError.unauthorized('TOKEN_REQUERIDO', 'Debes iniciar sesión para realizar esta acción');
  }
  try {
    req.usuario = await usuarioDelToken(token);
  } catch (error) {
    borrarCookieSesion(res); // una cookie inválida o de una cuenta suspendida se descarta
    throw error;
  }
  next();
}

module.exports = autenticar;
module.exports.usuarioDelToken = usuarioDelToken;
