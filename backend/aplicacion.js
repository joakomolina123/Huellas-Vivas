// Configura Express (seguridad, CORS, rutas, frontend y errores). No abre el puerto: eso lo hace servidor.js.
const fs = require('fs');
const path = require('path');
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const { origenesPermitidos, esProduccion } = require('./configuracion/variables');
const { mongoConectada } = require('./configuracion/baseDeDatos');
const { estaConectada: mysqlConectada } = require('./configuracion/mysql');
const almacenamiento = require('./servicios/almacenamiento');
const correo = require('./servicios/correo');
const { limiteGeneral } = require('./seguridad/limitarPeticiones');
const { rutaNoEncontrada, manejarErrores } = require('./utilidades/manejoErrores');
const rutas = require('./rutas');

const app = express();
app.disable('x-powered-by');

// Render pone un proxy delante: sin esto el límite de peticiones vería siempre la misma IP.
app.set('trust proxy', 1);

// Cabeceras de seguridad. La política CSP solo permite cargar código propio, las fuentes de
// Google, las imágenes/videos del CDN de R2 y subir archivos a R2.
const origenesR2 = almacenamiento.origenesParaCsp();
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        ...helmet.contentSecurityPolicy.getDefaultDirectives(),
        'img-src': ["'self'", 'data:', 'blob:', ...origenesR2.mostrar],
        'media-src': ["'self'", 'blob:', ...origenesR2.mostrar],
        'connect-src': ["'self'", ...origenesR2.subir],
        'style-src': ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
        'font-src': ["'self'", 'https://fonts.gstatic.com', 'data:'],
        // Fuerza HTTPS solo en producción (en local se prueba con http://localhost)
        'upgrade-insecure-requests': esProduccion ? [] : null,
      },
    },
  })
);

// CORS: en producción el frontend se sirve desde este mismo servidor (mismo origen), así que
// solo se aceptan los orígenes de CORS_ORIGIN (por ejemplo el Vite de desarrollo).
// Sin origen = Postman, curl o el health check de Render.
app.use(
  cors({
    origin: (origen, callback) => callback(null, !origen || origenesPermitidos.includes(origen)),
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
    allowedHeaders: ['Content-Type'],
  })
);

// Las fotos ya no viajan por la API (van directo a R2): el cuerpo puede ser pequeño.
app.use(express.json({ limit: '100kb' }));

// Health check (Render lo usa para saber si el servicio está vivo)
app.get('/health', async (req, res) => {
  const mongo = mongoConectada();
  const mysql = await mysqlConectada();
  res.status(mongo && mysql ? 200 : 503).json({
    ok: mongo && mysql,
    servicio: 'huellas-vivas-api',
    baseDeDatos: {
      mysql: mysql ? 'conectada' : 'desconectada',
      mongodb: mongo ? 'conectada' : 'desconectada',
    },
    almacenamientoR2: almacenamiento.configurado() ? 'configurado' : 'sin configurar',
    correo: correo.configurado() ? 'configurado' : 'sin configurar',
    hora: new Date().toISOString(),
  });
});

app.use('/api', limiteGeneral, rutas);
app.use('/api', rutaNoEncontrada);

// Frontend (React ya compilado con "npm run build"): el mismo servidor entrega la página.
// Así la cookie de sesión es del mismo sitio y no hace falta abrir CORS a nadie.
const carpetaFrontend = path.join(__dirname, '..', 'huellas-vivas-frontend', 'dist');
if (fs.existsSync(path.join(carpetaFrontend, 'index.html'))) {
  app.use(express.static(carpetaFrontend, { index: false, maxAge: '1h' }));
  // Cualquier otra ruta GET (/, /mascota/:id, /admin, ...) la resuelve React Router
  app.use((req, res, next) => {
    if (req.method !== 'GET') return next();
    res.sendFile(path.join(carpetaFrontend, 'index.html'));
  });
}

app.use(rutaNoEncontrada);
app.use(manejarErrores);

module.exports = app;
