// RF01: registro, inicio y cierre de sesión. Los usuarios están en MySQL.
// El rol NUNCA se recibe desde el cliente: toda cuenta nueva es "Usuario"
// (los administradores se crean con la carga de datos).
// El token JWT se entrega en una cookie httpOnly: no aparece en la respuesta JSON,
// ni en localStorage, ni en la URL, y JavaScript no lo puede leer.
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { jwtSecret, jwtExpiresIn } = require('../configuracion/variables');
const Usuario = require('../modelos/Usuario');
const AppError = require('../utilidades/ErrorApp');
const { enviarOk } = require('../utilidades/respuestas');
const { seleccionar, exigirTexto, validarUsuario } = require('../utilidades/validaciones');
const { guardarCookieSesion, borrarCookieSesion, leerCookieSesion } = require('../utilidades/cookieSesion');
const { usuarioDelToken } = require('../seguridad/verificarSesion');

const RONDAS_BCRYPT = 10;
const LARGO_MINIMO_CONTRASENA = 8;
// Hash de relleno: si el correo no existe igual se compara una clave, así la respuesta
// tarda lo mismo y no delata qué correos están registrados.
const HASH_DE_RELLENO = bcrypt.hashSync('clave-de-relleno-que-nadie-usa', RONDAS_BCRYPT);

function generarToken(usuario) {
  return jwt.sign({ sub: String(usuario.id), rol: usuario.rol }, jwtSecret, {
    algorithm: 'HS256',
    expiresIn: jwtExpiresIn,
  });
}

// POST /api/auth/registro
async function registrar(req, res) {
  const datos = validarUsuario(seleccionar(req.body, ['rut', 'nombre', 'correo', 'telefono']));
  const contrasena = exigirTexto(req.body?.contrasena, 'contrasena', { recortar: false });
  if (contrasena.length < LARGO_MINIMO_CONTRASENA) {
    throw AppError.badRequest('DATOS_INVALIDOS', 'La contraseña debe tener al menos 8 caracteres', [
      { campo: 'contrasena', mensaje: 'Mínimo 8 caracteres' },
    ]);
  }

  const usuario = await Usuario.crear({
    ...datos,
    contrasenaHash: await bcrypt.hash(contrasena, RONDAS_BCRYPT), // RNF03
  });
  guardarCookieSesion(res, generarToken(usuario));
  enviarOk(res, 201, { usuario }, 'Cuenta creada correctamente');
}

// POST /api/auth/login
async function iniciarSesion(req, res) {
  const correo = exigirTexto(req.body?.correo, 'correo').toLowerCase();
  const contrasena = exigirTexto(req.body?.contrasena, 'contrasena', { recortar: false });

  const usuario = await Usuario.buscarPorCorreoConClave(correo);
  const coincide = await bcrypt.compare(contrasena, usuario?.contrasenaHash || HASH_DE_RELLENO);
  // Mismo mensaje si falla el correo o la clave: no revela cuál de los dos está mal.
  if (!usuario || !coincide) {
    throw AppError.unauthorized('CREDENCIALES_INVALIDAS', 'Correo o contraseña incorrectos');
  }
  if (!usuario.activo) {
    throw AppError.forbidden('USUARIO_SUSPENDIDO', 'Tu cuenta está suspendida. Contacta al refugio');
  }

  const { contrasenaHash, ...publico } = usuario; // el hash nunca sale del servidor
  guardarCookieSesion(res, generarToken(publico));
  enviarOk(res, 200, { usuario: publico }, 'Sesión iniciada');
}

// POST /api/auth/logout
async function cerrarSesion(req, res) {
  borrarCookieSesion(res);
  enviarOk(res, 200, null, 'Sesión cerrada');
}

// GET /api/auth/sesion  (público) -> el frontend la usa al cargar la página para saber si
// hay alguien conectado. Responde { data: null } si no hay sesión, sin errores en consola.
async function sesionActual(req, res) {
  const token = leerCookieSesion(req);
  if (!token) return enviarOk(res, 200, null);
  try {
    return enviarOk(res, 200, await usuarioDelToken(token));
  } catch (error) {
    if (error.code && !error.status) throw error; // caída de la BD: que lo informe el manejador
    borrarCookieSesion(res);
    return enviarOk(res, 200, null);
  }
}

// GET /api/auth/perfil  (requiere sesión)
async function perfil(req, res) {
  enviarOk(res, 200, req.usuario);
}

module.exports = { registrar, iniciarSesion, cerrarSesion, sesionActual, perfil };
