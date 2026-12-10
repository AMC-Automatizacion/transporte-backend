-- ═══════════════════════════════════════════════════════════════════════════════
-- TRÁMITE POR IDENTIFICADOR (2026-12-10, plan `docs/PLAN-f8-tramite-por-identificador.md`).
--
-- En el registro por zonas cada unidad de CANTIDAD es un operativo (un id). Desde esta fecha cada
-- id lleva su trámite de Inspección o, sin él, un memorando u oficio y un motivo, que la Orden de
-- servicio imprime en el Apartado Cuarto (IDS · MEMORANDO U OFICIO · MOTIVO).
--
-- a) `form_tramite_por_identificador`: la configuración que lo activa. Se enciende donde el
--    formulario registra por zonas (hoy el 8); se edita en «Formularios del cuadro».
-- b) `oper_memorando_oficio` y `oper_motivo_sin_tramite`: solo sin trámite; los dos o ninguno.
--    El trámite elegido sigue en `t_operativo_tramite_inspeccion`, en la asignación del id.
--
-- Aditiva e IDEMPOTENTE. Reversión: `prisma/reversiones/20261210120000_tramite_por_identificador.sql`.
-- ═══════════════════════════════════════════════════════════════════════════════

ALTER TABLE t_formulario
  ADD COLUMN IF NOT EXISTS form_tramite_por_identificador BOOLEAN NOT NULL DEFAULT FALSE;

COMMENT ON COLUMN t_formulario.form_tramite_por_identificador IS
  'Cada id del registro por zonas lleva su trámite de Inspección o memorando y motivo (2026-12-10).';

UPDATE t_formulario
   SET form_tramite_por_identificador = TRUE
 WHERE form_cantidad_por_zona = TRUE
   AND form_tramite_por_identificador = FALSE;

ALTER TABLE t_operativo ADD COLUMN IF NOT EXISTS oper_memorando_oficio VARCHAR(60) NULL;
ALTER TABLE t_operativo ADD COLUMN IF NOT EXISTS oper_motivo_sin_tramite VARCHAR(250) NULL;

COMMENT ON COLUMN t_operativo.oper_memorando_oficio IS
  'Memorando u oficio del id sin trámite de Inspección (2026-12-10). Nulo con trámite.';
COMMENT ON COLUMN t_operativo.oper_motivo_sin_tramite IS
  'Motivo del id sin trámite de Inspección (2026-12-10). Nulo con trámite.';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'ck_operativo_sin_tramite'
  ) THEN
    ALTER TABLE t_operativo
      ADD CONSTRAINT ck_operativo_sin_tramite CHECK (
        (oper_memorando_oficio IS NULL AND oper_motivo_sin_tramite IS NULL)
        OR (btrim(oper_memorando_oficio) <> '' AND btrim(oper_motivo_sin_tramite) <> '')
      );
  END IF;
END $$;
