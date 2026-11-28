# Huellas Vivas

Plataforma web para la gestión y adopción de mascotas de refugios.
Proyecto del curso ICI324 Bases de Datos y Programación Web · Universidad de Valparaíso · Entrega final.

**Equipo (Grupo 12):** Máximo Torrijo · Joaquín Molina · Ignacio Jorquera

**Sitio publicado:** https://huellas-vivas-api.onrender.com

## Arquitectura

| Parte | Tecnología | Dónde corre | Qué guarda / hace |
|---|---|---|---|
| Frontend | React 19 + Vite + React Router + axios | Render (lo sirve el mismo Express) | Pantallas públicas y Panel del refugio |
| Backend | Node.js + Express 5 | Render (Web Service) | API REST, JWT en cookie httpOnly, reglas de negocio |
| BD relacional | MySQL (TiDB Cloud Starter) + mysql2 | TiDB Cloud | `ROL`, `USUARIO`, `SOLICITUD_ADOPCION`, `NOTIFICACION` |
| BD no relacional | MongoDB Atlas + Mongoose | MongoDB Atlas (M0) | Colección `mascotas` (catálogo y claves de archivos) |
| Servicio en la nube adicional | Cloudflare R2 + CDN (API S3) | Cloudflare | Fotos (WebP 400 y 1000 px) y videos de las mascotas |
| Notificaciones por correo | Brevo (opcional) | Brevo | Aviso al adoptante cuando cambia su solicitud |

- El login verifica al usuario en **MySQL**; el token JWT viaja en una cookie `httpOnly` (no se ve desde JavaScript, ni en `localStorage`, ni en la URL, ni en las respuestas JSON).
- **Todas las consultas SQL están enmascaradas**: los valores van en marcadores `?` (consultas preparadas de mysql2), nunca pegados al texto SQL.
- Aprobar una adopción es una **transacción SQL** (`SELECT ... FOR UPDATE`, `UPDATE`, `INSERT`, `COMMIT/ROLLBACK`) que además cambia la mascota en MongoDB, con compensación si el `COMMIT` fallara.

## Estructura

```
huellas-vivas/
├── package.json             scripts para Render: build (instala y compila) y start
├── backend/
│   ├── bd/esquema.sql       tablas de MySQL (DDL)
│   ├── configuracion/       variables.js · mysql.js (pool mysql2) · baseDeDatos.js (MongoDB)
│   ├── modelos/             Usuario · Solicitud · Notificacion (MySQL) · Mascota (MongoDB)
│   ├── controladores/       sesion · mascotas · usuarios · solicitudes · notificaciones · reportes
│   ├── rutas/               mismas secciones que los controladores
│   ├── seguridad/           verificarSesion · verificarRol · limitarPeticiones · validarId
│   ├── servicios/           almacenamiento.js (Cloudflare R2) · correo.js (Brevo)
│   ├── utilidades/          errores, validaciones, cookie de sesión, paginación, RUT
│   ├── datos/cargarDatos.js crea las tablas y carga datos de ejemplo en ambas bases
│   └── .env.example
└── huellas-vivas-frontend/
    └── src/                 conexion (api, archivos) · contexto (Sesion) · pantallas
```

## Ejecutar en local

Requisitos: Node.js 22, una base MySQL (TiDB Cloud), un clúster de MongoDB Atlas y, para las fotos, un bucket de Cloudflare R2.

```bash
# 1. Backend
cd backend
npm install
cp .env.example .env        # y completar los valores
npm run cargar-datos        # crea las tablas en MySQL y carga datos en ambas bases (BORRA lo anterior)
npm run dev                 # API en http://localhost:3000  (revisar /health)

# 2. Frontend (otra terminal)
cd huellas-vivas-frontend
npm install
npm run dev                 # http://localhost:5173  (Vite reenvía /api al puerto 3000)
```

## Despliegue en Render (un solo Web Service)

| Campo | Valor |
|---|---|
| Root Directory | _(vacío: raíz del repositorio)_ |
| Build Command | `npm run build` |
| Start Command | `npm start` |
| Health Check Path | `/health` |
| Variables | las mismas del `.env` con `NODE_ENV=production` |

## Variables de entorno

Ver `backend/.env.example`. Obligatorias: `MONGODB_URI`, `JWT_SECRET`, `MYSQL_HOST`, `MYSQL_USER`, `MYSQL_DATABASE` (y `MYSQL_PASSWORD`, `MYSQL_PORT`).
Para las fotos: `S3_ENDPOINT`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_PUBLIC_URL`.
Para los correos (opcional): `BREVO_API_KEY`, `CORREO_REMITENTE`, `URL_PUBLICA`.

## Endpoints

Respuestas exitosas: `{ "ok": true, "mensaje"?, "data" }` · errores: `{ "ok": false, "error": { "codigo", "mensaje", "detalles"? } }`.
Las rutas protegidas usan la cookie de sesión `hv_sesion` (Postman la guarda sola después del login).

| Método | Ruta | Acceso | BD |
|---|---|---|---|
| GET | `/health` | Público | ambas |
| POST | `/api/auth/registro` · `/api/auth/login` · `/api/auth/logout` | Público | MySQL |
| GET | `/api/auth/sesion` (público) · `/api/auth/perfil` (sesión) | — | MySQL |
| GET | `/api/mascotas` · `/api/mascotas/ciudades` · `/api/mascotas/:id` | Público | MongoDB |
| GET | `/api/mascotas/gestion` | Administrador | MongoDB |
| POST | `/api/mascotas/urls-subida` | Administrador | R2 |
| POST · PUT · PATCH · DELETE | `/api/mascotas` · `/api/mascotas/:id` · `/api/mascotas/:id/estado` · `/api/mascotas/:id` | Administrador | MongoDB (+ MySQL y R2 al eliminar) |
| GET · PUT · PATCH | `/api/usuarios` · `/api/usuarios/:id` · `/api/usuarios/:id/estado` | Administrador | MySQL |
| POST · GET · DELETE | `/api/solicitudes` · `/api/solicitudes/mias` · `/api/solicitudes/:id` | Usuario | MySQL (+ MongoDB) |
| GET · PATCH | `/api/solicitudes` · `/api/solicitudes/:id/aprobar` · `/api/solicitudes/:id/rechazar` | Administrador | MySQL (+ MongoDB) |
| GET · PATCH · DELETE | `/api/notificaciones` · `/no-leidas` · `/leidas` · `/:id/leida` · `/:id` | Sesión | MySQL |
| GET | `/api/reportes/solicitudes-por-mascota` · `adopciones-por-ciudad` · `solicitudes-detalle` · `mascotas-por-especie` | Administrador | ambas |

## Datos de prueba (después de `npm run cargar-datos`)

- Administrador: `contacto@refugiohuellas.cl`
- Usuario: `ijorquera@gmail.com`
- Contraseña de ambos: el valor de `CLAVE_DE_PRUEBA` (por defecto `Huellas2026!`)
