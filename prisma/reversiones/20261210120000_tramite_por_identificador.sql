-- Reversión de `20261210120000_tramite_por_identificador`. Borra el memorando y el motivo de los ids
-- sin trámite: respaldar antes. Después, quitar la fila de `_prisma_migrations`.
ALTER TABLE t_operativo DROP CONSTRAINT IF EXISTS ck_operativo_sin_tramite;
ALTER TABLE t_operativo DROP COLUMN IF EXISTS oper_motivo_sin_tramite;
ALTER TABLE t_operativo DROP COLUMN IF EXISTS oper_memorando_oficio;
ALTER TABLE t_formulario DROP COLUMN IF EXISTS form_tramite_por_identificador;
