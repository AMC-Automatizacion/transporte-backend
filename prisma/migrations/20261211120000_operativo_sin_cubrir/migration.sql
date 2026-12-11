-- ═══════════════════════════════════════════════════════════════════════════════
-- SIN CUBRIR (2026-12-11, plan `docs/PLAN-flujo-jornada-secuencial.md`, fase 3).
--
-- Cuando la DAF no puede cubrir el transporte de un operativo lo marca «Sin cubrir» con un motivo
-- obligatorio. La marca no bloquea la firma de la Matriz (el operativo deja de contar como
-- transporte pendiente) y avisa a quien lo registró. Asignar conductor y placa la borra.
--
-- a) `oper_sin_cubrir_motivo`, `oper_sin_cubrir_en` y `oper_sin_cubrir_por`: los tres o ninguno
--    (`ck_operativo_sin_cubrir`).
-- b) `SIN_TRANSPORTE` en `e_tipo_notificacion`: el aviso a quien registró.
--
-- Aditiva e IDEMPOTENTE. Reversión: `prisma/reversiones/20261211120000_operativo_sin_cubrir.sql`.
-- ═══════════════════════════════════════════════════════════════════════════════

ALTER TABLE t_operativo ADD COLUMN IF NOT EXISTS oper_sin_cubrir_motivo VARCHAR(250) NULL;
ALTER TABLE t_operativo ADD COLUMN IF NOT EXISTS oper_sin_cubrir_en TIMESTAMPTZ(3) NULL;
ALTER TABLE t_operativo ADD COLUMN IF NOT EXISTS oper_sin_cubrir_por INTEGER NULL;

COMMENT ON COLUMN t_operativo.oper_sin_cubrir_motivo IS
  'Por qué la DAF no cubrió el transporte del operativo (2026-12-11). Nulo si no está marcado.';
COMMENT ON COLUMN t_operativo.oper_sin_cubrir_en IS
  'Cuándo la DAF lo marcó «Sin cubrir» (2026-12-11).';
COMMENT ON COLUMN t_operativo.oper_sin_cubrir_por IS
  'Usuario de la DAF que lo marcó «Sin cubrir» (2026-12-11). Sin FK, como oper_creado_por.';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'ck_operativo_sin_cubrir'
  ) THEN
    ALTER TABLE t_operativo
      ADD CONSTRAINT ck_operativo_sin_cubrir CHECK (
        (oper_sin_cubrir_motivo IS NULL AND oper_sin_cubrir_en IS NULL AND oper_sin_cubrir_por IS NULL)
        OR (btrim(oper_sin_cubrir_motivo) <> '' AND oper_sin_cubrir_en IS NOT NULL AND oper_sin_cubrir_por IS NOT NULL)
      );
  END IF;
END $$;

ALTER TYPE e_tipo_notificacion ADD VALUE IF NOT EXISTS 'SIN_TRANSPORTE';
