-- Plantilla de la orden de servicio configurable (2026-11-11).
-- Aditiva e idempotente.
--
-- 1 · Columnas:
--   plor_configuracion / plov_configuracion: el ARMADO del documento por version de plantilla
--     (encabezado PARA/ASUNTO, tabla de control, columnas del Apartado Cuarto, IDS de la tabla
--     inferior). NULA = el PDF de antes (domain/configuracion-plantilla.ts), asi que ninguna version
--     existente cambia.
--   oser_operativos_foto: las filas del Apartado Cuarto tal como estaban al quedar VIGENTE la orden.
--     Una vigente se imprime con su foto; un borrador, en vivo.
--
-- 2 · Datos: por cada formato de departamento que todavia no tiene configuracion, crea la VERSION
--   SIGUIENTE con encabezado y tabla de control apagados, columnas Fecha / Zonal / Institucion e IDS
--   abajo, y en el Apartado Primero «Funcionarios responsables: {{funcionarios}}» en lugar de
--   «Verificar apartado 4». Pasa a esa version SOLO los borradores (vigentes sin numero), como hace
--   «Guardar plantilla». Las vigentes y sus numeros no se tocan. Una traza por formato.

BEGIN;

ALTER TABLE public.t_plantilla_orden
  ADD COLUMN IF NOT EXISTS plor_configuracion JSONB NULL;
ALTER TABLE public.t_plantilla_orden_version
  ADD COLUMN IF NOT EXISTS plov_configuracion JSONB NULL;
ALTER TABLE public.t_orden_servicio
  ADD COLUMN IF NOT EXISTS oser_operativos_foto JSONB NULL;

WITH por_migrar AS (
  SELECT plor_id,
         plor_version + 1 AS nueva_version,
         regexp_replace(
           plor_apartados::text,
           'Funcionarios responsables:\s*Verificar apartado 4\.?',
           'Funcionarios responsables: {{funcionarios}}',
           'g'
         )::jsonb AS apartados,
         plor_datos_generales AS datos_generales,
         '{"mostrarEncabezado": false, "mostrarTablaControl": false, "columnasApartado4": ["fecha", "zonal", "institucion"], "idsTablaInferior": true}'::jsonb AS configuracion
    FROM public.t_plantilla_orden
   WHERE plor_departamento IS NOT NULL
     AND plor_configuracion IS NULL
),
versiones AS (
  INSERT INTO public.t_plantilla_orden_version (
    plor_id, plov_version, plov_apartados, plov_datos_generales, plov_configuracion, plov_creado_por
  )
  SELECT plor_id, nueva_version, apartados, datos_generales, configuracion, NULL
    FROM por_migrar
  RETURNING plor_id, plov_version
),
plantillas AS (
  UPDATE public.t_plantilla_orden p
     SET plor_version = m.nueva_version,
         plor_apartados = m.apartados,
         plor_configuracion = m.configuracion,
         plor_actualizado_en = CURRENT_TIMESTAMP
    FROM por_migrar m
   WHERE p.plor_id = m.plor_id
  RETURNING p.plor_id, p.plor_version
),
borradores AS (
  UPDATE public.t_orden_servicio o
     SET oser_plantilla_version = pl.plor_version
    FROM plantillas pl
   WHERE o.oser_plantilla_id = pl.plor_id
     AND o.oser_vigente
     AND o.oser_numero_secuencial IS NULL
  RETURNING o.oser_plantilla_id
)
INSERT INTO public.t_auditoria (
  audi_entidad, audi_entidad_id, audi_accion, audi_campo, audi_valor_anterior, audi_valor_nuevo,
  audi_usuario, audi_rol, audi_correlacion
)
SELECT 't_plantilla_orden', pl.plor_id, 'ACTUALIZAR', 'plor_version',
       (pl.plor_version - 1)::text,
       pl.plor_version::text || ' (configurable; borradores movidos: ' ||
         (SELECT count(*) FROM borradores b WHERE b.oser_plantilla_id = pl.plor_id)::text || ')',
       0, 'DIRECTOR', 'migracion-20261111090000'
  FROM plantillas pl;

COMMIT;
