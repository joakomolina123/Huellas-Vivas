import { createContext, useContext, useEffect, useState } from 'react';
import api from '../conexion/api';

const SesionContext = createContext(null);
export const useSesion = () => useContext(SesionContext);

// La sesión vive en una cookie httpOnly que pone el servidor: aquí solo se guardan los datos
// públicos del usuario (nombre y rol), nunca el token ni la contraseña.
export function SesionProvider({ children }) {
  const [usuario, setUsuario] = useState(null);
  const [cargando, setCargando] = useState(true);

  // Al abrir o recargar la página, pregunta al servidor si hay una sesión activa
  useEffect(() => {
    api.get('/auth/sesion')
      .then((res) => setUsuario(res.data.data))
      .catch(() => setUsuario(null))
      .finally(() => setCargando(false));
  }, []);

  const iniciarSesion = async (correo, contrasena) => {
    const res = await api.post('/auth/login', { correo, contrasena });
    setUsuario(res.data.data.usuario);
    return res.data.data.usuario;
  };

  const registrar = async (datos) => {
    const res = await api.post('/auth/registro', datos);
    setUsuario(res.data.data.usuario);
    return res.data.data.usuario;
  };

  const cerrarSesion = async () => {
    try { await api.post('/auth/logout'); } finally { setUsuario(null); }
  };

  return (
    <SesionContext.Provider value={{ usuario, cargando, iniciarSesion, registrar, cerrarSesion }}>
      {children}
    </SesionContext.Provider>
  );
}
