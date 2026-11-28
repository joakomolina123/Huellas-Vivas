import axios from 'axios';

// La API está en el mismo sitio que la página (/api). En desarrollo, Vite la reenvía al puerto 3000.
const API_URL = import.meta.env.VITE_API_URL || '/api';

// withCredentials: el navegador envía solo la cookie de sesión (httpOnly).
// El token nunca se guarda ni se lee desde JavaScript.
const api = axios.create({ baseURL: API_URL, withCredentials: true });

// Saca el mensaje de error que manda el backend: { ok:false, error:{ mensaje, detalles } }
export function mensajeDeError(err) {
  const error = err.response?.data?.error;
  if (error) {
    const detalles = (error.detalles || []).map((d) => d.mensaje).join(', ');
    const mensaje = error.mensaje || 'Ocurrió un error';
    return detalles ? `${mensaje} (${detalles})` : mensaje;
  }
  if (err.code === 'ERR_NETWORK') return 'No hay conexión con el servidor. Intenta de nuevo en un momento.';
  return err.message || 'Ocurrió un error inesperado';
}

export default api;
