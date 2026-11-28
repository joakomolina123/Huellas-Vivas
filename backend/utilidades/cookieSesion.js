// La sesión viaja en una COOKIE httpOnly, no en el navegador a la vista:
//  - httpOnly: JavaScript (y cualquier script malicioso) no puede leerla.
//  - El token nunca va en el cuerpo de las respuestas, ni en localStorage, ni en la URL.
//  - secure: en producción solo viaja por HTTPS.
//  - sameSite 'lax': otro sitio no puede usarla para hacer POST/PUT/PATCH/DELETE (CSRF).
const { esProduccion, jwtExpiresIn } = require('../configuracion/variables');

const NOMBRE_COOKIE = 'hv_sesion';

// "8h" -> milisegundos (acepta s, m, h, d o un número de segundos)
function duracionEnMs(texto) {
  const coincide = /^(\d+)\s*([smhd]?)$/.exec(String(texto).trim());
  if (!coincide) return 8 * 60 * 60 * 1000;
  const factor = { '': 1, s: 1, m: 60, h: 3600, d: 86400 }[coincide[2]];
  return Number(coincide[1]) * factor * 1000;
}

const opciones = {
  httpOnly: true,
  secure: esProduccion,
  sameSite: 'lax',
  path: '/',
};

function guardarCookieSesion(res, token) {
  res.cookie(NOMBRE_COOKIE, token, { ...opciones, maxAge: duracionEnMs(jwtExpiresIn) });
}

function borrarCookieSesion(res) {
  res.clearCookie(NOMBRE_COOKIE, opciones);
}

// Lee la cookie de la cabecera "Cookie" (sin librerías extra)
function leerCookieSesion(req) {
  const cabecera = req.headers.cookie;
  if (!cabecera) return null;
  for (const parte of cabecera.split(';')) {
    const indice = parte.indexOf('=');
    if (indice === -1) continue;
    const nombre = parte.slice(0, indice).trim();
    if (nombre === NOMBRE_COOKIE) {
      try {
        return decodeURIComponent(parte.slice(indice + 1).trim()) || null;
      } catch {
        return null;
      }
    }
  }
  return null;
}

module.exports = { NOMBRE_COOKIE, guardarCookieSesion, borrarCookieSesion, leerCookieSesion, duracionEnMs };
