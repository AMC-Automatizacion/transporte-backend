-- Reversion de 20261124220000_traslados_base_matriz (2026-11-24).
-- Quita las marcas de la base. La zonal MATRIZ y el vinculo del garaje se conservan: pueden tener
-- traslados, tramos o destinos que dependan de ellos; si hace falta, se desvinculan a mano.

ALTER TABLE public.t_zonal DROP COLUMN IF EXISTS zona_direccion;
ALTER TABLE public.t_zonal DROP COLUMN IF EXISTS zona_confirmada;
ALTER TABLE public.t_zonal DROP COLUMN IF EXISTS zona_es_base;
