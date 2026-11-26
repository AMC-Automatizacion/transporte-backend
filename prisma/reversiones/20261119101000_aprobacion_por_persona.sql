-- ═══════════════════════════════════════════════════════════════════════════════
-- Reversión de las migraciones 20261119101000_aprobacion_por_persona y
-- 20261119100000_aprobacion_por_persona_valores (2026-11-19).
--
-- Prisma no tiene migraciones hacia atrás: esto se ejecuta a mano con psql y después se borran
-- las filas de las migraciones en _prisma_migrations. Se pierden las partes aprobadas por persona:
-- la aprobación vuelve a ser solo por departamento. Las jornadas que la migración devolvió a
-- EN_REVISION se quedan así (su evento CAMBIO_POSTERIOR queda en el historial).
--
-- El valor CAMBIO_POSTERIOR de e_accion_aprobacion NO se retira: PostgreSQL no borra valores de un
-- enumerado y el historial puede usarlo. El código anterior no lo produce.
-- Idempotente.
-- ═══════════════════════════════════════════════════════════════════════════════

BEGIN;

DROP TABLE IF EXISTS "t_jornada_aprobacion_asignacion";
DROP TYPE IF EXISTS "e_estado_parte";
ALTER TABLE "t_jornada_observacion" DROP COLUMN IF EXISTS "func_id";
DROP INDEX IF EXISTS "idx_asignacion_departamento";
ALTER TABLE "t_asignacion_personal" DROP COLUMN IF EXISTS "aper_departamento";

DELETE FROM "_prisma_migrations"
 WHERE "migration_name" IN (
   '20261119101000_aprobacion_por_persona',
   '20261119100000_aprobacion_por_persona_valores'
 );

COMMIT;
