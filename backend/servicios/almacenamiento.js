// SERVICIO EN LA NUBE ADICIONAL: almacenamiento de fotos y videos en Cloudflare R2 (+ CDN).
//
// Toda la comunicación con el almacenamiento está aislada en este módulo (Control 3, 5.3).
// R2 implementa la API estándar de Amazon S3, así que para cambiar de proveedor solo se
// cambian las variables S3_ENDPOINT, S3_BUCKET, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY y
// S3_PUBLIC_URL, sin tocar controladores ni pantallas.
//
// Flujo: el backend entrega URLs FIRMADAS (válidas 10 minutos, solo para el Administrador) y
// el navegador sube los archivos DIRECTO a R2, sin pasar por Express. En MongoDB se guardan
// solo las claves de los objetos (ej. mascotas/<carpeta>/<foto>).
const crypto = require('crypto');
const { S3Client, PutObjectCommand, DeleteObjectCommand } = require('@aws-sdk/client-s3');
const { getSignedUrl } = require('@aws-sdk/s3-request-presigner');
const { almacenamiento: config } = require('../configuracion/variables');
const AppError = require('../utilidades/ErrorApp');

const MINUTOS_VALIDEZ = 10;
const MAX_FOTOS = 5;
const TIPOS_VIDEO = { 'video/mp4': 'mp4', 'video/webm': 'webm' };

// Cada foto se sube en dos variantes WebP generadas en el navegador (Control 3, S5)
const VARIANTES = { miniatura: '-400.webp', grande: '-1000.webp' };

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const REGEX_FOTO = new RegExp(`^mascotas/${UUID}/${UUID}$`);
const REGEX_VIDEO = new RegExp(`^mascotas/${UUID}/${UUID}\\.(mp4|webm)$`);

const configurado = () => Boolean(
  config.endpoint && config.bucket && config.accessKeyId && config.secretAccessKey && config.urlPublica
);

let cliente = null;
function obtenerCliente() {
  if (!configurado()) {
    throw AppError.unavailable(
      'ALMACENAMIENTO_NO_CONFIGURADO',
      'El almacenamiento de fotos (Cloudflare R2) no está configurado en el servidor'
    );
  }
  if (!cliente) {
    cliente = new S3Client({
      region: 'auto',
      endpoint: config.endpoint,
      credentials: { accessKeyId: config.accessKeyId, secretAccessKey: config.secretAccessKey },
      // Sin esto, las versiones nuevas del SDK agregan un checksum a la URL firmada
      // y la subida desde el navegador falla.
      requestChecksumCalculation: 'WHEN_REQUIRED',
      responseChecksumValidation: 'WHEN_REQUIRED',
    });
  }
  return cliente;
}

// URL firmada para subir UN archivo con PUT (solo acepta el tipo de contenido indicado)
async function generarUrlSubida(clave, tipoContenido) {
  const comando = new PutObjectCommand({ Bucket: config.bucket, Key: clave, ContentType: tipoContenido });
  return getSignedUrl(obtenerCliente(), comando, { expiresIn: MINUTOS_VALIDEZ * 60 });
}

// URL pública (CDN de Cloudflare) para mostrar un archivo en el navegador
function obtenerUrlPublica(clave) {
  if (!clave || !config.urlPublica) return null;
  return `${config.urlPublica}/${clave.split('/').map(encodeURIComponent).join('/')}`;
}

// Borra archivos (mejor esfuerzo: si uno falla, se registra y se sigue con los demás)
async function eliminarArchivos(claves) {
  const lista = (claves || []).filter(Boolean);
  if (lista.length === 0 || !configurado()) return;
  const resultados = await Promise.allSettled(
    lista.map((clave) => obtenerCliente().send(new DeleteObjectCommand({ Bucket: config.bucket, Key: clave })))
  );
  resultados.forEach((r, i) => {
    if (r.status === 'rejected') console.warn(`No se pudo borrar ${lista[i]} de R2:`, r.reason?.message);
  });
}

// Una foto se guarda como "clave base"; sus dos variantes son base-400.webp y base-1000.webp
function clavesDeFoto(base) {
  return Object.values(VARIANTES).map((sufijo) => base + sufijo);
}

function urlsDeFoto(base) {
  return {
    miniatura: obtenerUrlPublica(base + VARIANTES.miniatura),
    grande: obtenerUrlPublica(base + VARIANTES.grande),
  };
}

// Prepara las URLs firmadas de una subida: hasta 5 fotos (2 variantes c/u) y 1 video
async function prepararSubida({ fotos, tipoVideo }) {
  const carpeta = `mascotas/${crypto.randomUUID()}`;
  const resultado = { fotos: [], video: null, expiraEnMinutos: MINUTOS_VALIDEZ };

  for (let i = 0; i < fotos; i++) {
    const base = `${carpeta}/${crypto.randomUUID()}`;
    resultado.fotos.push({
      base,
      subida: {
        miniatura: await generarUrlSubida(base + VARIANTES.miniatura, 'image/webp'),
        grande: await generarUrlSubida(base + VARIANTES.grande, 'image/webp'),
      },
    });
  }

  if (tipoVideo) {
    const clave = `${carpeta}/${crypto.randomUUID()}.${TIPOS_VIDEO[tipoVideo]}`;
    resultado.video = { clave, subida: await generarUrlSubida(clave, tipoVideo) };
  }
  return resultado;
}

// Orígenes que el navegador necesita para mostrar y subir archivos (política CSP de helmet)
function origenesParaCsp() {
  const origenes = { mostrar: [], subir: [] };
  try {
    if (config.urlPublica) origenes.mostrar.push(new URL(config.urlPublica).origin);
    if (config.endpoint) {
      const url = new URL(config.endpoint);
      origenes.subir.push(url.origin, `${url.protocol}//${config.bucket}.${url.host}`);
    }
  } catch {
    console.warn('S3_ENDPOINT o S3_PUBLIC_URL no son URLs válidas');
  }
  return origenes;
}

module.exports = {
  MAX_FOTOS,
  TIPOS_VIDEO,
  REGEX_FOTO,
  REGEX_VIDEO,
  configurado,
  generarUrlSubida,
  obtenerUrlPublica,
  eliminarArchivos,
  clavesDeFoto,
  urlsDeFoto,
  prepararSubida,
  origenesParaCsp,
};
