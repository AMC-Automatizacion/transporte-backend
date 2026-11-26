-- ═══════════════════════════════════════════════════════════════════════════════
-- Reversión de la migración 20261118090000_id_operativo_tipo_elegible (2026-11-18).
--
-- Prisma no tiene migraciones hacia atrás: esto se ejecuta a mano con psql y después se borra la
-- fila de la migración en _prisma_migrations. Los identificadores emitidos NO cambian (nunca se
-- tocaron): solo se retiran la configuración, el contador y las dos columnas nuevas. Los
-- operativos IC del formulario 7 conservan su Id; al volver al código anterior el 7 numera de
-- nuevo con su prefijo predeterminado (OC).
-- Idempotente.
-- ═══════════════════════════════════════════════════════════════════════════════

BEGIN;

DROP INDEX IF EXISTS "uq_operativo_prefijo_numero";
ALTER TABLE "t_operativo"
  DROP COLUMN IF EXISTS "oper_tipo_codigo",
  DROP COLUMN IF EXISTS "oper_prefijo_usado";

DROP TABLE IF EXISTS "t_contador_id_operativo";
DROP TABLE IF EXISTS "t_formulario_regla_institucion";
DROP TABLE IF EXISTS "t_formulario_regla_tipo";
DROP TABLE IF EXISTS "t_formulario_tipo_operativo";

ALTER TABLE "t_formulario" DROP COLUMN IF EXISTS "form_modo_id";
DROP TYPE IF EXISTS "e_criterio_tipo_defecto";
DROP TYPE IF EXISTS "e_modo_id_operativo";

DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261118090000_id_operativo_tipo_elegible';

COMMIT;
