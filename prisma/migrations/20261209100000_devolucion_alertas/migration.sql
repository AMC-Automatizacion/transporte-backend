-- ═══════════════════════════════════════════════════════════════════════════════
-- LAS ALERTAS QUE EL APROBADOR INCLUYE AL DEVOLVER (2026-12-09, plan «devolver con observaciones»).
--
-- El modal «Devolver» lista las alertas del panel «Estado de la jornada» con casillas. El motivo
-- numerado sigue en `jobs_texto`; aquí va además la lista estructurada `[{ tipo, operativos }]`, para
-- que el departamento vea marcadas como «observado por el aprobador» las alertas incluidas.
--
-- Solo la observación general de «Devolver» la lleva. Nula en las demás observaciones y en las
-- devoluciones anteriores (la pantalla conserva la lectura por texto). IDEMPOTENTE.
-- Reversión: `prisma/reversiones/20261209100000_devolucion_alertas.sql`.
-- ═══════════════════════════════════════════════════════════════════════════════

ALTER TABLE t_jornada_observacion ADD COLUMN IF NOT EXISTS jobs_alertas JSONB NULL;

COMMENT ON COLUMN t_jornada_observacion.jobs_alertas IS
  'Alertas del panel incluidas al devolver: [{ "tipo": "sin-personal", "operativos": ["OCF-001"] }]. Solo en la observación general de Devolver.';
