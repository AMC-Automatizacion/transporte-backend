-- Reversión de `20261211120000_operativo_sin_cubrir`. Borra las marcas «Sin cubrir» y su motivo:
-- respaldar antes. `SIN_TRANSPORTE` queda en `e_tipo_notificacion` (PostgreSQL no retira valores de
-- un enumerado sin recrear el tipo). Después, quitar la fila de `_prisma_migrations`.
ALTER TABLE t_operativo DROP CONSTRAINT IF EXISTS ck_operativo_sin_cubrir;
ALTER TABLE t_operativo DROP COLUMN IF EXISTS oper_sin_cubrir_por;
ALTER TABLE t_operativo DROP COLUMN IF EXISTS oper_sin_cubrir_en;
ALTER TABLE t_operativo DROP COLUMN IF EXISTS oper_sin_cubrir_motivo;
