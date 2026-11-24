-- Microservicio: transporte · Modulo: Cuadro de Colores · Feature: Reparto de carga
-- Migracion: 20261124150000_equidad_margen_veinte (2026-11-24)
-- Responsabilidad: La banda de «en su parte» pasa de ±25 % a ±20 % de la cuota justa del puesto
--   (docs/PLAN-registro-ajustes-prototipo.md, B2). Solo cambia el valor y la siembra si siguen en
--   0.25: un valor que un administrador ya ajusto no se pisa. Idempotente.

UPDATE public.t_parametro_politica
   SET para_valor = '0.20'
 WHERE para_clave = 'EQUIDAD_MARGEN'
   AND para_valor IN ('0.25', '0,25');

UPDATE public.t_parametro_politica
   SET para_valor_siembra = '0.20'
 WHERE para_clave = 'EQUIDAD_MARGEN'
   AND (para_valor_siembra IS NULL OR para_valor_siembra IN ('0.25', '0,25'));
