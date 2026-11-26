-- Microservicio: transporte · Modulo: Cuadro de Colores · Feature: Campana de notificaciones
-- Migracion: 20261119140000_notificaciones_normalizar (2026-11-19)
-- Responsabilidad: Dejar los avisos ya guardados como los crea hoy el sistema
--   (docs/PLAN-notificaciones-prototipo-operativos.md, B2 y B7):
--
--   1. noti_reemplazada_por: el aviso que dejo obsoleto a este (cadena de «N anteriores»).
--   2. Borra los avisos propios («Usted aprobo…» o con el nombre del destinatario como autor):
--      nunca debieron existir (decision D3).
--   3. A los avisos de la aprobacion de jornada sin clave les deduce tipo, fecha y departamento
--      (del enlace, del texto o del evento del Historial) y les reescribe titulo, detalle, enlace y
--      clave al formato actual: «Operativos reenvio la jornada · envio 2», «Navarrete aprobo la
--      jornada», «DMIP · Unidad de Operativos · jornada 20/11 · «motivo»».
--   4. Obsolescencia: por usuario y clave, todos salvo el mas reciente pasan a OBSOLETA, apuntando
--      al siguiente (decision D2). Los leidos conservan su fecha.
--   5. Resolucion, con los eventos reales de t_jornada_aprobacion_evento: el retiro queda RESUELTA;
--      un envio seguido de retiro, aprobacion o devolucion, RESUELTA; una devuelta o reabierta
--      seguida de un envio o reenvio, RESUELTA.
--
-- Idempotente: correrla dos veces deja lo mismo (3 solo toca los avisos sin clave; 4 y 5 recalculan
-- sobre el estado final). Los avisos que no son de la jornada (reportes, compartidos) no se tocan
-- salvo en 4. Reversion en prisma/reversiones/.

-- 1. La columna, su FK y su indice -------------------------------------------------------------
ALTER TABLE public.t_notificacion ADD COLUMN IF NOT EXISTS noti_reemplazada_por INTEGER;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_notificacion_reemplazada_por') THEN
    ALTER TABLE public.t_notificacion
      ADD CONSTRAINT fk_notificacion_reemplazada_por FOREIGN KEY (noti_reemplazada_por)
      REFERENCES public.t_notificacion (noti_id) ON UPDATE CASCADE ON DELETE SET NULL;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_notificacion_reemplazada_por
  ON public.t_notificacion (noti_reemplazada_por);

-- Funciones de apoyo, solo para esta sesion ------------------------------------------------------

-- «De La Guerra Portugal Lider Franklin» -> «De La Guerra» (como primerApellido del servicio).
CREATE OR REPLACE FUNCTION pg_temp.primer_apellido(nombre TEXT) RETURNS TEXT
LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE
  palabra TEXT;
  tomadas TEXT[] := ARRAY[]::TEXT[];
BEGIN
  FOREACH palabra IN ARRAY regexp_split_to_array(btrim(coalesce(nombre, '')), '\s+') LOOP
    CONTINUE WHEN palabra = '';
    tomadas := tomadas || palabra;
    EXIT WHEN lower(palabra) NOT IN
      ('de', 'del', 'la', 'las', 'los', 'y', 'san', 'santa', 'da', 'di', 'van', 'von');
  END LOOP;
  IF array_length(tomadas, 1) IS NULL THEN
    RETURN 'Alguien';
  END IF;
  RETURN array_to_string(tomadas, ' ');
END $$;

CREATE OR REPLACE FUNCTION pg_temp.nombre_rol(dep TEXT) RETURNS TEXT
LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE dep
    WHEN 'DMIP_OPERATIVOS' THEN 'DMIP · Unidad de Operativos'
    WHEN 'DMIP_INSPECCIONES' THEN 'DMIP · Unidad de Inspecciones'
    WHEN 'DMIT_INSTRUCTOR' THEN 'DMIT · Instrucción'
  END
$$;

CREATE OR REPLACE FUNCTION pg_temp.sujeto(dep TEXT) RETURNS TEXT
LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE dep
    WHEN 'DMIP_OPERATIVOS' THEN 'Operativos'
    WHEN 'DMIP_INSPECCIONES' THEN 'Inspecciones'
    WHEN 'DMIT_INSTRUCTOR' THEN 'Instrucción'
  END
$$;

-- 2. Los avisos propios -----------------------------------------------------------------------
DELETE FROM public.t_notificacion n
 USING public.t_usuario u
 WHERE u.usua_id = n.usua_id
   AND (n.noti_texto LIKE 'Usted %' OR n.noti_texto LIKE u.usua_nombre || ' %');

-- 3. Tipo, fecha, departamento y textos de los avisos de jornada sin clave ----------------------
DROP TABLE IF EXISTS pg_temp.tmp_aviso;
CREATE TEMP TABLE tmp_aviso AS
SELECT n.noti_id AS id,
       n.noti_creada_en AS creada,
       n.noti_texto AS texto,
       CASE
         WHEN n.noti_texto ~ 'retiró el envío' THEN 'RETIRO'
         WHEN n.noti_texto ~ '(reenvió|envió) la jornada' THEN 'ENVIO'
         WHEN n.noti_texto ~ '^Se editó ' THEN 'CAMBIO'
         WHEN n.noti_texto ~ 'aprobado por todos|Aprobación parcial' THEN NULL
         WHEN n.noti_texto ~ ' aprobó (la jornada|su parte)' THEN 'APROBADO'
         WHEN n.noti_texto ~ ' devolvió la jornada' THEN 'DEVUELTO'
         WHEN n.noti_texto ~ ' reabrió la jornada' THEN 'REABIERTO'
       END AS tipo,
       substring(n.noti_texto FROM '^(.*?) (aprobó|devolvió|reabrió) ') AS actor,
       coalesce(
         substring(n.noti_enlace FROM 'fecha=(\d{4}-\d{2}-\d{2})')::date,
         to_date(substring(n.noti_texto FROM 'jornada (\d{2}/\d{2}/\d{4})'), 'DD/MM/YYYY')
       ) AS fecha,
       coalesce(
         substring(n.noti_enlace FROM 'departamento=([A-Z_]+)'),
         CASE
           WHEN n.noti_texto LIKE 'La Unidad de Operativos%' THEN 'DMIP_OPERATIVOS'
           WHEN n.noti_texto LIKE 'La Unidad de Inspecciones%' THEN 'DMIP_INSPECCIONES'
           WHEN n.noti_texto LIKE 'La Unidad de Instrucción%' THEN 'DMIT_INSTRUCTOR'
         END
       ) AS dep,
       substring(n.noti_texto FROM 'con (\d+) observaci')::int AS observaciones
  FROM public.t_notificacion n
 WHERE n.noti_clave IS NULL;

DELETE FROM tmp_aviso WHERE tipo IS NULL;

-- Sin departamento en el enlace ni en el texto (avisos del 13/11): el evento de ese autor y accion.
UPDATE tmp_aviso t
   SET dep = (
     SELECT a.japr_departamento::text
       FROM public.t_jornada_aprobacion_evento e
       JOIN public.t_jornada_aprobacion a ON a.japr_id = e.japr_id
       JOIN public.t_cuadro_diario c ON c.cuad_id = a.cuad_id
      WHERE c.cuad_fecha = t.fecha
        AND e.jaev_usuario_nombre = t.actor
        AND e.jaev_accion::text = CASE t.tipo
              WHEN 'APROBADO' THEN 'APROBAR' WHEN 'DEVUELTO' THEN 'DEVOLVER' ELSE 'REABRIR' END
      ORDER BY abs(extract(epoch FROM (e.jaev_momento - t.creada)))
      LIMIT 1)
 WHERE t.dep IS NULL AND t.actor IS NOT NULL AND t.fecha IS NOT NULL;

DELETE FROM tmp_aviso WHERE fecha IS NULL OR pg_temp.nombre_rol(dep) IS NULL;

ALTER TABLE tmp_aviso ADD COLUMN aprobacion INTEGER, ADD COLUMN envios INTEGER,
  ADD COLUMN motivo TEXT;

UPDATE tmp_aviso t
   SET aprobacion = a.japr_id
  FROM public.t_jornada_aprobacion a
  JOIN public.t_cuadro_diario c ON c.cuad_id = a.cuad_id
 WHERE c.cuad_fecha = t.fecha AND a.japr_departamento::text = t.dep;

-- El número de envío: envíos y reenvíos de esa aprobación hasta el aviso.
UPDATE tmp_aviso t
   SET envios = (
     SELECT count(*) FROM public.t_jornada_aprobacion_evento e
      WHERE e.japr_id = t.aprobacion
        AND e.jaev_accion IN ('ENVIAR', 'REENVIAR')
        AND e.jaev_momento <= t.creada)
 WHERE t.tipo = 'ENVIO' AND t.aprobacion IS NOT NULL;

-- El motivo de la devolución o la reapertura: el comentario del evento que la originó.
UPDATE tmp_aviso t
   SET motivo = (
     SELECT nullif(btrim(e.jaev_comentario), '') FROM public.t_jornada_aprobacion_evento e
      WHERE e.japr_id = t.aprobacion
        AND e.jaev_accion::text = CASE t.tipo WHEN 'DEVUELTO' THEN 'DEVOLVER' ELSE 'REABRIR' END
        AND e.jaev_momento <= t.creada
      ORDER BY e.jaev_momento DESC
      LIMIT 1)
 WHERE t.tipo IN ('DEVUELTO', 'REABIERTO') AND t.aprobacion IS NOT NULL;

UPDATE public.t_notificacion n
   SET noti_tipo = t.tipo::public.e_tipo_notificacion,
       noti_texto = CASE t.tipo
         WHEN 'ENVIO' THEN pg_temp.sujeto(t.dep) || CASE
           WHEN coalesce(t.envios, 1) > 1 THEN ' reenvió la jornada · envío ' || t.envios
           ELSE ' envió la jornada' END
         WHEN 'RETIRO' THEN pg_temp.sujeto(t.dep) || ' retiró el envío'
         WHEN 'APROBADO' THEN pg_temp.primer_apellido(t.actor) || ' aprobó la jornada'
         WHEN 'DEVUELTO' THEN pg_temp.primer_apellido(t.actor) || ' devolvió la jornada'
         WHEN 'REABIERTO' THEN pg_temp.primer_apellido(t.actor) || ' reabrió la jornada'
         ELSE n.noti_texto
       END,
       noti_detalle = pg_temp.nombre_rol(t.dep) || ' · jornada ' || to_char(t.fecha, 'DD/MM') ||
         CASE
           WHEN t.motivo IS NOT NULL THEN ' · «' || left(t.motivo, 200) || '»'
           WHEN coalesce(t.observaciones, 0) = 1 THEN ' · 1 observación'
           WHEN coalesce(t.observaciones, 0) > 1 THEN ' · ' || t.observaciones || ' observaciones'
           ELSE ''
         END,
       noti_enlace = '/cuadro/jornada?fecha=' || to_char(t.fecha, 'YYYY-MM-DD') ||
         '&departamento=' || t.dep || '&historial=1',
       noti_clave = 'jornada:' || to_char(t.fecha, 'YYYY-MM-DD') || ':' || t.dep
  FROM tmp_aviso t
 WHERE n.noti_id = t.id;

-- 4. Obsolescencia: por usuario y clave, solo el más reciente queda a la vista --------------------
WITH cadena AS (
  SELECT noti_id,
         lead(noti_id) OVER w AS sucesor,
         lead(noti_creada_en) OVER w AS sucesor_creada
    FROM public.t_notificacion
   WHERE noti_clave IS NOT NULL
  WINDOW w AS (PARTITION BY usua_id, noti_clave ORDER BY noti_creada_en, noti_id)
)
UPDATE public.t_notificacion n
   SET noti_motivo_cierre = 'OBSOLETA',
       noti_leida_en = coalesce(n.noti_leida_en, c.sucesor_creada),
       noti_reemplazada_por = c.sucesor
  FROM cadena c
 WHERE n.noti_id = c.noti_id
   AND c.sucesor IS NOT NULL
   AND (n.noti_motivo_cierre IS DISTINCT FROM 'OBSOLETA'
        OR n.noti_reemplazada_por IS DISTINCT FROM c.sucesor
        OR n.noti_leida_en IS NULL);

-- 5. Resolución con los eventos del Historial ---------------------------------------------------
DROP TABLE IF EXISTS pg_temp.tmp_vigente;
CREATE TEMP TABLE tmp_vigente AS
SELECT n.noti_id AS id, n.noti_tipo::text AS tipo, n.noti_creada_en AS creada, a.japr_id AS aprobacion
  FROM public.t_notificacion n
  JOIN public.t_cuadro_diario c
    ON c.cuad_fecha = substring(n.noti_clave FROM '^jornada:(\d{4}-\d{2}-\d{2}):')::date
  JOIN public.t_jornada_aprobacion a
    ON a.cuad_id = c.cuad_id
   AND a.japr_departamento::text = substring(n.noti_clave FROM '^jornada:\d{4}-\d{2}-\d{2}:([A-Z_]+)$')
 WHERE n.noti_clave LIKE 'jornada:%'
   AND (n.noti_motivo_cierre IS NULL OR n.noti_motivo_cierre = 'LEIDA');

-- El retiro nunca pide acción.
UPDATE public.t_notificacion n
   SET noti_motivo_cierre = 'RESUELTA', noti_leida_en = coalesce(n.noti_leida_en, n.noti_creada_en)
  FROM tmp_vigente v
 WHERE n.noti_id = v.id AND v.tipo = 'RETIRO';

-- Un envío seguido de retiro, aprobación o devolución; una devuelta o reabierta seguida de un envío.
UPDATE public.t_notificacion n
   SET noti_motivo_cierre = 'RESUELTA', noti_leida_en = coalesce(n.noti_leida_en, r.momento)
  FROM (
    SELECT v.id, min(e.jaev_momento) AS momento
      FROM tmp_vigente v
      JOIN public.t_jornada_aprobacion_evento e
        ON e.japr_id = v.aprobacion AND e.jaev_momento > v.creada
     WHERE (v.tipo = 'ENVIO' AND e.jaev_accion IN ('RETIRAR', 'APROBAR', 'DEVOLVER'))
        OR (v.tipo IN ('DEVUELTO', 'REABIERTO') AND e.jaev_accion IN ('ENVIAR', 'REENVIAR'))
     GROUP BY v.id
  ) r
 WHERE n.noti_id = r.id;

DROP TABLE IF EXISTS pg_temp.tmp_vigente;
DROP TABLE IF EXISTS pg_temp.tmp_aviso;
