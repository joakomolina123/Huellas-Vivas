import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import api, { mensajeDeError } from '../conexion/api';

const fecha = (valor) => (valor ? new Date(valor).toLocaleDateString('es-CL') : '—');

/* ---------- Notificaciones (tabla NOTIFICACION en MySQL: leer, marcar leída y eliminar) ---------- */
function Notificaciones({ avisar }) {
  const [items, setItems] = useState([]);

  const cargar = useCallback(() => {
    api.get('/notificaciones')
      .then((res) => setItems(res.data.data.items))
      .catch((err) => avisar('error', mensajeDeError(err)));
  }, [avisar]);
  useEffect(() => { cargar(); }, [cargar]);

  const accion = async (peticion) => {
    try { await peticion; cargar(); } catch (err) { avisar('error', mensajeDeError(err)); }
  };

  const noLeidas = items.filter((n) => !n.leida).length;

  return (
    <section className="card" style={{ marginTop: 16 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
        <h3>Notificaciones {noLeidas > 0 && <span className="contador">{noLeidas}</span>}</h3>
        {noLeidas > 0 && (
          <button className="btn-secondary" onClick={() => accion(api.patch('/notificaciones/leidas'))}>Marcar todas como leídas</button>
        )}
      </div>
      {items.length === 0 ? <p style={{ color: '#64748b', fontSize: 14 }}>No tienes notificaciones.</p> : (
        <ul style={{ listStyle: 'none', display: 'grid', gap: 8 }}>
          {items.map((n) => (
            <li key={n.id} className={`notificacion ${n.leida ? '' : 'no-leida'}`}>
              <div>
                <p style={{ fontSize: 14 }}>{n.mensaje}</p>
                <p style={{ fontSize: 12, color: '#64748b' }}>{new Date(n.fecha).toLocaleString('es-CL')}</p>
              </div>
              <span style={{ display: 'flex', gap: 6 }}>
                {!n.leida && <button className="btn-secondary" onClick={() => accion(api.patch(`/notificaciones/${n.id}/leida`))}>Leída</button>}
                <button className="btn-danger" onClick={() => accion(api.delete(`/notificaciones/${n.id}`))} aria-label="Eliminar notificación">Eliminar</button>
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export default function MisSolicitudes() {
  const [solicitudes, setSolicitudes] = useState([]);
  const [aviso, setAviso] = useState(null);
  const [porCancelar, setPorCancelar] = useState(null);
  const avisar = useCallback((tipo, texto) => setAviso({ tipo, texto }), []);

  const cargar = useCallback(() => {
    api.get('/solicitudes/mias')
      .then((res) => setSolicitudes(res.data.data))
      .catch((err) => avisar('error', mensajeDeError(err)));
  }, [avisar]);
  useEffect(() => { cargar(); }, [cargar]);

  // DELETE: retirar una postulación que sigue pendiente
  const cancelar = async () => {
    try {
      const res = await api.delete(`/solicitudes/${porCancelar.id}`);
      avisar('ok', res.data.mensaje);
      cargar();
    } catch (err) {
      avisar('error', mensajeDeError(err));
    } finally {
      setPorCancelar(null);
    }
  };

  return (
    <div style={{ maxWidth: 860, margin: '30px auto', padding: '0 20px' }}>
      <h2>Mis solicitudes</h2>
      {aviso && (
        <p style={{ marginTop: 12, padding: 10, borderRadius: 8, fontSize: 14,
          background: aviso.tipo === 'ok' ? '#dcfce7' : '#fee2e2', color: aviso.tipo === 'ok' ? '#15803d' : '#b91c1c' }}>
          {aviso.texto}
        </p>
      )}

      <Notificaciones avisar={avisar} />

      <div className="card" style={{ marginTop: 16, padding: 0, overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left' }}>
          <thead>
            <tr style={{ background: '#f4f6f8' }}>
              <th style={{ padding: 12 }}>Mascota</th>
              <th style={{ padding: 12 }}>Postulación</th>
              <th style={{ padding: 12 }}>Estado</th>
              <th style={{ padding: 12 }}>Resolución</th>
              <th style={{ padding: 12 }}></th>
            </tr>
          </thead>
          <tbody>
            {solicitudes.length === 0 ? (
              <tr><td colSpan="5" style={{ padding: 16 }}>Aún no has postulado a ninguna mascota.</td></tr>
            ) : solicitudes.map((s) => (
              <tr key={s.id} style={{ borderTop: '1px solid #eee' }}>
                <td style={{ padding: 12, fontWeight: 600 }}>
                  <Link to={`/mascota/${s.mascota.id}`} style={{ color: 'inherit' }}>{s.mascota.nombre}</Link>
                  {s.mascota.ciudad && <span style={{ display: 'block', fontWeight: 400, fontSize: 12, color: '#64748b' }}>{s.mascota.ciudad}</span>}
                </td>
                <td style={{ padding: 12, color: '#666' }}>{fecha(s.fecha_solicitud)}</td>
                <td style={{ padding: 12 }}>
                  <span className={`badge badge-${s.estado_solicitud.toLowerCase()}`}>{s.estado_solicitud}</span>
                </td>
                <td style={{ padding: 12, color: '#666', fontSize: 13 }}>{s.fecha_resolucion ? fecha(s.fecha_resolucion) : 'En revisión'}</td>
                <td style={{ padding: 12 }}>
                  {s.estado_solicitud === 'Pendiente' && (
                    <button className="btn-danger" onClick={() => setPorCancelar(s)}>Cancelar</button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {porCancelar && (
        <div className="modal-overlay">
          <div className="modal-card">
            <h3>Cancelar solicitud</h3>
            <p style={{ margin: '12px 0' }}>¿Quieres retirar tu postulación por <strong>{porCancelar.mascota.nombre}</strong>? Se eliminará del sistema.</p>
            <div style={{ display: 'flex', gap: 10 }}>
              <button className="btn-secondary" style={{ flex: 1 }} onClick={() => setPorCancelar(null)}>Volver</button>
              <button className="btn-danger" style={{ flex: 1 }} onClick={cancelar}>Sí, cancelar</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
