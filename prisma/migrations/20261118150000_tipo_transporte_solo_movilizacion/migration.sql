-- ═══════════════════════════════════════════════════════════════════════════════
-- Microservicio: transporte · Módulo: Cuadro de Colores · Feature: Transporte requerido
-- Migración: 20261118150000_tipo_transporte_solo_movilizacion (2026-11-18). SOLO ENUMERADO, ADITIVA.
--
-- SOLO MOVILIZACIÓN: el conductor y el vehículo acompañan al equipo de inicio a fin del operativo
-- solo para movilizarse; NO dejan ni retiran a nadie y la unidad nunca se comparte. Ocupa al
-- conductor como COMPLETO (un tramo de inicio a fin) y es SIEMPRE exclusiva: lo deciden
-- `planificarTramos` y `macroSegunTipo` en el código, no la base.
--
-- IDEMPOTENTE: `ADD VALUE IF NOT EXISTS`. Va SIN transacción explícita: un valor de enumerado
-- recién añadido no puede usarse en la misma transacción. No toca datos existentes.
-- ═══════════════════════════════════════════════════════════════════════════════

ALTER TYPE "e_tipo_transporte" ADD VALUE IF NOT EXISTS 'SOLO_MOVILIZACION';
