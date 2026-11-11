-- Firma en lote de las ordenes de servicio (2026-11-11). Aditiva e idempotente.
--
-- t_orden_firma_lote: un lote firmado por la Direccion (quien, cuando, cuantas). La CLAVE del
--   certificado NUNCA se guarda: vive en la memoria del proceso mientras dura el lote.
-- t_orden_firma_lote_item: el estado de cada orden del lote (en cola, firmando, firmada, fallida o
--   ya firmada) con su motivo. Es lo que la pantalla consulta para el avance.
-- t_orden_firma.orfl_id: de que lote salio la firma (nulo si se firmo desde el cajon).

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'e_estado_firma_lote_item') THEN
    CREATE TYPE "e_estado_firma_lote_item" AS ENUM ('EN_COLA', 'FIRMANDO', 'FIRMADA', 'FALLIDA', 'YA_FIRMADA');
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS "t_orden_firma_lote" (
    "orfl_id"           UUID NOT NULL,
    "usua_id"           INTEGER NOT NULL,
    "orfl_total"        INTEGER NOT NULL,
    "orfl_firmadas"     INTEGER NOT NULL DEFAULT 0,
    "orfl_fallidas"     INTEGER NOT NULL DEFAULT 0,
    "orfl_omitidas"     INTEGER NOT NULL DEFAULT 0,
    "orfl_creado_en"    TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "orfl_terminado_en" TIMESTAMPTZ(3),
    CONSTRAINT "t_orden_firma_lote_pkey" PRIMARY KEY ("orfl_id"),
    CONSTRAINT "ck_firma_lote_total" CHECK ("orfl_total" > 0),
    CONSTRAINT "fk_firma_lote_usuario" FOREIGN KEY ("usua_id")
      REFERENCES "t_usuario" ("usua_id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "idx_firma_lote_usuario" ON "t_orden_firma_lote" ("usua_id", "orfl_creado_en" DESC);

CREATE TABLE IF NOT EXISTS "t_orden_firma_lote_item" (
    "orfl_id"           UUID NOT NULL,
    "oser_id"           INTEGER NOT NULL,
    "orli_orden"        INTEGER NOT NULL,
    "orli_estado"       "e_estado_firma_lote_item" NOT NULL DEFAULT 'EN_COLA',
    "orli_motivo"       VARCHAR(300),
    "orli_terminado_en" TIMESTAMPTZ(3),
    CONSTRAINT "t_orden_firma_lote_item_pkey" PRIMARY KEY ("orfl_id", "oser_id"),
    CONSTRAINT "fk_firma_lote_item_lote" FOREIGN KEY ("orfl_id")
      REFERENCES "t_orden_firma_lote" ("orfl_id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "fk_firma_lote_item_orden" FOREIGN KEY ("oser_id")
      REFERENCES "t_orden_servicio" ("oser_id") ON DELETE CASCADE ON UPDATE CASCADE
);
-- Al arrancar se buscan los lotes que quedaron a medias.
CREATE INDEX IF NOT EXISTS "idx_firma_lote_item_pendiente" ON "t_orden_firma_lote_item" ("orfl_id")
  WHERE "orli_estado" IN ('EN_COLA', 'FIRMANDO');

ALTER TABLE "t_orden_firma" ADD COLUMN IF NOT EXISTS "orfl_id" UUID NULL;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_orden_firma_lote') THEN
    ALTER TABLE "t_orden_firma"
      ADD CONSTRAINT "fk_orden_firma_lote" FOREIGN KEY ("orfl_id")
      REFERENCES "t_orden_firma_lote" ("orfl_id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

COMMIT;
