-- Microservicio: transporte · Modulo: Cuadro de Colores · Feature: Aprobacion de jornada unificada
-- Migracion: 20261119120000_aprobacion_unificada_valores (2026-11-19)
-- Responsabilidad: Anadir al historial los eventos de sistema por operativo compartido.
--
-- APROBACION_PARCIAL: «INECU-001 +2 · Aprobacion parcial · 1 de 2».
-- APROBADO_POR_TODOS: «OCECU-001 aprobado por todos».
-- Solo los valores y en su propia migracion (`ADD VALUE` no se usa en la misma transaccion que lo
-- anade). Aditiva e idempotente.

ALTER TYPE public.e_accion_aprobacion ADD VALUE IF NOT EXISTS 'APROBACION_PARCIAL';
ALTER TYPE public.e_accion_aprobacion ADD VALUE IF NOT EXISTS 'APROBADO_POR_TODOS';
