-- Microservicio: transporte · Modulo: Transporte DAF · Feature: Traslados entre zonales
-- Migracion: 20261124220000_traslados_base_matriz (2026-11-24)
-- Responsabilidad: La base Matriz (docs/PLAN-traslados-zonales-prototipo.md, D1): una zonal marcada
--   como base, sector CENTRO, en Alpallana y Francisco Flor, sin confirmar hasta que la DAF lo
--   haga. Si ya existe con el codigo MATRIZ, se corrige; si no, se crea. El garaje «Matriz» toma esa
--   zonal y su direccion, asi se sugiere al planificar. Idempotente.

ALTER TABLE public.t_zonal ADD COLUMN IF NOT EXISTS zona_es_base BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE public.t_zonal ADD COLUMN IF NOT EXISTS zona_confirmada BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE public.t_zonal ADD COLUMN IF NOT EXISTS zona_direccion VARCHAR(200);

INSERT INTO public.t_zonal
  (zona_codigo, zona_nombre, zona_es_dmq, zona_orden, zona_activo, zona_sector,
   zona_es_base, zona_confirmada, zona_direccion)
VALUES
  ('MATRIZ', 'Matriz', FALSE, 100, TRUE, 'CENTRO', TRUE, FALSE, 'Alpallana y Francisco Flor, Quito')
ON CONFLICT (zona_codigo) DO UPDATE
   SET zona_sector = 'CENTRO',
       zona_es_base = TRUE,
       zona_activo = TRUE,
       zona_confirmada = FALSE,
       -- Al final del orden: la pantalla la pone primera por ser base, y quien toma «la primera
       -- zonal» del catalogo no la elige por accidente.
       zona_orden = 100,
       zona_direccion = COALESCE(public.t_zonal.zona_direccion, EXCLUDED.zona_direccion);

UPDATE public.t_ubicacion_flota u
   SET zona_id = z.zona_id,
       ubic_direccion = COALESCE(u.ubic_direccion, z.zona_direccion)
  FROM public.t_zonal z
 WHERE z.zona_codigo = 'MATRIZ'
   AND upper(trim(u.ubic_nombre)) = 'MATRIZ';
