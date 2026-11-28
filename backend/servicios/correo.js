// Notificación por correo al adoptante cuando cambia el estado de su solicitud
// (Necesidad 2 del Control 3), usando la API de correo transaccional de Brevo.
// Si BREVO_API_KEY o CORREO_REMITENTE no están configurados, no se envía nada:
// la notificación interna (tabla NOTIFICACION en MySQL) funciona igual.
const { correo: config, urlPublica } = require('../configuracion/variables');

const configurado = () => Boolean(config.apiKey && config.remitente);

const escapar = (texto) => String(texto ?? '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

async function enviarCorreo({ para, nombre, asunto, html }) {
  if (!configurado() || !para) return false;
  try {
    const respuesta = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: { 'api-key': config.apiKey, 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({
        sender: { name: config.nombreRemitente, email: config.remitente },
        to: [{ email: para, name: nombre }],
        subject: asunto,
        htmlContent: html,
      }),
    });
    if (!respuesta.ok) {
      console.warn(`Brevo respondió ${respuesta.status} al enviar a ${para}`);
      return false;
    }
    return true;
  } catch (error) {
    console.warn('No se pudo enviar el correo:', error.message);
    return false;
  }
}

// Correo de cambio de estado ("Aprobada" o "Rechazada")
function avisarCambioDeEstado({ correo, nombre, mascota, estado }) {
  const aprobada = estado === 'Aprobada';
  const enlace = urlPublica ? `<p><a href="${escapar(urlPublica)}/mis-solicitudes">Ver mis solicitudes</a></p>` : '';
  const html = `
    <div style="font-family:Arial,sans-serif;color:#1e293b">
      <h2 style="color:#1d4ed8">Huellas Vivas</h2>
      <p>Hola ${escapar(nombre)},</p>
      <p>${aprobada
        ? `¡Buenas noticias! Tu solicitud para adoptar a <strong>${escapar(mascota)}</strong> fue <strong>aprobada</strong>. El refugio se pondrá en contacto contigo para coordinar la entrega.`
        : `Tu solicitud para adoptar a <strong>${escapar(mascota)}</strong> no fue aprobada esta vez. Te invitamos a revisar el catálogo: hay más animales esperando un hogar.`}</p>
      ${enlace}
    </div>`;
  return enviarCorreo({
    para: correo,
    nombre,
    asunto: aprobada ? `¡Tu adopción de ${mascota} fue aprobada!` : `Actualización de tu solicitud por ${mascota}`,
    html,
  });
}

module.exports = { configurado, enviarCorreo, avisarCambioDeEstado };
