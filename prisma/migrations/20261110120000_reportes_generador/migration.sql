-- Microservicio: transporte · Modulo: Cuadro de Colores · Feature: Reportes · generador
-- Migracion: 20261110120000_reportes_generador (2026-11-10)
-- Responsabilidad: plantillas de reporte, ejecuciones (descarga directa y segundo plano) y sus
-- parametros. Ver docs/PLAN-reportes-generador.md y docs/CONTRATO-reportes.md §11.
--   1. Enumerados: tipo, formato, periodo relativo y estado de la ejecucion; accion DESCARGAR.
--   2. t_reporte_plantilla: nombre unico por usuario entre las activas.
--   3. t_reporte_ejecucion: la cola (indice parcial EN_COLA) y el centro de descargas.
--   4. Parametros: tope de la descarga directa (31), caducidad (7) y pedidos en curso (3).
-- Aditiva e idempotente en los parametros.

-- 1 · Enumerados
CREATE TYPE "e_tipo_reporte" AS ENUM ('OPERATIVOS', 'PERSONAL', 'TRANSPORTE', 'ZONAS');
CREATE TYPE "e_formato_reporte" AS ENUM ('PDF', 'XLSX', 'CSV');
CREATE TYPE "e_periodo_relativo" AS ENUM ('HOY', 'SEMANA', 'MES', 'ULTIMOS_90');
CREATE TYPE "e_estado_ejecucion_reporte" AS ENUM ('EN_COLA', 'GENERANDO', 'LISTO', 'FALLIDO', 'CADUCADO');
ALTER TYPE "e_accion_auditoria" ADD VALUE IF NOT EXISTS 'DESCARGAR';

-- 2 · Plantillas
CREATE TABLE "t_reporte_plantilla" (
    "repl_id"             SERIAL NOT NULL,
    "usua_id"             INTEGER NOT NULL,
    "repl_nombre"         VARCHAR(80) NOT NULL,
    "repl_tipo"           "e_tipo_reporte" NOT NULL,
    "repl_filtros"        JSONB NOT NULL,
    "repl_periodo"        "e_periodo_relativo" NOT NULL,
    "repl_columnas"       TEXT[] NOT NULL,
    "repl_formato"        "e_formato_reporte" NOT NULL,
    "repl_activo"         BOOLEAN NOT NULL DEFAULT true,
    "repl_creado_en"      TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "repl_actualizado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "t_reporte_plantilla_pkey" PRIMARY KEY ("repl_id"),
    CONSTRAINT "ck_plantilla_nombre" CHECK (length(btrim("repl_nombre")) > 0),
    CONSTRAINT "ck_plantilla_columnas" CHECK (cardinality("repl_columnas") > 0)
);
CREATE INDEX "idx_plantilla_usuario" ON "t_reporte_plantilla" ("usua_id", "repl_activo");
CREATE UNIQUE INDEX "uq_plantilla_usuario_nombre"
    ON "t_reporte_plantilla" ("usua_id", lower("repl_nombre")) WHERE "repl_activo";

-- 3 · Ejecuciones
CREATE TABLE "t_reporte_ejecucion" (
    "reej_id"            UUID NOT NULL,
    "usua_id"            INTEGER NOT NULL,
    "reej_rol"           "e_rol_departamental" NOT NULL,
    "reej_roles"         "e_rol_departamental"[] NOT NULL,
    "reej_tipo"          "e_tipo_reporte" NOT NULL,
    "reej_formato"       "e_formato_reporte" NOT NULL,
    "reej_columnas"      TEXT[] NOT NULL,
    "reej_filtros"       JSONB NOT NULL,
    "reej_alcance_texto" VARCHAR(300) NOT NULL,
    "reej_estado"        "e_estado_ejecucion_reporte" NOT NULL DEFAULT 'EN_COLA',
    "reej_progreso"      INTEGER NOT NULL DEFAULT 0,
    "reej_motivo_fallo"  VARCHAR(300),
    "reej_filas"         INTEGER,
    "reej_tamano_bytes"  INTEGER,
    "reej_ruta"          VARCHAR(200),
    "reej_intentos"      INTEGER NOT NULL DEFAULT 0,
    "reej_solicitado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reej_iniciado_en"   TIMESTAMPTZ(3),
    "reej_terminado_en"  TIMESTAMPTZ(3),
    "reej_caduca_en"     TIMESTAMPTZ(3),
    "reej_visto_en"      TIMESTAMPTZ(3),
    "reej_quitado_en"    TIMESTAMPTZ(3),
    CONSTRAINT "t_reporte_ejecucion_pkey" PRIMARY KEY ("reej_id"),
    CONSTRAINT "ck_ejecucion_progreso" CHECK ("reej_progreso" BETWEEN 0 AND 100),
    CONSTRAINT "ck_ejecucion_columnas" CHECK (cardinality("reej_columnas") > 0),
    -- Un LISTO siempre tiene su archivo, su tamaño, sus filas y su caducidad.
    CONSTRAINT "ck_ejecucion_listo" CHECK (
        "reej_estado" <> 'LISTO'
        OR ("reej_ruta" IS NOT NULL AND "reej_tamano_bytes" IS NOT NULL
            AND "reej_filas" IS NOT NULL AND "reej_caduca_en" IS NOT NULL)),
    -- Un FALLIDO dice por qué.
    CONSTRAINT "ck_ejecucion_fallido" CHECK ("reej_estado" <> 'FALLIDO' OR "reej_motivo_fallo" IS NOT NULL)
);
CREATE INDEX "idx_ejecucion_usuario_fecha" ON "t_reporte_ejecucion" ("usua_id", "reej_solicitado_en" DESC);
-- La cola: el trabajador solo mira las que esperan, en orden de llegada.
CREATE INDEX "idx_ejecucion_en_cola" ON "t_reporte_ejecucion" ("reej_solicitado_en") WHERE "reej_estado" = 'EN_COLA';
-- La tarea diaria solo mira las listas con caducidad.
CREATE INDEX "idx_ejecucion_caduca" ON "t_reporte_ejecucion" ("reej_caduca_en") WHERE "reej_estado" = 'LISTO';

-- Los privilegios de transporte_app los dan los ALTER DEFAULT PRIVILEGES de
-- prisma/roles/crear-rol-aplicacion.sql: la migracion corre como postgres.

-- 4 · Parametros
INSERT INTO "t_parametro_politica" (
  "para_clave","para_valor","para_tipo","para_descripcion","para_unidad","para_minimo","para_maximo",
  "para_valor_siembra"
)
VALUES
  ('REPORTES_DESCARGA_DIRECTA_MAX_DIAS', '31', 'ENTERO',
   'Reportes. Días máximos para «Descargar ahora»; un periodo más largo se genera en segundo plano.',
   'días', '1', '92', '31'),
  ('REPORTES_CADUCIDAD_DIAS', '7', 'ENTERO',
   'Reportes. Días que se conserva un archivo generado en el centro de descargas.',
   'días', '1', '30', '7'),
  ('REPORTES_EN_CURSO_MAX_USUARIO', '3', 'ENTERO',
   'Reportes. Reportes en cola o generándose que una persona puede tener a la vez.',
   'reportes', '1', '10', '3')
ON CONFLICT ("para_clave") DO NOTHING;
