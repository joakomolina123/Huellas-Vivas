// BASE DE DATOS RELACIONAL (MySQL / TiDB Cloud) · tablas USUARIO y ROL.
// Aquí se verifican las credenciales y, en cada petición, el usuario dueño del token JWT.
// Todas las consultas son ENMASCARADAS: los datos viajan en marcadores "?".
const { consultar, consultarPagina } = require('../configuracion/mysql');

const ROLES = ['Usuario', 'Administrador'];

const COLUMNAS = `
  u.id_usuario, u.rut, u.nombre, u.correo, u.telefono, u.activo,
  r.nombre_rol AS rol, u.fecha_registro, u.fecha_modificacion`;

// Fila de MySQL -> objeto JSON (sin contraseña, nunca)
function aJson(fila) {
  if (!fila) return null;
  return {
    id: fila.id_usuario,
    rut: fila.rut,
    nombre: fila.nombre,
    correo: fila.correo,
    telefono: fila.telefono,
    activo: Boolean(fila.activo),
    rol: fila.rol,
    fecha_registro: fila.fecha_registro,
    fecha_modificacion: fila.fecha_modificacion,
  };
}

async function buscarPorId(id) {
  const filas = await consultar(
    `SELECT ${COLUMNAS} FROM USUARIO u JOIN ROL r ON r.id_rol = u.id_rol WHERE u.id_usuario = ?`,
    [id]
  );
  return aJson(filas[0]);
}

// Solo para el inicio de sesión: es la única consulta que lee el hash de la contraseña
async function buscarPorCorreoConClave(correo) {
  const filas = await consultar(
    `SELECT ${COLUMNAS}, u.contrasena FROM USUARIO u JOIN ROL r ON r.id_rol = u.id_rol WHERE u.correo = ?`,
    [correo]
  );
  if (!filas[0]) return null;
  return { ...aJson(filas[0]), contrasenaHash: filas[0].contrasena };
}

// INSERT con subconsulta: el id del rol se busca por su nombre en la tabla ROL
async function crear({ rut, nombre, correo, contrasenaHash, telefono = null, rol = 'Usuario', activo = true }) {
  const resultado = await consultar(
    `INSERT INTO USUARIO (rut, nombre, correo, contrasena, telefono, activo, id_rol)
     SELECT ?, ?, ?, ?, ?, ?, id_rol FROM ROL WHERE nombre_rol = ?`,
    [rut, nombre, correo, contrasenaHash, telefono, activo ? 1 : 0, rol]
  );
  return buscarPorId(resultado.insertId);
}

// Listado del mantenedor con filtros opcionales y paginación
async function listar({ activo, rol, page, limit }) {
  const condiciones = [];
  const valores = [];
  if (activo !== undefined) { condiciones.push('u.activo = ?'); valores.push(activo ? 1 : 0); }
  if (rol) { condiciones.push('r.nombre_rol = ?'); valores.push(rol); }
  const where = condiciones.length > 0 ? `WHERE ${condiciones.join(' AND ')}` : '';

  const [items, conteo] = await Promise.all([
    consultarPagina(
      `SELECT ${COLUMNAS} FROM USUARIO u JOIN ROL r ON r.id_rol = u.id_rol ${where}
       ORDER BY u.fecha_registro DESC, u.id_usuario DESC LIMIT ? OFFSET ?`,
      [...valores, limit, (page - 1) * limit]
    ),
    consultar(`SELECT COUNT(*) AS total FROM USUARIO u JOIN ROL r ON r.id_rol = u.id_rol ${where}`, valores),
  ]);
  return { items: items.map(aJson), total: Number(conteo[0].total) };
}

// UPDATE solo de los campos de contacto permitidos (los NOMBRES de columna vienen de esta
// lista fija, nunca del cliente; los VALORES van en marcadores "?")
const EDITABLES = ['nombre', 'correo', 'telefono'];
async function actualizarContacto(id, datos) {
  const campos = EDITABLES.filter((c) => datos[c] !== undefined);
  if (campos.length > 0) {
    await consultar(
      `UPDATE USUARIO SET ${campos.map((c) => `${c} = ?`).join(', ')} WHERE id_usuario = ?`,
      [...campos.map((c) => datos[c]), id]
    );
  }
  return buscarPorId(id);
}

async function cambiarActivo(id, activo) {
  await consultar('UPDATE USUARIO SET activo = ? WHERE id_usuario = ?', [activo ? 1 : 0, id]);
  return buscarPorId(id);
}

// Datos de contacto de varios usuarios (para enviar correos)
async function buscarContactos(ids) {
  if (ids.length === 0) return [];
  const marcadores = ids.map(() => '?').join(', ');
  return consultar(
    `SELECT id_usuario, nombre, correo FROM USUARIO WHERE id_usuario IN (${marcadores})`,
    ids
  );
}

module.exports = {
  ROLES,
  buscarPorId,
  buscarPorCorreoConClave,
  crear,
  listar,
  actualizarContacto,
  cambiarActivo,
  buscarContactos,
};
