-- Reversion de 20261124180000_flota_garajes_prototipo (2026-11-24).
-- Quita las columnas y los dos umbrales del kilometraje. Los datos cargados en ellas se pierden.

DELETE FROM public.t_parametro_politica
 WHERE para_clave IN ('DAF_KM_UMBRAL_MANTENIMIENTO', 'DAF_KM_SALTO_CONFIRMAR');
ALTER TABLE public.t_ubicacion_flota DROP CONSTRAINT IF EXISTS ck_ubicacion_capacidad;
ALTER TABLE public.t_ubicacion_flota DROP COLUMN IF EXISTS ubic_capacidad;
ALTER TABLE public.t_ubicacion_flota DROP COLUMN IF EXISTS ubic_direccion;
ALTER TABLE public.t_conductor DROP COLUMN IF EXISTS cond_licencia_vencimiento;
ALTER TABLE public.t_vehiculo DROP CONSTRAINT IF EXISTS ck_vehiculo_anio;
ALTER TABLE public.t_vehiculo DROP COLUMN IF EXISTS vehi_km_anterior;
ALTER TABLE public.t_vehiculo DROP COLUMN IF EXISTS vehi_anio;
ALTER TABLE public.t_vehiculo DROP COLUMN IF EXISTS vehi_modelo;
ALTER TABLE public.t_vehiculo DROP COLUMN IF EXISTS vehi_marca;
