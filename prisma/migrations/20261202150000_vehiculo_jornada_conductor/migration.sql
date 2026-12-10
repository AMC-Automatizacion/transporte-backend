-- Conductor del día en «Vehículos de hoy» (2026-12-02, plan docs/PLAN-vehiculos-hoy-conductor.md).
--   El vehículo habitual del conductor pasa a ser solo una sugerencia: quién conduce cada vehículo
--   se decide por jornada al confirmar los que salen. `cond_id` es ese conductor; nulo en los que no
--   salen y en las confirmaciones anteriores (siguen usando el habitual).
--   Un conductor conduce un solo vehículo por día: índice único parcial por fecha.
-- Aditiva e idempotente.

ALTER TABLE "t_vehiculo_jornada" ADD COLUMN IF NOT EXISTS "cond_id" INTEGER;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_vehiculo_jornada_conductor') THEN
    ALTER TABLE "t_vehiculo_jornada"
      ADD CONSTRAINT "fk_vehiculo_jornada_conductor"
      FOREIGN KEY ("cond_id") REFERENCES "t_conductor"("cond_id") ON DELETE SET NULL;
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS "uq_vehiculo_jornada_conductor"
  ON "t_vehiculo_jornada" ("vejo_fecha", "cond_id")
  WHERE "cond_id" IS NOT NULL;
