-- ═══════════════════════════════════════════════════════════════════════════════
-- Microservicio: transporte · Módulo: Cuadro de Colores · Feature: Operativos
-- Migración: 20261028150000_registro_por_zonas (2026-10-28).
--
-- REGISTRO POR ZONAS DEL FORMULARIO 8. Un registro es UNA persona de UN tipo que atiende una o
-- más zonales en el mismo horario; cada zona lleva su lugar, su control y su cantidad de
-- identificadores, y el transporte es uno solo para todo el registro.
--
-- 1. `form_cantidad_por_zona`: dato del formulario, no un `if` con su número. Solo el 8.
-- 2. `t_registro_operativo`: la ZONA PRINCIPAL del registro (zonal y punto), clave
--    `oper_grupo_registro`. Es la que la DAF usa como origen y prioridad del transporte común.
-- 3. RELLENO: cada registro del 8 que ya existe recibe como principal la zonal de orden 1 y el
--    punto de su primer identificador. Hasta hoy todas las copias compartían zonal y punto, así
--    que el resultado es exacto.
--
-- Aditiva e idempotente: IF NOT EXISTS y ON CONFLICT DO NOTHING.
-- ═══════════════════════════════════════════════════════════════════════════════

ALTER TABLE "t_formulario"
  ADD COLUMN IF NOT EXISTS "form_cantidad_por_zona" BOOLEAN NOT NULL DEFAULT false;

UPDATE "t_formulario"
   SET "form_cantidad_por_zona" = true
 WHERE "form_numero" = 8
   AND "form_cantidad_por_zona" = false;

CREATE TABLE IF NOT EXISTS "t_registro_operativo" (
  "rope_grupo_registro" UUID NOT NULL,
  "form_id"             INTEGER NOT NULL,
  "zona_id"             INTEGER NOT NULL,
  "pcto_id"             INTEGER NOT NULL,
  "rope_creado_por"     INTEGER NOT NULL,
  "rope_creado_en"      TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "rope_modificado_por" INTEGER,
  "rope_modificado_en"  TIMESTAMPTZ(3),
  CONSTRAINT "t_registro_operativo_pkey" PRIMARY KEY ("rope_grupo_registro")
);

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_registro_formulario') THEN
    ALTER TABLE "t_registro_operativo" ADD CONSTRAINT "fk_registro_formulario"
      FOREIGN KEY ("form_id") REFERENCES "t_formulario"("form_id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_registro_zona') THEN
    ALTER TABLE "t_registro_operativo" ADD CONSTRAINT "fk_registro_zona"
      FOREIGN KEY ("zona_id") REFERENCES "t_zonal"("zona_id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_registro_punto') THEN
    ALTER TABLE "t_registro_operativo" ADD CONSTRAINT "fk_registro_punto"
      FOREIGN KEY ("pcto_id") REFERENCES "t_punto_encuentro"("pcto_id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS "idx_registro_formulario" ON "t_registro_operativo" ("form_id");
CREATE INDEX IF NOT EXISTS "idx_registro_zona"       ON "t_registro_operativo" ("zona_id");
CREATE INDEX IF NOT EXISTS "idx_registro_punto"      ON "t_registro_operativo" ("pcto_id");

-- Relleno: el primer identificador (menor secuencial) de cada registro ordinario del 8.
INSERT INTO "t_registro_operativo" ("rope_grupo_registro", "form_id", "zona_id", "pcto_id", "rope_creado_por")
SELECT DISTINCT ON (o."oper_grupo_registro")
       o."oper_grupo_registro", o."form_id", oz."zona_id", o."pcto_id", o."oper_creado_por"
  FROM "t_operativo" o
  JOIN "t_formulario" f ON f."form_id" = o."form_id" AND f."form_cantidad_por_zona" = true
  JOIN "t_operativo_zonal" oz ON oz."oper_id" = o."oper_id" AND oz."ozon_orden" = 1
 WHERE o."oper_origen_id" IS NULL
   AND o."oper_activo" = true
   AND o."pcto_id" IS NOT NULL
 ORDER BY o."oper_grupo_registro", o."oper_secuencial"
ON CONFLICT ("rope_grupo_registro") DO NOTHING;
