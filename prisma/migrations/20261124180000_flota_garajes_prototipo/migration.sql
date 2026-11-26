-- Microservicio: transporte · Modulo: Transporte DAF · Feature: Flota y garajes
-- Migracion: 20261124180000_flota_garajes_prototipo (2026-11-24)
-- Responsabilidad: Los datos que pide el prototipo de Flota y garajes
--   (docs/PLAN-flota-garajes-prototipo.md): marca, modelo y año del vehiculo, el kilometraje
--   anterior a la ultima edicion, el vencimiento de la licencia, la direccion y la capacidad del
--   garaje, y dos umbrales del kilometraje. Todo opcional y aditivo. Idempotente.

ALTER TABLE public.t_vehiculo ADD COLUMN IF NOT EXISTS vehi_marca VARCHAR(60);
ALTER TABLE public.t_vehiculo ADD COLUMN IF NOT EXISTS vehi_modelo VARCHAR(60);
ALTER TABLE public.t_vehiculo ADD COLUMN IF NOT EXISTS vehi_anio SMALLINT;
ALTER TABLE public.t_vehiculo ADD COLUMN IF NOT EXISTS vehi_km_anterior INTEGER;
ALTER TABLE public.t_vehiculo DROP CONSTRAINT IF EXISTS ck_vehiculo_anio;
ALTER TABLE public.t_vehiculo
  ADD CONSTRAINT ck_vehiculo_anio CHECK (vehi_anio IS NULL OR vehi_anio BETWEEN 1980 AND 2100);

ALTER TABLE public.t_conductor ADD COLUMN IF NOT EXISTS cond_licencia_vencimiento DATE;

ALTER TABLE public.t_ubicacion_flota ADD COLUMN IF NOT EXISTS ubic_direccion VARCHAR(200);
ALTER TABLE public.t_ubicacion_flota ADD COLUMN IF NOT EXISTS ubic_capacidad SMALLINT;
ALTER TABLE public.t_ubicacion_flota DROP CONSTRAINT IF EXISTS ck_ubicacion_capacidad;
ALTER TABLE public.t_ubicacion_flota
  ADD CONSTRAINT ck_ubicacion_capacidad CHECK (ubic_capacidad IS NULL OR ubic_capacidad BETWEEN 1 AND 999);

INSERT INTO public.t_parametro_politica (
  para_clave, para_valor, para_tipo, para_descripcion, para_unidad, para_minimo, para_maximo,
  para_valor_siembra
)
VALUES
  ('DAF_KM_UMBRAL_MANTENIMIENTO', '250000', 'ENTERO',
   'Transporte DAF. Kilometraje desde el que la flota marca «Revisar»: supera el umbral de mantenimiento.',
   'km', '1000', '9999999', '250000'),
  ('DAF_KM_SALTO_CONFIRMAR', '100000', 'ENTERO',
   'Transporte DAF. Si al editar un vehiculo el kilometraje sube mas que esto, se pide confirmar el dato.',
   'km', '100', '9999999', '100000')
ON CONFLICT DO NOTHING;
