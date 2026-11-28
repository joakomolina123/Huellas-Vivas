import axios from 'axios';
import api from './api';

// Límites del lado del navegador (Control 3)
export const MAX_FOTOS = 5;
export const MAX_VIDEO_MB = 25;
const TIPOS_VIDEO = ['video/mp4', 'video/webm'];

// Convierte una imagen a WebP con el ancho máximo indicado (400 px catálogo, 1000 px ficha)
function aWebp(imagen, anchoMaximo) {
  const escala = Math.min(1, anchoMaximo / imagen.width);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(imagen.width * escala);
  canvas.height = Math.round(imagen.height * escala);
  canvas.getContext('2d').drawImage(imagen, 0, 0, canvas.width, canvas.height);
  return new Promise((resolver, rechazar) => {
    canvas.toBlob(
      (blob) => (blob ? resolver(blob) : rechazar(new Error('Tu navegador no pudo convertir la imagen a WebP'))),
      'image/webp',
      0.8
    );
  });
}

function cargarImagen(archivo) {
  return new Promise((resolver, rechazar) => {
    const url = URL.createObjectURL(archivo);
    const imagen = new Image();
    imagen.onload = () => { URL.revokeObjectURL(url); resolver(imagen); };
    imagen.onerror = () => { URL.revokeObjectURL(url); rechazar(new Error(`"${archivo.name}" no es una imagen válida`)); };
    imagen.src = url;
  });
}

// Prepara las dos variantes WebP de cada foto
export async function prepararFotos(archivos) {
  const resultado = [];
  for (const archivo of archivos) {
    const imagen = await cargarImagen(archivo);
    resultado.push({ miniatura: await aWebp(imagen, 400), grande: await aWebp(imagen, 1000) });
  }
  return resultado;
}

export function validarVideo(archivo) {
  if (!archivo) return null;
  if (!TIPOS_VIDEO.includes(archivo.type)) return 'El video debe ser MP4 o WebM';
  if (archivo.size > MAX_VIDEO_MB * 1024 * 1024) return `El video no puede pesar más de ${MAX_VIDEO_MB} MB`;
  return null;
}

// Sube las fotos (ya convertidas) y el video DIRECTO a Cloudflare R2 con URLs firmadas.
// Devuelve las claves que se guardan en MongoDB. alProgresar recibe un número de 0 a 100.
export async function subirArchivos({ fotos = [], video = null }, alProgresar = () => {}) {
  const { data } = await api.post('/mascotas/urls-subida', { fotos: fotos.length, video: video ? video.type : null });
  const urls = data.data;

  const tareas = [];
  urls.fotos.forEach((f, i) => {
    tareas.push({ url: f.subida.miniatura, cuerpo: fotos[i].miniatura, tipo: 'image/webp' });
    tareas.push({ url: f.subida.grande, cuerpo: fotos[i].grande, tipo: 'image/webp' });
  });
  if (video) tareas.push({ url: urls.video.subida, cuerpo: video, tipo: video.type });

  const total = tareas.reduce((suma, t) => suma + t.cuerpo.size, 0) || 1;
  const avance = tareas.map(() => 0);
  await Promise.all(tareas.map((t, i) => axios.put(t.url, t.cuerpo, {
    headers: { 'Content-Type': t.tipo },
    onUploadProgress: (e) => {
      avance[i] = e.loaded;
      alProgresar(Math.round((avance.reduce((a, b) => a + b, 0) / total) * 100));
    },
  })));
  alProgresar(100);

  return { fotos_keys: urls.fotos.map((f) => f.base), video_key: urls.video?.clave ?? null };
}
