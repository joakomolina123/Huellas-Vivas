// Lee y valida las variables de entorno UNA sola vez.
// El resto del código importa desde aquí y nunca usa process.env directamente.
require('dotenv').config();

const esProduccion = process.env.NODE_ENV === 'production';

// Sin estas variables la API no puede funcionar: falla al arrancar con un mensaje claro.
const obligatorias = ['MONGODB_URI', 'JWT_SECRET', 'MYSQL_HOST', 'MYSQL_USER', 'MYSQL_DATABASE'];

const faltantes = obligatorias.filter((nombre) => !process.env[nombre]);
if (faltantes.length > 0) {
  throw new Error(`Faltan variables de entorno obligatorias: ${faltantes.join(', ')}`);
}

if (esProduccion && process.env.JWT_SECRET.length < 32) {
  throw new Error('JWT_SECRET debe tener al menos 32 caracteres en producción');
}

const sinBarraFinal = (texto) => (texto || '').trim().replace(/\/+$/, '');

module.exports = {
  esProduccion,
  puerto: Number(process.env.PORT) || 3000,

  // Base de datos NoSQL (MongoDB Atlas): colección mascotas
  mongodbUri: process.env.MONGODB_URI,

  // Base de datos relacional (MySQL / TiDB Cloud): usuarios, solicitudes y notificaciones
  mysql: {
    host: process.env.MYSQL_HOST,
    port: Number(process.env.MYSQL_PORT) || 3306,
    user: process.env.MYSQL_USER,
    password: process.env.MYSQL_PASSWORD || '',
    database: process.env.MYSQL_DATABASE,
    // TiDB Cloud y la mayoría de los MySQL en la nube exigen conexión cifrada (TLS)
    ssl: process.env.MYSQL_SSL !== 'false',
  },

  // Sesión (JWT dentro de una cookie httpOnly)
  jwtSecret: process.env.JWT_SECRET,
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '8h',

  // Solo hace falta si el frontend se sirve desde OTRO dominio (en Render va en el mismo)
  origenesPermitidos: (process.env.CORS_ORIGIN || 'http://localhost:5173')
    .split(',')
    .map(sinBarraFinal)
    .filter(Boolean),

  // Servicio en la nube adicional: almacenamiento de objetos compatible con S3 (Cloudflare R2)
  almacenamiento: {
    endpoint: sinBarraFinal(process.env.S3_ENDPOINT),
    bucket: (process.env.S3_BUCKET || '').trim(),
    accessKeyId: (process.env.S3_ACCESS_KEY_ID || '').trim(),
    secretAccessKey: (process.env.S3_SECRET_ACCESS_KEY || '').trim(),
    urlPublica: sinBarraFinal(process.env.S3_PUBLIC_URL),
  },

  // Notificaciones por correo (Brevo). Si no se configuran, solo hay notificaciones internas.
  correo: {
    apiKey: (process.env.BREVO_API_KEY || '').trim(),
    remitente: (process.env.CORREO_REMITENTE || '').trim(),
    nombreRemitente: (process.env.CORREO_NOMBRE || 'Huellas Vivas').trim(),
  },
  urlPublica: sinBarraFinal(process.env.URL_PUBLICA),
};
