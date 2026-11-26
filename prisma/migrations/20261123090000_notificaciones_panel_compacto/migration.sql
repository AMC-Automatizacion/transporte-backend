-- Microservicio: transporte · Modulo: Cuadro de Colores · Feature: Campana de notificaciones
-- Migracion: 20261123090000_notificaciones_panel_compacto (2026-11-23)
-- Responsabilidad: Preparar el panel compacto de la campana y la retencion de 30 dias
--   (docs/PLAN-notificaciones-panel-compacto.md, B1 a B5):
--
--   1. noti_requiere_accion: el aviso pide algo a SU destinatario (el envio al Aprobador, la
--      devuelta o reabierta a quien llena, el cambio posterior al Aprobador). La Direccion recibe la
--      devuelta, pero no tiene que hacer nada: por eso depende del destinatario y no solo del tipo.
--   2. noti_fecha_jornada y noti_departamento: la jornada y el departamento del aviso, para la fila
--      compacta («20/11 · Operativos») y los filtros de «Ver todas».
--   3. Relleno de los tres con lo ya guardado: fecha y departamento desde la clave (y el enlace en
--      los compartidos); requiere_accion para ENVIO y CAMBIO, y para DEVUELTO / REABIERTO cuando el
--      destinatario tiene el rol que llena ese departamento.
--   4. NOTIFICACIONES_RETENCION_DIAS (siembra 30): cuantos dias se conserva un aviso cerrado.
--   5. Otra vez, la obsolescencia y la resolucion de 20261119140000 (pasos 4 y 5), para lo creado
--      despues de ese despliegue.
--
-- Idempotente: correrla dos veces deja lo mismo. Reversion en prisma/reversiones/.

-- 1 y 2. Las columnas y su indice -------------------------------------------------------------
ALTER TABLE public.t_notificacion
  ADD COLUMN IF NOT EXISTS noti_requiere_accion BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE public.t_notificacion ADD COLUMN IF NOT EXISTS noti_fecha_jornada DATE;
ALTER TABLE public.t_notificacion
  ADD COLUMN IF NOT EXISTS noti_departamento public.e_rol_departamental;

CREATE INDEX IF NOT EXISTS idx_notificacion_jornada
  ON public.t_notificacion (usua_id, noti_fecha_jornada);

-- 3. Relleno ------------------------------------------------------------------------------------
UPDATE public.t_notificacion
   SET noti_fecha_jornada = substring(noti_clave FROM '^(?:jornada|compartido):(\d{4}-\d{2}-\d{2}):')::date
 WHERE noti_fecha_jornada IS NULL
   AND noti_clave ~ '^(jornada|compartido):\d{4}-\d{2}-\d{2}:';

UPDATE public.t_notificacion
   SET noti_departamento = coalesce(
         substring(noti_clave FROM '^jornada:\d{4}-\d{2}-\d{2}:([A-Z_]+)$'),
         substring(noti_enlace FROM 'departamento=([A-Z_]+)')
       )::public.e_rol_departamental
 WHERE noti_departamento IS NULL
   AND coalesce(
         substring(noti_clave FROM '^jornada:\d{4}-\d{2}-\d{2}:([A-Z_]+)$'),
         substring(noti_enlace FROM 'departamento=([A-Z_]+)')
       ) IN ('DMIP_OPERATIVOS', 'DMIP_INSPECCIONES', 'DMIT_INSTRUCTOR');

UPDATE public.t_notificacion
   SET noti_requiere_accion = true
 WHERE NOT noti_requiere_accion
   AND noti_tipo IN ('ENVIO', 'CAMBIO');

UPDATE public.t_notificacion n
   SET noti_requiere_accion = true
 WHERE NOT n.noti_requiere_accion
   AND n.noti_tipo IN ('DEVUELTO', 'REABIERTO')
   AND n.noti_departamento IS NOT NULL
   AND EXISTS (
     SELECT 1 FROM public.t_usuario_rol r
      WHERE r.usua_id = n.usua_id AND r.usro_rol = n.noti_departamento);

-- 4. El parametro de retencion --------------------------------------------------------------------
INSERT INTO public.t_parametro_politica (
  para_clave, para_valor, para_tipo, para_descripcion, para_unidad, para_minimo, para_maximo,
  para_valor_siembra
)
VALUES (
  'NOTIFICACIONES_RETENCION_DIAS', '30', 'ENTERO',
  'Campana. Días que se conserva una notificación leída o resuelta antes de borrarla. Las que piden una acción pendiente no se borran.',
  'días', '7', '365', '30'
)
ON CONFLICT (para_clave) DO NOTHING;

-- 5. Obsolescencia: por usuario y clave, solo el mas reciente queda a la vista --------------------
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

-- 5. Resolucion con los eventos del Historial ---------------------------------------------------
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

-- El retiro nunca pide accion.
UPDATE public.t_notificacion n
   SET noti_motivo_cierre = 'RESUELTA', noti_leida_en = coalesce(n.noti_leida_en, n.noti_creada_en)
  FROM tmp_vigente v
 WHERE n.noti_id = v.id AND v.tipo = 'RETIRO';

-- Un envio seguido de retiro, aprobacion o devolucion; una devuelta o reabierta seguida de un envio.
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
