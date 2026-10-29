-- ═══════════════════════════════════════════════════════════════════════════════
-- Microservicio: transporte · Módulo: Cuadro de Colores · Feature: Operativos
-- Migración: 20261027090000_id_de_registro_obligatorio (2026-10-27).
--
-- TODO OPERATIVO LLEVA SU ID DE REGISTRO. `oper_grupo_registro` nació el 2026-09-17 solo para
-- las patrullas, y desde el 2026-09-21 también para el Form 8; en el resto quedaba NULL. Desde
-- hoy es el id único del operativo-registro (decisión del negocio): lo comparten los operativos
-- que nacen de un mismo registro y cada registro de un solo operativo tiene el suyo.
--
-- 1. RELLENO. Cada operativo sin id recibe uno propio: cada uno nació en su propio registro (un
--    formulario de un operativo, o un adicional). Los lotes ya enlazados no se tocan.
-- 2. OBLIGATORIO. NOT NULL con `gen_random_uuid()` por omisión (PostgreSQL 13+), para que ningún
--    camino de alta lo deje vacío.
-- 3. ÍNDICE. Ya no es solo un enlace de presentación: se busca por él (patrulla, lote del 8,
--    composición RN-31/32).
--
-- Agrupar en pantalla ya NO se deduce de «tiene id»: lo decide `esLoteDeRegistro`
-- (formularios `variosPorPersona`, sin el adicional).
--
-- Idempotente: el UPDATE solo toca NULL y el índice usa IF NOT EXISTS.
-- ═══════════════════════════════════════════════════════════════════════════════

UPDATE "t_operativo"
SET "oper_grupo_registro" = gen_random_uuid()
WHERE "oper_grupo_registro" IS NULL;

ALTER TABLE "t_operativo"
  ALTER COLUMN "oper_grupo_registro" SET DEFAULT gen_random_uuid(),
  ALTER COLUMN "oper_grupo_registro" SET NOT NULL;

CREATE INDEX IF NOT EXISTS "idx_operativo_grupo_registro"
  ON "t_operativo" ("oper_grupo_registro");
