// Conexión a la base de datos RELACIONAL (MySQL compatible: TiDB Cloud) con mysql2.
//
// CONSULTAS ENMASCARADAS: ninguna consulta de la API concatena datos del usuario en el texto
// SQL. Todos los valores viajan aparte, en marcadores "?" (consultas preparadas con
// pool.execute). Así un texto como  ' OR 1=1 --  se guarda como texto y nunca se ejecuta.
const mysql = require('mysql2/promise');
const { mysql: config } = require('./variables');

const pool = mysql.createPool({
  host: config.host,
  port: config.port,
  user: config.user,
  password: config.password,
  database: config.database,
  ssl: config.ssl ? { minVersion: 'TLSv1.2', rejectUnauthorized: true } : undefined,
  waitForConnections: true,
  connectionLimit: 5,
  enableKeepAlive: true, // evita cortes de conexión con bases en la nube
  timezone: 'Z', // todas las fechas se guardan y leen en UTC
});

// Cada conexión nueva trabaja en UTC, igual que MongoDB
pool.pool.on('connection', (conexion) => {
  conexion.query("SET time_zone = '+00:00'");
});

// undefined rompe las consultas preparadas: se convierte en NULL
const limpiar = (valores) => valores.map((v) => (v === undefined ? null : v));

// Consulta preparada: devuelve las filas (SELECT) o el resultado (INSERT/UPDATE/DELETE)
async function consultar(sql, valores = [], conexion = pool) {
  const [resultado] = await conexion.execute(sql, limpiar(valores));
  return resultado;
}

// Para listados con LIMIT/OFFSET: también usa marcadores "?" (mysql2 escapa cada valor),
// porque algunos servidores no aceptan LIMIT como parámetro de una consulta preparada.
async function consultarPagina(sql, valores = []) {
  const [filas] = await pool.query(sql, limpiar(valores));
  return filas;
}

async function obtenerConexion() {
  return pool.getConnection();
}

async function verificarConexion() {
  await consultar('SELECT 1 AS ok');
  console.log(`Conectado a MySQL (base: ${config.database})`);
}

async function estaConectada() {
  try {
    await consultar('SELECT 1 AS ok');
    return true;
  } catch {
    return false;
  }
}

module.exports = { pool, consultar, consultarPagina, obtenerConexion, verificarConexion, estaConectada };
