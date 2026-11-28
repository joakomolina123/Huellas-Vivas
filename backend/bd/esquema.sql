-- =====================================================================================
-- Huellas Vivas · Base de datos RELACIONAL (MySQL 8 / TiDB Cloud)
-- Tablas: ROL, USUARIO, SOLICITUD_ADOPCION y NOTIFICACION.
-- Las mascotas viven en MongoDB Atlas (colección "mascotas"); por eso SOLICITUD_ADOPCION
-- guarda el _id de la mascota (24 caracteres) en id_mascota, sin llave foránea.
--
-- Se ejecuta con:  npm run cargar-datos   (BORRA y vuelve a crear las tablas)
-- También se puede pegar completo en el editor SQL de TiDB Cloud.
-- =====================================================================================

DROP TABLE IF EXISTS NOTIFICACION;
DROP TABLE IF EXISTS SOLICITUD_ADOPCION;
DROP TABLE IF EXISTS USUARIO;
DROP TABLE IF EXISTS ROL;

CREATE TABLE ROL (
  id_rol      INT AUTO_INCREMENT PRIMARY KEY,
  nombre_rol  VARCHAR(20) NOT NULL,
  CONSTRAINT uq_rol_nombre UNIQUE (nombre_rol)
);

CREATE TABLE USUARIO (
  id_usuario          INT AUTO_INCREMENT PRIMARY KEY,
  rut                 VARCHAR(12)  NOT NULL,
  nombre              VARCHAR(100) NOT NULL,
  correo              VARCHAR(100) NOT NULL,
  contrasena          VARCHAR(255) NOT NULL,          -- hash bcrypt (RNF03), nunca la clave
  telefono            VARCHAR(15)  NULL,
  activo              TINYINT(1)   NOT NULL DEFAULT 1, -- desactivación lógica (RF06)
  id_rol              INT          NOT NULL,
  fecha_registro      DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  fecha_modificacion  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT uq_usuario_rut    UNIQUE (rut),
  CONSTRAINT uq_usuario_correo UNIQUE (correo),
  CONSTRAINT fk_usuario_rol FOREIGN KEY (id_rol) REFERENCES ROL (id_rol) ON DELETE RESTRICT
);

CREATE TABLE SOLICITUD_ADOPCION (
  id_solicitud         INT AUTO_INCREMENT PRIMARY KEY,
  fecha_solicitud      DATETIME    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  estado_solicitud     VARCHAR(20) NOT NULL DEFAULT 'Pendiente',
  id_usuario           INT         NOT NULL,
  id_mascota           CHAR(24)    NOT NULL,           -- _id de la mascota en MongoDB
  mascota_nombre       VARCHAR(50) NOT NULL,           -- copia mínima para listados
  id_admin_resolucion  INT         NULL,               -- quién aprobó o rechazó (RF07)
  fecha_resolucion     DATETIME    NULL,
  -- Columnas calculadas para que la propia BD impida duplicados (valen NULL si no aplican,
  -- y un índice UNIQUE permite muchos NULL):
  pendiente_unica TINYINT AS (CASE WHEN estado_solicitud = 'Pendiente' THEN 1 END) STORED,
  aprobada_unica  TINYINT AS (CASE WHEN estado_solicitud = 'Aprobada'  THEN 1 END) STORED,
  CONSTRAINT ck_estado_solicitud CHECK (estado_solicitud IN ('Pendiente', 'Aprobada', 'Rechazada')),
  -- RF10: una sola solicitud PENDIENTE por usuario y mascota
  CONSTRAINT uq_solicitud_pendiente UNIQUE (id_usuario, id_mascota, pendiente_unica),
  -- RF07 / RNF02: una sola solicitud APROBADA por mascota
  CONSTRAINT uq_solicitud_aprobada UNIQUE (id_mascota, aprobada_unica),
  CONSTRAINT fk_solicitud_usuario FOREIGN KEY (id_usuario) REFERENCES USUARIO (id_usuario) ON DELETE RESTRICT,
  CONSTRAINT fk_solicitud_admin FOREIGN KEY (id_admin_resolucion) REFERENCES USUARIO (id_usuario) ON DELETE RESTRICT,
  INDEX idx_solicitud_usuario_fecha (id_usuario, fecha_solicitud),
  INDEX idx_solicitud_estado_fecha (estado_solicitud, fecha_solicitud),
  INDEX idx_solicitud_mascota (id_mascota)
);

CREATE TABLE NOTIFICACION (
  id_notificacion  INT AUTO_INCREMENT PRIMARY KEY,
  id_usuario       INT          NOT NULL,
  id_solicitud     INT          NULL,
  mensaje          VARCHAR(255) NOT NULL,
  leida            TINYINT(1)   NOT NULL DEFAULT 0,
  fecha_creacion   DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_notificacion_usuario FOREIGN KEY (id_usuario) REFERENCES USUARIO (id_usuario) ON DELETE CASCADE,
  CONSTRAINT fk_notificacion_solicitud FOREIGN KEY (id_solicitud) REFERENCES SOLICITUD_ADOPCION (id_solicitud) ON DELETE SET NULL,
  INDEX idx_notificacion_usuario (id_usuario, leida, fecha_creacion)
);

INSERT INTO ROL (nombre_rol) VALUES ('Administrador'), ('Usuario');
