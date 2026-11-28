import { useCallback, useEffect, useState } from 'react';
import api, { mensajeDeError } from '../conexion/api';
import { MAX_FOTOS, MAX_VIDEO_MB, prepararFotos, subirArchivos, validarVideo } from '../conexion/archivos';
import { useSesion } from '../contexto/Sesion.jsx';

const celda = { padding: 10, textAlign: 'left' };
const campo = { padding: 8, borderRadius: 6, border: '1px solid #cbd5e1', width: '100%' };
const NUEVA = { nombre: '', especie: 'Perro', raza: '', sexo: 'Macho', edad_aprox: '', tamano: 'Mediano', ciudad: '', esterilizado: false, descripcion: '' };
const fecha = (valor) => (valor ? new Date(valor).toLocaleDateString('es-CL') : '—');

function Tabla({ columnas, filas }) {
  return (
    <div className="card" style={{ padding: 0, overflowX: 'auto', marginBottom: 20 }}>
      <table style={{ width: '100%', borderCollapse: 'collapse' }}>
        <thead><tr style={{ background: '#f4f6f8' }}>{columnas.map((c) => <th key={c} style={celda}>{c}</th>)}</tr></thead>
        <tbody>
          {filas.length === 0
            ? <tr><td colSpan={columnas.length} style={celda}>Sin datos.</td></tr>
            : filas.map((f, i) => <tr key={i} style={{ borderTop: '1px solid #eee' }}>{f.map((v, j) => <td key={j} style={celda}>{v}</td>)}</tr>)}
        </tbody>
      </table>
    </div>
  );
}

function Confirmar({ titulo, texto, boton, alConfirmar, alCancelar }) {
  return (
    <div className="modal-overlay">
      <div className="modal-card">
        <h3>{titulo}</h3>
        <p style={{ margin: '12px 0' }}>{texto}</p>
        <div style={{ display: 'flex', gap: 10 }}>
          <button className="btn-secondary" style={{ flex: 1 }} onClick={alCancelar}>Volver</button>
          <button className="btn-danger" style={{ flex: 1 }} onClick={alConfirmar}>{boton}</button>
        </div>
      </div>
    </div>
  );
}

/* ---------- Pestaña 1: solicitudes (RF07, MySQL) ---------- */
function Solicitudes({ avisar }) {
  const [items, setItems] = useState([]);
  const [filtro, setFiltro] = useState('Pendiente');

  const cargar = useCallback(() => {
    api.get('/solicitudes', { params: filtro ? { estado: filtro, limit: 50 } : { limit: 50 } })
      .then((res) => setItems(res.data.data.items))
      .catch((err) => avisar('error', mensajeDeError(err)));
  }, [filtro, avisar]);
  useEffect(() => { cargar(); }, [cargar]);

  const resolver = async (id, accion) => {
    try {
      const res = await api.patch(`/solicitudes/${id}/${accion}`);
      avisar('ok', res.data.mensaje);
      cargar();
    } catch (err) { avisar('error', mensajeDeError(err)); }
  };

  return (
    <>
      <select value={filtro} onChange={(e) => setFiltro(e.target.value)} style={{ ...campo, width: 200, marginBottom: 12 }}>
        <option value="">Todas</option><option>Pendiente</option><option>Aprobada</option><option>Rechazada</option>
      </select>
      <Tabla columnas={['Mascota', 'Postulante', 'Contacto', 'Fecha', 'Estado', 'Resuelta por', 'Acciones']}
        filas={items.map((s) => [
          s.mascota?.nombre || s.mascota_nombre,
          s.usuario?.nombre,
          <span style={{ fontSize: 13 }}>{s.usuario?.correo}<br />{s.usuario?.telefono}</span>,
          fecha(s.fecha_solicitud),
          <span className={`badge badge-${s.estado_solicitud.toLowerCase()}`}>{s.estado_solicitud}</span>,
          s.resuelta_por ? <span style={{ fontSize: 13 }}>{s.resuelta_por.nombre}<br />{fecha(s.fecha_resolucion)}</span> : '—',
          s.estado_solicitud === 'Pendiente' && (
            <span style={{ display: 'flex', gap: 6 }}>
              <button className="btn-primary" onClick={() => resolver(s.id, 'aprobar')}>Aprobar</button>
              <button className="btn-danger" onClick={() => resolver(s.id, 'rechazar')}>Rechazar</button>
            </span>
          ),
        ])} />
    </>
  );
}

/* ---------- Pestaña 2: mantenedor de mascotas (RF05, MongoDB + fotos en Cloudflare R2) ---------- */
function Mascotas({ avisar }) {
  const [items, setItems] = useState([]);
  const [form, setForm] = useState(NUEVA);
  const [editandoId, setEditandoId] = useState(null);
  const [fotosActuales, setFotosActuales] = useState([]); // [{ base, miniatura }] ya guardadas en R2
  const [videoActual, setVideoActual] = useState(null); // { clave, url }
  const [nuevasFotos, setNuevasFotos] = useState([]); // File[]
  const [nuevoVideo, setNuevoVideo] = useState(null); // File
  const [progreso, setProgreso] = useState(null); // 0..100 mientras sube
  const [porEliminar, setPorEliminar] = useState(null);
  const [claveInputs, setClaveInputs] = useState(0); // para limpiar los <input type="file">

  const cargar = useCallback(() => {
    api.get('/mascotas/gestion', { params: { limit: 50 } })
      .then((res) => setItems(res.data.data.items))
      .catch((err) => avisar('error', mensajeDeError(err)));
  }, [avisar]);
  useEffect(() => { cargar(); }, [cargar]);

  const limpiar = () => {
    setForm(NUEVA); setEditandoId(null); setFotosActuales([]); setVideoActual(null);
    setNuevasFotos([]); setNuevoVideo(null); setProgreso(null); setClaveInputs((k) => k + 1);
  };

  const cambiar = (e) => {
    const { name, value, type, checked } = e.target;
    setForm({ ...form, [name]: type === 'checkbox' ? checked : value });
  };

  const elegirFotos = (e) => {
    const archivos = [...e.target.files];
    if (fotosActuales.length + archivos.length > MAX_FOTOS) {
      avisar('error', `Máximo ${MAX_FOTOS} fotos por mascota (ya tiene ${fotosActuales.length})`);
      e.target.value = '';
      return;
    }
    setNuevasFotos(archivos);
  };

  const elegirVideo = (e) => {
    const archivo = e.target.files[0] || null;
    const error = validarVideo(archivo);
    if (error) { avisar('error', error); e.target.value = ''; return; }
    setNuevoVideo(archivo);
  };

  const guardar = async (e) => {
    e.preventDefault();
    try {
      let subidas = { fotos_keys: [], video_key: null };
      if (nuevasFotos.length > 0 || nuevoVideo) {
        setProgreso(0);
        const fotos = await prepararFotos(nuevasFotos); // WebP de 400 y 1000 px en el navegador
        subidas = await subirArchivos({ fotos, video: nuevoVideo }, setProgreso); // directo a R2
      }
      const datos = {
        ...form,
        edad_aprox: form.edad_aprox === '' ? null : Number(form.edad_aprox),
        raza: form.raza || null,
        descripcion: form.descripcion || null,
        fotos_keys: [...fotosActuales.map((f) => f.base), ...subidas.fotos_keys],
        video_key: nuevoVideo ? subidas.video_key : (videoActual?.clave ?? null),
      };
      if (editandoId) await api.put(`/mascotas/${editandoId}`, datos);
      else await api.post('/mascotas', datos);
      avisar('ok', editandoId ? 'Mascota actualizada' : 'Mascota registrada');
      limpiar();
      cargar();
    } catch (err) {
      setProgreso(null);
      avisar('error', mensajeDeError(err));
    }
  };

  const editar = (m) => {
    limpiar();
    setEditandoId(m.id);
    setForm({
      nombre: m.nombre, especie: m.especie, raza: m.raza || '', sexo: m.sexo, edad_aprox: m.edad_aprox ?? '',
      tamano: m.tamano || 'Mediano', ciudad: m.ciudad, esterilizado: m.esterilizado, descripcion: m.descripcion || '',
    });
    setFotosActuales((m.fotos_keys || []).map((base, i) => ({ base, miniatura: m.fotos?.[i]?.miniatura })));
    setVideoActual(m.video_key ? { clave: m.video_key, url: m.video_url } : null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const cambiarEstado = async (m) => {
    try {
      await api.patch(`/mascotas/${m.id}/estado`, { estado: m.estado === 'Disponible' ? 'Adoptada' : 'Disponible' });
      cargar();
    } catch (err) { avisar('error', mensajeDeError(err)); }
  };

  const eliminar = async () => {
    try {
      const res = await api.delete(`/mascotas/${porEliminar.id}`);
      avisar('ok', res.data.mensaje);
      if (editandoId === porEliminar.id) limpiar();
      cargar();
    } catch (err) { avisar('error', mensajeDeError(err)); }
    finally { setPorEliminar(null); }
  };

  const subiendo = progreso !== null;

  return (
    <>
      <form className="card" onSubmit={guardar} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10, marginBottom: 20 }}>
        <h3 style={{ gridColumn: '1 / -1' }}>{editandoId ? `Editando a ${form.nombre}` : 'Agregar mascota'}</h3>
        <input style={campo} name="nombre" placeholder="Nombre" value={form.nombre} onChange={cambiar} required />
        <select style={campo} name="especie" value={form.especie} onChange={cambiar}>{['Perro', 'Gato', 'Conejo', 'Ave', 'Otro'].map((x) => <option key={x}>{x}</option>)}</select>
        <input style={campo} name="raza" placeholder="Raza" value={form.raza} onChange={cambiar} />
        <select style={campo} name="sexo" value={form.sexo} onChange={cambiar}><option>Macho</option><option>Hembra</option></select>
        <input style={campo} type="number" min="0" max="40" name="edad_aprox" placeholder="Edad (años)" value={form.edad_aprox} onChange={cambiar} />
        <select style={campo} name="tamano" value={form.tamano} onChange={cambiar}><option>Pequeño</option><option>Mediano</option><option>Grande</option></select>
        <input style={campo} name="ciudad" placeholder="Ciudad" value={form.ciudad} onChange={cambiar} required />
        <label style={{ display: 'flex', gap: 6, alignItems: 'center' }}><input type="checkbox" name="esterilizado" checked={form.esterilizado} onChange={cambiar} /> Esterilizado</label>
        <textarea style={{ ...campo, gridColumn: '1 / -1' }} name="descripcion" placeholder="Descripción" value={form.descripcion} onChange={cambiar} />

        {/* Archivos: se suben directo a Cloudflare R2; en MongoDB solo quedan sus claves */}
        <div style={{ gridColumn: '1 / -1' }}>
          <p className="etiqueta-campo">Fotos ({fotosActuales.length + nuevasFotos.length} de {MAX_FOTOS})</p>
          {fotosActuales.length > 0 && (
            <div className="fotos-actuales">
              {fotosActuales.map((f) => (
                <figure key={f.base}>
                  <img src={f.miniatura} alt="" />
                  <button type="button" className="btn-danger" onClick={() => setFotosActuales(fotosActuales.filter((x) => x.base !== f.base))} aria-label="Quitar foto">✕</button>
                </figure>
              ))}
            </div>
          )}
          <input key={`fotos-${claveInputs}`} type="file" accept="image/*" multiple onChange={elegirFotos}
            disabled={fotosActuales.length >= MAX_FOTOS || subiendo} />
        </div>
        <div style={{ gridColumn: '1 / -1' }}>
          <p className="etiqueta-campo">Video (MP4 o WebM, máx. {MAX_VIDEO_MB} MB)</p>
          {videoActual && !nuevoVideo && (
            <p style={{ fontSize: 13, marginBottom: 6 }}>
              Tiene video. <button type="button" className="btn-secondary" onClick={() => setVideoActual(null)}>Quitar video</button>
            </p>
          )}
          <input key={`video-${claveInputs}`} type="file" accept="video/mp4,video/webm" onChange={elegirVideo} disabled={subiendo} />
        </div>

        {subiendo && (
          <div style={{ gridColumn: '1 / -1' }}>
            <div className="barra-progreso"><div style={{ width: `${progreso}%` }} /></div>
            <p style={{ fontSize: 13, color: '#64748b' }}>Subiendo archivos a Cloudflare R2... {progreso}%</p>
          </div>
        )}

        <div style={{ gridColumn: '1 / -1', display: 'flex', gap: 8 }}>
          <button className="btn-primary" disabled={subiendo}>{editandoId ? 'Guardar cambios' : 'Agregar mascota'}</button>
          {editandoId && <button type="button" className="btn-secondary" onClick={limpiar} disabled={subiendo}>Cancelar</button>}
        </div>
      </form>

      <Tabla columnas={['Foto', 'Nombre', 'Especie', 'Ciudad', 'Estado', 'Acciones']}
        filas={items.map((m) => [
          m.foto_portada ? <img src={m.foto_portada} alt="" className="miniatura-tabla" /> : <span className="miniatura-tabla vacia">🐾</span>,
          m.nombre, m.especie, m.ciudad,
          <span className={`badge badge-${m.estado.toLowerCase()}`}>{m.estado}</span>,
          <span style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            <button className="btn-secondary" onClick={() => editar(m)}>Editar</button>
            <button className="btn-secondary" onClick={() => cambiarEstado(m)}>Marcar {m.estado === 'Disponible' ? 'adoptada' : 'disponible'}</button>
            <button className="btn-danger" onClick={() => setPorEliminar(m)}>Eliminar</button>
          </span>,
        ])} />

      {porEliminar && (
        <Confirmar titulo="Eliminar mascota" boton="Sí, eliminar"
          texto={`Se borrará la ficha de ${porEliminar.nombre} y sus fotos. Solo es posible si no tiene solicitudes registradas.`}
          alConfirmar={eliminar} alCancelar={() => setPorEliminar(null)} />
      )}
    </>
  );
}

/* ---------- Pestaña 3: mantenedor de usuarios (RF06, MySQL) ---------- */
function Usuarios({ avisar }) {
  const { usuario: yo } = useSesion();
  const [items, setItems] = useState([]);
  const [filtro, setFiltro] = useState('');
  const [editando, setEditando] = useState(null); // { id, nombre, correo, telefono }

  const cargar = useCallback(() => {
    api.get('/usuarios', { params: { limit: 50, ...(filtro ? { activo: filtro } : {}) } })
      .then((res) => setItems(res.data.data.items))
      .catch((err) => avisar('error', mensajeDeError(err)));
  }, [filtro, avisar]);
  useEffect(() => { cargar(); }, [cargar]);

  const guardar = async (e) => {
    e.preventDefault();
    try {
      const { id, nombre, correo, telefono } = editando;
      const res = await api.put(`/usuarios/${id}`, { nombre, correo, telefono });
      avisar('ok', res.data.mensaje);
      setEditando(null);
      cargar();
    } catch (err) { avisar('error', mensajeDeError(err)); }
  };

  const cambiarEstado = async (u) => {
    try {
      const res = await api.patch(`/usuarios/${u.id}/estado`, { activo: !u.activo });
      avisar('ok', res.data.mensaje);
      cargar();
    } catch (err) { avisar('error', mensajeDeError(err)); }
  };

  return (
    <>
      <select value={filtro} onChange={(e) => setFiltro(e.target.value)} style={{ ...campo, width: 200, marginBottom: 12 }}>
        <option value="">Todas las cuentas</option><option value="true">Activas</option><option value="false">Suspendidas</option>
      </select>
      <Tabla columnas={['Nombre', 'RUT', 'Contacto', 'Rol', 'Estado', 'Acciones']}
        filas={items.map((u) => [
          u.nombre, u.rut,
          <span style={{ fontSize: 13 }}>{u.correo}<br />{u.telefono || '—'}</span>,
          u.rol,
          <span className={`badge ${u.activo ? 'badge-aprobada' : 'badge-rechazada'}`}>{u.activo ? 'Activa' : 'Suspendida'}</span>,
          <span style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            <button className="btn-secondary" onClick={() => setEditando({ id: u.id, nombre: u.nombre, correo: u.correo, telefono: u.telefono || '' })}>Editar</button>
            {u.id !== yo?.id && (
              <button className={u.activo ? 'btn-danger' : 'btn-secondary'} onClick={() => cambiarEstado(u)}>{u.activo ? 'Suspender' : 'Reactivar'}</button>
            )}
          </span>,
        ])} />

      {editando && (
        <div className="modal-overlay">
          <form className="modal-card" onSubmit={guardar}>
            <h3 style={{ marginBottom: 12 }}>Editar contacto</h3>
            <input style={{ ...campo, marginBottom: 10 }} value={editando.nombre} placeholder="Nombre" required
              onChange={(e) => setEditando({ ...editando, nombre: e.target.value })} />
            <input style={{ ...campo, marginBottom: 10 }} type="email" value={editando.correo} placeholder="Correo" required
              onChange={(e) => setEditando({ ...editando, correo: e.target.value })} />
            <input style={{ ...campo, marginBottom: 14 }} value={editando.telefono} placeholder="Teléfono (+56912345678)"
              onChange={(e) => setEditando({ ...editando, telefono: e.target.value })} />
            <div style={{ display: 'flex', gap: 10 }}>
              <button type="button" className="btn-secondary" style={{ flex: 1 }} onClick={() => setEditando(null)}>Cancelar</button>
              <button className="btn-primary" style={{ flex: 1 }}>Guardar</button>
            </div>
          </form>
        </div>
      )}
    </>
  );
}

/* ---------- Pestaña 4: reportes (consultas SQL + agregaciones de MongoDB) ---------- */
function Reportes({ avisar }) {
  const [r, setR] = useState({});

  useEffect(() => {
    const rutas = ['solicitudes-por-mascota', 'adopciones-por-ciudad', 'solicitudes-detalle', 'mascotas-por-especie'];
    Promise.all(rutas.map((x) => api.get(`/reportes/${x}`)))
      .then((resp) => setR(Object.fromEntries(rutas.map((x, i) => [x, resp[i].data.data]))))
      .catch((err) => avisar('error', mensajeDeError(err)));
  }, [avisar]);

  const t = (titulo, detalle, nodo) => (
    <section style={{ marginBottom: 8 }}>
      <h3>{titulo}</h3>
      <p style={{ color: '#64748b', fontSize: 13, marginBottom: 8 }}>{detalle}</p>
      {nodo}
    </section>
  );

  return (
    <>
      {t('Solicitudes por mascota', 'MySQL: GROUP BY con COUNT y SUM(CASE) · MongoDB: especie, ciudad y estado de cada mascota',
        <Tabla columnas={['Mascota', 'Especie', 'Ciudad', 'Total', 'Pendientes', 'Aprobadas']}
          filas={(r['solicitudes-por-mascota'] || []).map((x) => [x.nombre, x.especie, x.ciudad, x.total, x.pendientes, x.aprobadas])} />)}
      {t('Adopciones por ciudad', 'MySQL: solicitudes aprobadas · MongoDB: $match + $group por ciudad',
        <Tabla columnas={['Ciudad', 'Adopciones']}
          filas={(r['adopciones-por-ciudad'] || []).map((x) => [x.ciudad, x.adopciones])} />)}
      {t('Detalle de solicitudes', 'MySQL: JOIN con USUARIO, LEFT JOIN con el administrador y WHERE estado IN (...)',
        <Tabla columnas={['Mascota', 'Postulante', 'Ciudad', 'Estado', 'Resuelta por']}
          filas={(r['solicitudes-detalle'] || []).map((x) => [x.mascota, x.usuario, x.ciudad, x.estado_solicitud, x.resuelta_por || '—'])} />)}
      {t('Mascotas por especie', 'MongoDB: $group con $sum, $cond y $avg (edad promedio)',
        <Tabla columnas={['Especie', 'Total', 'Disponibles', 'Adoptadas', 'Edad promedio']}
          filas={(r['mascotas-por-especie'] || []).map((x) => [x.especie, x.total, x.disponibles, x.adoptadas, x.edad_promedio ?? '—'])} />)}
    </>
  );
}

export default function PanelAdmin() {
  const [pestana, setPestana] = useState('solicitudes');
  const [aviso, setAviso] = useState(null);
  const avisar = useCallback((tipo, texto) => setAviso({ tipo, texto }), []);

  return (
    <div style={{ maxWidth: 1100, margin: '24px auto', padding: '0 20px' }}>
      <h2 style={{ marginBottom: 12 }}>Panel del refugio</h2>
      <div style={{ display: 'flex', gap: 8, marginBottom: 16, flexWrap: 'wrap' }}>
        {[['solicitudes', 'Solicitudes'], ['mascotas', 'Mascotas'], ['usuarios', 'Usuarios'], ['reportes', 'Reportes']].map(([k, n]) => (
          <button key={k} className={pestana === k ? 'btn-primary' : 'btn-secondary'} onClick={() => { setPestana(k); setAviso(null); }}>{n}</button>
        ))}
      </div>
      {aviso && (
        <p style={{ marginBottom: 12, padding: 10, borderRadius: 8, fontSize: 14,
          background: aviso.tipo === 'ok' ? '#dcfce7' : '#fee2e2', color: aviso.tipo === 'ok' ? '#15803d' : '#b91c1c' }}>
          {aviso.texto}
        </p>
      )}
      {pestana === 'solicitudes' && <Solicitudes avisar={avisar} />}
      {pestana === 'mascotas' && <Mascotas avisar={avisar} />}
      {pestana === 'usuarios' && <Usuarios avisar={avisar} />}
      {pestana === 'reportes' && <Reportes avisar={avisar} />}
    </div>
  );
}
