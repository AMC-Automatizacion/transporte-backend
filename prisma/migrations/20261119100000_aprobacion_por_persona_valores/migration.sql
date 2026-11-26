-- Microservicio: transporte · Modulo: Cuadro de Colores · Feature: Aprobacion por persona
-- Migracion: 20261119100000_aprobacion_por_persona_valores (2026-11-19)
-- Responsabilidad: Anadir la accion CAMBIO_POSTERIOR al historial de la aprobacion.
--
-- Una parte ya aprobada vuelve a pendiente cuando otro departamento edita un operativo
-- compartido: la jornada de ese departamento regresa a EN_REVISION con este evento.
--
-- SOLO EL VALOR, Y EN SU PROPIA MIGRACION: `ALTER TYPE ... ADD VALUE` no puede usarse en la misma
-- transaccion que lo anade (la migracion siguiente lo usa). Aditiva e idempotente.

ALTER TYPE public.e_accion_aprobacion ADD VALUE IF NOT EXISTS 'CAMBIO_POSTERIOR';
