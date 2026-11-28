import { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import api, { mensajeDeError } from '../conexion/api';
import { useSesion } from '../contexto/Sesion.jsx';

export default function FichaMascota() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { usuario } = useSesion();
  const [mascota, setMascota] = useState(null);
  const [fotoActiva, setFotoActiva] = useState(0);
  const [mostrarModal, setMostrarModal] = useState(false);
  const [yaPostulado, setYaPostulado] = useState(false);
  const [aviso, setAviso] = useState(null); // { tipo: 'ok' | 'error', texto }

  useEffect(() => {
    setFotoActiva(0);
    api.get(`/mascotas/${id}`)
      .then((res) => setMascota(res.data.data))
      .catch((err) => setAviso({ tipo: 'error', texto: mensajeDeError(err) }));
  }, [id]);

  // RF10: si ya tiene una solicitud pendiente para esta mascota, el botón queda deshabilitado
  useEffect(() => {
    if (usuario?.rol !== 'Usuario') return;
    api.get('/solicitudes/mias').then((res) => {
      setYaPostulado(res.data.data.some((s) => s.mascota?.id === id && s.estado_solicitud === 'Pendiente'));
    }).catch(() => {});
  }, [usuario, id]);

  const confirmar = async () => {
    try {
      await api.post('/solicitudes', { mascota: id });
      setYaPostulado(true);
      setAviso({ tipo: 'ok', texto: '¡Solicitud enviada! Puedes ver su estado en "Mis solicitudes".' });
    } catch (err) {
      setAviso({ tipo: 'error', texto: mensajeDeError(err) });
    } finally {
      setMostrarModal(false);
    }
  };

  const postular = () => (usuario ? setMostrarModal(true) : navigate('/acceso'));

  if (!mascota) return <p style={{ padding: 24 }}>{aviso?.texto || 'Cargando...'}</p>;

  const esAdmin = usuario?.rol === 'Administrador';
  const fotos = mascota.fotos || [];
  const principal = fotos[fotoActiva];

  return (
    <div style={{ maxWidth: 640, margin: '30px auto', padding: '0 20px' }}>
      <button onClick={() => navigate(-1)} className="btn-secondary" style={{ marginBottom: 16 }}>&larr; Volver</button>
      <div className="card">
        {/* Galería: fotos de 1000 px servidas desde el CDN de Cloudflare R2 */}
        <div className="galeria-principal">
          {principal
            ? <img src={principal.grande} alt={`${mascota.nombre}, foto ${fotoActiva + 1}`} />
            : <span style={{ fontSize: 48 }}>{mascota.especie === 'Gato' ? '🐱' : mascota.especie === 'Conejo' ? '🐰' : '🐶'}</span>}
        </div>
        {fotos.length > 1 && (
          <div className="galeria-miniaturas">
            {fotos.map((f, i) => (
              <button key={f.miniatura} type="button" onClick={() => setFotoActiva(i)}
                className={i === fotoActiva ? 'activa' : ''} aria-label={`Ver foto ${i + 1}`}>
                <img src={f.miniatura} alt="" loading="lazy" />
              </button>
            ))}
          </div>
        )}

        <h2 style={{ marginTop: 12 }}>{mascota.nombre}</h2>
        <p style={{ color: '#555', fontSize: 14 }}>
          {mascota.especie} · {mascota.sexo} · {mascota.tamano || 'Tamaño no indicado'} · {mascota.edad_aprox ?? '?'} años · {mascota.ciudad}
          {mascota.esterilizado ? ' · Esterilizado' : ''}
        </p>
        <p style={{ margin: '16px 0', lineHeight: 1.5 }}>{mascota.descripcion || 'Sin descripción.'}</p>

        {mascota.video_url && (
          <video src={mascota.video_url} controls preload="metadata" playsInline
            style={{ width: '100%', borderRadius: 8, background: '#000', marginBottom: 16 }} />
        )}

        {aviso && (
          <p style={{ marginBottom: 12, padding: 10, borderRadius: 8, fontSize: 14,
            background: aviso.tipo === 'ok' ? '#dcfce7' : '#fee2e2', color: aviso.tipo === 'ok' ? '#15803d' : '#b91c1c' }}>
            {aviso.texto}
          </p>
        )}

        {!esAdmin && (
          <button className="btn-primary" style={{ width: '100%' }} onClick={postular}
            disabled={yaPostulado || mascota.estado !== 'Disponible'}>
            {mascota.estado !== 'Disponible' ? 'Ya fue adoptada' : yaPostulado ? 'Solicitud pendiente' : 'Solicitar adopción'}
          </button>
        )}
      </div>

      {mostrarModal && (
        <div className="modal-overlay">
          <div className="modal-card">
            <h3>Confirmar solicitud</h3>
            <p style={{ margin: '12px 0' }}>¿Deseas solicitar la adopción de <strong>{mascota.nombre}</strong>?</p>
            <div style={{ display: 'flex', gap: 10 }}>
              <button className="btn-secondary" style={{ flex: 1 }} onClick={() => setMostrarModal(false)}>Cancelar</button>
              <button className="btn-primary" style={{ flex: 1 }} onClick={confirmar}>Confirmar</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
