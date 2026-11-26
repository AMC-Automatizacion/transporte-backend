-- Microservicio: transporte · Modulo: Cuadro de Colores · Feature: Aprobacion de la Jornada del Dia
-- Migracion: 20261112101000_jornada_aprobacion (2026-11-12)
-- Responsabilidad: El flujo de aprobacion de la Jornada del Dia por departamento.
--   1. t_usuario_rol.usro_departamento: el departamento del APROBADOR (obligatorio solo para el).
--   2. t_jornada_aprobacion (cuadro x departamento), t_jornada_observacion y
--      t_jornada_aprobacion_evento (historial y auditoria de cada transicion).
--   3. t_notificacion: los avisos de la campana.
--   4. El rol APROBADOR en el catalogo y sus permisos: jornada:ver, jornada:aprobar y matriz:ver,
--      siempre acotados a su departamento en el servidor.
-- La cuenta de Pablo Osorio NO va aqui: necesita su usuario de Auth. Ver
-- prisma/semillas/aprobador-unidad-operativos.sql.
-- Idempotente en lo que inserta (ON CONFLICT DO NOTHING).

-- 1. Departamento del Aprobador ------------------------------------------------------------------
ALTER TABLE "t_usuario_rol" ADD COLUMN "usro_departamento" "e_rol_departamental";

-- El departamento va con APROBADOR y solo con el; y es uno de los tres que llenan el cuadro.
ALTER TABLE "t_usuario_rol" ADD CONSTRAINT "ck_usuario_rol_departamento"
  CHECK ((("usro_rol" = 'APROBADOR') = ("usro_departamento" IS NOT NULL))
     AND ("usro_departamento" IS NULL
          OR "usro_departamento" IN ('DMIP_OPERATIVOS', 'DMIP_INSPECCIONES', 'DMIT_INSTRUCTOR')));

-- 2. Aprobacion de la jornada ---------------------------------------------------------------------
CREATE TYPE "e_estado_aprobacion" AS ENUM ('BORRADOR', 'EN_REVISION', 'DEVUELTO', 'APROBADO');
CREATE TYPE "e_accion_aprobacion" AS ENUM ('ENVIAR', 'REENVIAR', 'RETIRAR', 'APROBAR', 'DEVOLVER');

CREATE TABLE "t_jornada_aprobacion" (
    "japr_id"             SERIAL                 NOT NULL,
    "cuad_id"             INTEGER                NOT NULL,
    "japr_departamento"   "e_rol_departamental"  NOT NULL,
    "japr_estado"         "e_estado_aprobacion"  NOT NULL DEFAULT 'BORRADOR',
    "japr_aprobado_por"   INTEGER,
    "japr_aprobado_en"    TIMESTAMPTZ(3),
    "japr_actualizado_en" TIMESTAMPTZ(3)         NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "t_jornada_aprobacion_pkey" PRIMARY KEY ("japr_id")
);
CREATE UNIQUE INDEX "uq_jornada_aprobacion" ON "t_jornada_aprobacion"("cuad_id", "japr_departamento");
CREATE INDEX "idx_jornada_aprobacion_estado" ON "t_jornada_aprobacion"("japr_departamento", "japr_estado");
ALTER TABLE "t_jornada_aprobacion" ADD CONSTRAINT "fk_jornada_aprobacion_cuadro"
  FOREIGN KEY ("cuad_id") REFERENCES "t_cuadro_diario"("cuad_id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "t_jornada_observacion" (
    "jobs_id"           SERIAL         NOT NULL,
    "japr_id"           INTEGER        NOT NULL,
    "oper_id"           INTEGER,
    "jobs_autor"        INTEGER        NOT NULL,
    "jobs_texto"        TEXT           NOT NULL,
    "jobs_creada_en"    TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "jobs_resuelta"     BOOLEAN        NOT NULL DEFAULT false,
    "jobs_resuelta_por" INTEGER,
    "jobs_resuelta_en"  TIMESTAMPTZ(3),
    CONSTRAINT "t_jornada_observacion_pkey" PRIMARY KEY ("jobs_id"),
    CONSTRAINT "ck_jornada_observacion_texto" CHECK (length(btrim("jobs_texto")) > 0)
);
CREATE INDEX "idx_jornada_observacion_abiertas" ON "t_jornada_observacion"("japr_id", "jobs_resuelta");
ALTER TABLE "t_jornada_observacion" ADD CONSTRAINT "fk_jornada_observacion_aprobacion"
  FOREIGN KEY ("japr_id") REFERENCES "t_jornada_aprobacion"("japr_id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "t_jornada_observacion" ADD CONSTRAINT "fk_jornada_observacion_operativo"
  FOREIGN KEY ("oper_id") REFERENCES "t_operativo"("oper_id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "t_jornada_aprobacion_evento" (
    "jaev_id"              SERIAL                 NOT NULL,
    "japr_id"              INTEGER                NOT NULL,
    "jaev_accion"          "e_accion_aprobacion"  NOT NULL,
    "jaev_estado_anterior" "e_estado_aprobacion"  NOT NULL,
    "jaev_estado_nuevo"    "e_estado_aprobacion"  NOT NULL,
    "jaev_usuario"         INTEGER                NOT NULL,
    "jaev_usuario_nombre"  VARCHAR(160)           NOT NULL,
    "jaev_rol"             "e_rol_departamental"  NOT NULL,
    "jaev_departamento"    "e_rol_departamental"  NOT NULL,
    "jaev_comentario"      TEXT,
    "jaev_momento"         TIMESTAMPTZ(3)         NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "t_jornada_aprobacion_evento_pkey" PRIMARY KEY ("jaev_id")
);
CREATE INDEX "idx_jornada_evento_aprobacion" ON "t_jornada_aprobacion_evento"("japr_id", "jaev_momento" DESC);
ALTER TABLE "t_jornada_aprobacion_evento" ADD CONSTRAINT "fk_jornada_evento_aprobacion"
  FOREIGN KEY ("japr_id") REFERENCES "t_jornada_aprobacion"("japr_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- 3. Campana --------------------------------------------------------------------------------------
CREATE TABLE "t_notificacion" (
    "noti_id"        SERIAL         NOT NULL,
    "usua_id"        INTEGER        NOT NULL,
    "noti_texto"     VARCHAR(300)   NOT NULL,
    "noti_enlace"    VARCHAR(200),
    "noti_leida"     BOOLEAN        NOT NULL DEFAULT false,
    "noti_creada_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "t_notificacion_pkey" PRIMARY KEY ("noti_id")
);
CREATE INDEX "idx_notificacion_usuario" ON "t_notificacion"("usua_id", "noti_leida", "noti_creada_en" DESC);
ALTER TABLE "t_notificacion" ADD CONSTRAINT "fk_notificacion_usuario"
  FOREIGN KEY ("usua_id") REFERENCES "t_usuario"("usua_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- 4. Rol y permisos -------------------------------------------------------------------------------
INSERT INTO "t_rol" ("rol_codigo", "rol_nombre", "rol_orden", "rol_asignable")
SELECT 'APROBADOR', 'Aprobador', COALESCE(MAX("rol_orden"), 0) + 1, true FROM "t_rol"
ON CONFLICT DO NOTHING;

INSERT INTO "t_permiso" ("perm_codigo", "perm_modulo", "perm_descripcion")
VALUES ('jornada:aprobar', 'jornada', 'Aprobar o devolver la Jornada del Dia de su departamento')
ON CONFLICT DO NOTHING;

INSERT INTO "t_rol_permiso" ("rper_rol", "rper_permiso")
SELECT 'APROBADOR'::"e_rol_departamental", p.permiso
  FROM (VALUES ('jornada:ver'), ('jornada:aprobar'), ('matriz:ver')) AS p(permiso)
ON CONFLICT DO NOTHING;
