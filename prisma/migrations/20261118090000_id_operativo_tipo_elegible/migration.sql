-- ═══════════════════════════════════════════════════════════════════════════════
-- Microservicio: transporte · Módulo: Cuadro de Colores · Feature: Id Operativo
-- Migración: 20261118090000_id_operativo_tipo_elegible (2026-11-18).
--
-- TIPO ELEGIBLE EN EL ID OPERATIVO. El formulario 7 (OPERATIVOS E INTERVENCIONES DMIT-DMIP)
-- salía siempre con OC: quien registra ahora elige OC (Operativo de Control) o IC (Intervención
-- de Control), y cada tipo lleva su correlativo diario (regla 1: por formulario, prefijo y fecha).
-- No hay un `if` con el formulario 7: es configuración por formulario.
--
-- 1. t_formulario.form_modo_id: PREFIJO_FIJO (lo de siempre) o TIPO_ELEGIBLE.
-- 2. t_formulario_tipo_operativo: los tipos (código = prefijo, nombre, orden, activo).
-- 3. t_formulario_regla_tipo + t_formulario_regla_institucion: la regla que PROPONE el tipo por
--    defecto (instituciones exactamente {AMC} -> IC, si no -> OC).
-- 4. t_operativo.oper_prefijo_usado y oper_tipo_codigo. El número es el `oper_secuencial` de
--    siempre (RN-12): no se duplica en otra columna.
-- 5. t_contador_id_operativo: el correlativo de los formularios TIPO_ELEGIBLE. Los de prefijo fijo
--    siguen numerando como hoy (máximo con candado), sin contador.
-- 6. Carga inicial del formulario DMIT y relleno de los datos existentes SIN tocar ningún Id.
-- 7. uq_operativo_prefijo_numero (cuadro, formulario, prefijo, número).
--
-- Idempotente. La reversión está en prisma/reversiones/20261118090000_id_operativo_tipo_elegible.sql.
-- ═══════════════════════════════════════════════════════════════════════════════

-- 1. Modo del Id por formulario ---------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'e_modo_id_operativo') THEN
    CREATE TYPE "e_modo_id_operativo" AS ENUM ('PREFIJO_FIJO', 'TIPO_ELEGIBLE');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'e_criterio_tipo_defecto') THEN
    CREATE TYPE "e_criterio_tipo_defecto" AS ENUM ('INSTITUCIONES_EXACTAS');
  END IF;
END $$;

ALTER TABLE "t_formulario"
  ADD COLUMN IF NOT EXISTS "form_modo_id" "e_modo_id_operativo" NOT NULL DEFAULT 'PREFIJO_FIJO';

-- 2. Tipos por formulario -----------------------------------------------------------
CREATE TABLE IF NOT EXISTS "t_formulario_tipo_operativo" (
    "ftop_id"     SERIAL       NOT NULL,
    "form_id"     INTEGER      NOT NULL,
    "ftop_codigo" VARCHAR(12)  NOT NULL,
    "ftop_nombre" VARCHAR(80)  NOT NULL,
    "ftop_orden"  INTEGER      NOT NULL DEFAULT 1,
    "ftop_activo" BOOLEAN      NOT NULL DEFAULT true,
    CONSTRAINT "t_formulario_tipo_operativo_pkey" PRIMARY KEY ("ftop_id"),
    CONSTRAINT "ck_formulario_tipo_operativo_codigo" CHECK ("ftop_codigo" ~ '^[A-Z]{1,12}$')
);
CREATE UNIQUE INDEX IF NOT EXISTS "uq_formulario_tipo_operativo"
  ON "t_formulario_tipo_operativo"("form_id", "ftop_codigo");

-- 3. Regla del tipo por defecto ----------------------------------------------------
CREATE TABLE IF NOT EXISTS "t_formulario_regla_tipo" (
    "form_id"                INTEGER                   NOT NULL,
    "rtip_criterio"          "e_criterio_tipo_defecto" NOT NULL DEFAULT 'INSTITUCIONES_EXACTAS',
    "rtip_tipo_si_cumple"    VARCHAR(12)               NOT NULL,
    "rtip_tipo_en_otro_caso" VARCHAR(12)               NOT NULL,
    CONSTRAINT "t_formulario_regla_tipo_pkey" PRIMARY KEY ("form_id")
);

CREATE TABLE IF NOT EXISTS "t_formulario_regla_institucion" (
    "form_id" INTEGER NOT NULL,
    "inst_id" INTEGER NOT NULL,
    CONSTRAINT "t_formulario_regla_institucion_pkey" PRIMARY KEY ("form_id", "inst_id")
);

-- 5. Contador ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS "t_contador_id_operativo" (
    "form_id"            INTEGER     NOT NULL,
    "ciop_prefijo"       VARCHAR(12) NOT NULL,
    "ciop_fecha"         DATE        NOT NULL,
    "ciop_ultimo_numero" INTEGER     NOT NULL,
    CONSTRAINT "t_contador_id_operativo_pkey" PRIMARY KEY ("form_id", "ciop_prefijo", "ciop_fecha"),
    CONSTRAINT "ck_contador_id_operativo_numero" CHECK ("ciop_ultimo_numero" >= 0)
);

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_formulario_tipo_operativo_formulario') THEN
    ALTER TABLE "t_formulario_tipo_operativo" ADD CONSTRAINT "fk_formulario_tipo_operativo_formulario"
      FOREIGN KEY ("form_id") REFERENCES "t_formulario"("form_id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_formulario_regla_tipo_formulario') THEN
    ALTER TABLE "t_formulario_regla_tipo" ADD CONSTRAINT "fk_formulario_regla_tipo_formulario"
      FOREIGN KEY ("form_id") REFERENCES "t_formulario"("form_id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_regla_institucion_regla') THEN
    ALTER TABLE "t_formulario_regla_institucion" ADD CONSTRAINT "fk_regla_institucion_regla"
      FOREIGN KEY ("form_id") REFERENCES "t_formulario_regla_tipo"("form_id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_regla_institucion_institucion') THEN
    ALTER TABLE "t_formulario_regla_institucion" ADD CONSTRAINT "fk_regla_institucion_institucion"
      FOREIGN KEY ("inst_id") REFERENCES "t_institucion"("inst_id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_contador_id_operativo_formulario') THEN
    ALTER TABLE "t_contador_id_operativo" ADD CONSTRAINT "fk_contador_id_operativo_formulario"
      FOREIGN KEY ("form_id") REFERENCES "t_formulario"("form_id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

-- 4. Columnas del operativo ---------------------------------------------------------
ALTER TABLE "t_operativo"
  ADD COLUMN IF NOT EXISTS "oper_prefijo_usado" VARCHAR(12),
  ADD COLUMN IF NOT EXISTS "oper_tipo_codigo"   VARCHAR(12);

-- 6a. Relleno: el prefijo sale del identificador ya emitido; el Id NO se modifica. Un Id fuera
--     del patrón queda con prefijo NULL (el índice único admite nulos) y se informa.
UPDATE "t_operativo"
SET "oper_prefijo_usado" = substring("oper_identificador" FROM '^([A-Z]{1,12})-[0-9]{3}-[0-9]{2}-[A-Z]{3}-[0-9]{4}$')
WHERE "oper_prefijo_usado" IS NULL
  AND "oper_identificador" ~ '^[A-Z]{1,12}-[0-9]{3}-[0-9]{2}-[A-Z]{3}-[0-9]{4}$';

DO $$
DECLARE
  sin_patron INTEGER;
BEGIN
  SELECT count(*) INTO sin_patron FROM "t_operativo" WHERE "oper_prefijo_usado" IS NULL;
  IF sin_patron > 0 THEN
    RAISE NOTICE 'Id Operativo: % operativos con identificador fuera del patrón quedaron sin prefijo_usado.', sin_patron;
  END IF;
END $$;

-- 6b. Carga inicial del formulario DMIT (el 7): TIPO_ELEGIBLE con OC e IC y la regla {AMC} -> IC.
--     Se busca por código y AMC por sigla: los id cambian entre entornos. Sin el formulario
--     (otra base) no se siembra nada.
UPDATE "t_formulario" SET "form_modo_id" = 'TIPO_ELEGIBLE'
WHERE "form_codigo" = 'DMIT' AND "form_modo_id" = 'PREFIJO_FIJO'
  AND NOT EXISTS (SELECT 1 FROM "t_formulario_tipo_operativo" t
                  JOIN "t_formulario" f ON f."form_id" = t."form_id" WHERE f."form_codigo" = 'DMIT');

INSERT INTO "t_formulario_tipo_operativo" ("form_id", "ftop_codigo", "ftop_nombre", "ftop_orden", "ftop_activo")
SELECT f."form_id", v.codigo, v.nombre, v.orden, true
FROM "t_formulario" f
CROSS JOIN (VALUES ('OC', 'Operativo de Control', 1), ('IC', 'Intervención de Control', 2)) AS v(codigo, nombre, orden)
WHERE f."form_codigo" = 'DMIT'
ON CONFLICT ("form_id", "ftop_codigo") DO NOTHING;

INSERT INTO "t_formulario_regla_tipo" ("form_id", "rtip_criterio", "rtip_tipo_si_cumple", "rtip_tipo_en_otro_caso")
SELECT f."form_id", 'INSTITUCIONES_EXACTAS', 'IC', 'OC'
FROM "t_formulario" f
WHERE f."form_codigo" = 'DMIT'
  AND EXISTS (SELECT 1 FROM "t_institucion" i WHERE i."form_id" = f."form_id" AND i."inst_sigla" = 'AMC')
ON CONFLICT ("form_id") DO NOTHING;

INSERT INTO "t_formulario_regla_institucion" ("form_id", "inst_id")
SELECT r."form_id", i."inst_id"
FROM "t_formulario_regla_tipo" r
JOIN "t_formulario" f ON f."form_id" = r."form_id"
JOIN "t_institucion" i ON i."form_id" = r."form_id" AND i."inst_sigla" = 'AMC'
WHERE f."form_codigo" = 'DMIT'
ON CONFLICT DO NOTHING;

-- 6c. Los operativos YA existentes del formulario de tipo elegible conservan su Id y quedan con
--     el tipo que su prefijo nombra (OC). Así «Editar operativo» muestra el tipo bloqueado.
UPDATE "t_operativo" o
SET "oper_tipo_codigo" = o."oper_prefijo_usado"
FROM "t_formulario_tipo_operativo" t
WHERE t."form_id" = o."form_id"
  AND t."ftop_codigo" = o."oper_prefijo_usado"
  AND o."oper_tipo_codigo" IS NULL
  AND o."oper_origen_id" IS NULL;

-- 6d. Contadores: el máximo existente por (formulario, prefijo, fecha) de los formularios de
--     tipo elegible, para que el correlativo continúe desde ahí. GREATEST: re-ejecutar no baja.
INSERT INTO "t_contador_id_operativo" ("form_id", "ciop_prefijo", "ciop_fecha", "ciop_ultimo_numero")
SELECT o."form_id", o."oper_prefijo_usado", c."cuad_fecha", max(o."oper_secuencial")
FROM "t_operativo" o
JOIN "t_cuadro_diario" c ON c."cuad_id" = o."cuad_id"
JOIN "t_formulario" f ON f."form_id" = o."form_id"
WHERE f."form_modo_id" = 'TIPO_ELEGIBLE' AND o."oper_prefijo_usado" IS NOT NULL
GROUP BY o."form_id", o."oper_prefijo_usado", c."cuad_fecha"
ON CONFLICT ("form_id", "ciop_prefijo", "ciop_fecha")
DO UPDATE SET "ciop_ultimo_numero" = GREATEST("t_contador_id_operativo"."ciop_ultimo_numero", EXCLUDED."ciop_ultimo_numero");

-- 7. Índice único. Antes se comprueba que el relleno no deje duplicados: si los hubiera, la
--    migración se detiene con un mensaje en lugar de fallar a medias.
DO $$
DECLARE
  repetidos INTEGER;
BEGIN
  SELECT count(*) INTO repetidos FROM (
    SELECT 1 FROM "t_operativo"
    WHERE "oper_prefijo_usado" IS NOT NULL
    GROUP BY "cuad_id", "form_id", "oper_prefijo_usado", "oper_secuencial"
    HAVING count(*) > 1
  ) d;
  IF repetidos > 0 THEN
    RAISE EXCEPTION 'Id Operativo: hay % combinaciones (cuadro, formulario, prefijo, número) repetidas; revise los datos antes de migrar.', repetidos;
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS "uq_operativo_prefijo_numero"
  ON "t_operativo"("cuad_id", "form_id", "oper_prefijo_usado", "oper_secuencial");
