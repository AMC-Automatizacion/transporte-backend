-- Microservicio: transporte · Modulo: Cuadro de Colores · Feature: Aprobacion de la Jornada del Dia
-- Migracion: 20261118120000_jornada_reabrir (2026-11-18)
-- Responsabilidad: Anadir la accion REABRIR al historial de la aprobacion.
--
-- El Aprobador de un departamento reabre su jornada APROBADA para agregar operativos de urgencia:
-- queda DEVUELTA y vuelve a pasar por aprobacion. El evento se guarda en
-- t_jornada_aprobacion_evento con esta accion.
--
-- SOLO EL VALOR, Y EN SU PROPIA MIGRACION: `ALTER TYPE ... ADD VALUE` no puede usarse en la misma
-- transaccion que lo anade. Aditiva e idempotente.

ALTER TYPE public.e_accion_aprobacion ADD VALUE IF NOT EXISTS 'REABRIR';
