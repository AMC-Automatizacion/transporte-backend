-- ═══════════════════════════════════════════════════════════════════════════════
-- LA ZONAL DE UN FORMULARIO TOMA EL NOMBRE DEL MAESTRO, 2026-11-05.
--
-- «Zonas de la ciudad» (`t_zonal`) es la ÚNICA fuente del nombre de una zonal. Un formulario no
-- crea zonales: agrega zonas del maestro a su configuración. `zofo_nombre` duplicaba ese nombre y
-- se desfasaba al renombrar la zona: Catálogos y el registro mostraban el viejo; Mis operativos,
-- la Matriz y las órdenes, el nuevo.
--
-- NO SE PIERDE NADA SIN VISTO BUENO. Si alguna zonal de formulario tiene un nombre distinto al de
-- su zona, la migración se detiene y los lista. Antes de instalar se corre el reporte
-- `npm run reporte:nombres-zonales`, que muestra lo mismo sin tocar nada.
--
-- IDEMPOTENTE: si la columna ya no existe, no hace nada.
-- ═══════════════════════════════════════════════════════════════════════════════

DO $$
DECLARE
  distintos TEXT;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_schema = 'public'
       AND table_name = 't_zonal_formulario'
       AND column_name = 'zofo_nombre'
  ) THEN
    RETURN;
  END IF;

  EXECUTE $q$
    SELECT string_agg(
             format('formulario %s, «%s» (la zona se llama «%s»)', f.form_numero, zf.zofo_nombre, z.zona_nombre),
             '; ' ORDER BY f.form_numero, z.zona_orden)
      FROM public.t_zonal_formulario zf
      JOIN public.t_zonal z ON z.zona_id = zf.zona_id
      JOIN public.t_formulario f ON f.form_id = zf.form_id
     WHERE zf.zofo_nombre <> z.zona_nombre
  $q$ INTO distintos;

  IF distintos IS NOT NULL THEN
    RAISE EXCEPTION 'Hay zonales de formulario con un nombre distinto al de su zona: %. Decida cada caso (renombrar la zona en «Zonas de la ciudad» o aceptar el nombre del maestro) antes de aplicar esta migración.', distintos;
  END IF;

  DROP INDEX IF EXISTS public.uq_zonal_formulario_nombre;
  ALTER TABLE public.t_zonal_formulario DROP COLUMN zofo_nombre;
END $$;
