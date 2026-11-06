-- ═══════════════════════════════════════════════════════════════════════════════
-- Microservicio: transporte · Módulo: Cuadro de Colores · Feature: Transporte requerido
-- Migración: 20261023090000_tipo_transporte_otra_institucion (2026-10-23). SOLO ENUMERADO, ADITIVA.
--
-- VEHÍCULO DE OTRA INSTITUCIÓN: el personal se moviliza en el vehículo de otra institución (p. ej.
-- GIR) y la DAF NO asigna vehículo. Como PROPIOS_MEDIOS, es solo el tipo: no genera tramos ni
-- alertas de transporte —lo decide `pideVehiculoDaf` en `operativos/domain/tipo-transporte.ts`, no
-- la base— y cuál institución lo presta, si hace falta, va en las observaciones del operativo.
--
-- IDEMPOTENTE: `ADD VALUE IF NOT EXISTS`. Va SIN transacción explícita: un valor de enumerado
-- recién añadido no puede usarse en la misma transacción.
-- ═══════════════════════════════════════════════════════════════════════════════

ALTER TYPE "e_tipo_transporte" ADD VALUE IF NOT EXISTS 'OTRA_INSTITUCION';
