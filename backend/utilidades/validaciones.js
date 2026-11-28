// Funciones pequeñas para leer y validar lo que llega en body, query y params.
// Además de validar, evitan inyecciones: un atacante podría mandar {"correo": {"$gt": ""}}
// en vez de un texto; aquí exigimos el tipo correcto antes de tocar cualquier base de datos.
const AppError = require('./ErrorApp');
const { normalizarRut, validarRut } = require('./rut');

const REGEX_OBJECT_ID = /^[0-9a-fA-F]{24}$/;
const REGEX_ID_NUMERICO = /^[1-9][0-9]{0,9}$/;
const REGEX_CORREO = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const REGEX_TELEFONO = /^\+?[0-9 ]{7,15}$/;

// Id de MongoDB (mascotas)
function esObjectId(valor) {
  return typeof valor === 'string' && REGEX_OBJECT_ID.test(valor);
}

// Id numérico de MySQL (usuarios, solicitudes, notificaciones)
function esIdNumerico(valor) {
  return (typeof valor === 'string' && REGEX_ID_NUMERICO.test(valor))
    || (Number.isInteger(valor) && valor > 0);
}

// Copia solo los campos permitidos (evita que el cliente escriba campos que no corresponden).
function seleccionar(origen, permitidos) {
  const resultado = {};
  if (!origen || typeof origen !== 'object') return resultado;
  for (const campo of permitidos) {
    if (origen[campo] !== undefined) resultado[campo] = origen[campo];
  }
  return resultado;
}

// Exige un texto no vacío. Las contraseñas se piden con { recortar: false }.
function exigirTexto(valor, campo, { recortar = true } = {}) {
  if (typeof valor !== 'string' || valor.trim() === '') {
    throw AppError.badRequest('DATOS_INVALIDOS', `El campo "${campo}" es obligatorio y debe ser texto`, [
      { campo, mensaje: 'Obligatorio' },
    ]);
  }
  return recortar ? valor.trim() : valor;
}

// Lee un filtro de texto desde req.query. Devuelve undefined si no viene.
function leerFiltroTexto(query, nombre) {
  const valor = query[nombre];
  if (valor === undefined || valor === '') return undefined;
  if (typeof valor !== 'string') {
    throw AppError.badRequest('FILTRO_INVALIDO', `El filtro "${nombre}" debe ser un texto`);
  }
  return valor.trim() || undefined;
}

// Lee un filtro true/false desde req.query. Devuelve undefined si no viene.
function leerFiltroBooleano(query, nombre) {
  const valor = leerFiltroTexto(query, nombre);
  if (valor === undefined) return undefined;
  if (valor === 'true' || valor === '1') return true;
  if (valor === 'false' || valor === '0') return false;
  throw AppError.badRequest('FILTRO_INVALIDO', `El filtro "${nombre}" debe ser true o false`);
}

// Valida los datos de un usuario antes de llegar a MySQL (las reglas que antes hacía Mongoose).
// parcial = true: solo valida los campos que vienen (edición).
function validarUsuario(datos, { parcial = false } = {}) {
  const limpio = {};
  const detalles = [];
  const falta = (campo) => !parcial && (datos[campo] === undefined || datos[campo] === null || datos[campo] === '');

  if (datos.rut !== undefined || !parcial) {
    if (falta('rut') || typeof datos.rut !== 'string') detalles.push({ campo: 'rut', mensaje: 'El RUT es obligatorio' });
    else if (!validarRut(datos.rut)) detalles.push({ campo: 'rut', mensaje: 'El RUT no es válido' });
    else limpio.rut = normalizarRut(datos.rut);
  }

  if (datos.nombre !== undefined || !parcial) {
    const nombre = typeof datos.nombre === 'string' ? datos.nombre.trim() : '';
    if (nombre.length < 2) detalles.push({ campo: 'nombre', mensaje: 'El nombre es muy corto' });
    else if (nombre.length > 100) detalles.push({ campo: 'nombre', mensaje: 'El nombre es muy largo' });
    else limpio.nombre = nombre;
  }

  if (datos.correo !== undefined || !parcial) {
    const correo = typeof datos.correo === 'string' ? datos.correo.trim().toLowerCase() : '';
    if (!REGEX_CORREO.test(correo) || correo.length > 100) {
      detalles.push({ campo: 'correo', mensaje: 'El correo no tiene un formato válido' });
    } else limpio.correo = correo;
  }

  if (datos.telefono !== undefined && datos.telefono !== null && datos.telefono !== '') {
    const telefono = typeof datos.telefono === 'string' ? datos.telefono.trim() : '';
    if (!REGEX_TELEFONO.test(telefono)) detalles.push({ campo: 'telefono', mensaje: 'El teléfono no tiene un formato válido' });
    else limpio.telefono = telefono;
  } else if (datos.telefono === '' || datos.telefono === null) {
    limpio.telefono = null;
  }

  if (detalles.length > 0) {
    throw AppError.badRequest('DATOS_INVALIDOS', 'Hay datos inválidos en la solicitud', detalles);
  }
  return limpio;
}

module.exports = {
  esObjectId,
  esIdNumerico,
  seleccionar,
  exigirTexto,
  leerFiltroTexto,
  leerFiltroBooleano,
  validarUsuario,
};
