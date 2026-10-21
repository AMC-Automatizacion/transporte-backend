-- ═══════════════════════════════════════════════════════════════════════════════
-- REVISIÓN PREVIA DE LA MATRIZ DE TRASLADOS DEL DMQ · 2026-10-21 · SOLO LECTURA
--
-- Antes de aplicar la migración 20261021090000_matriz_traslados_dmq en un ambiente con
-- asignaciones. Lista los traslados ya asignados, desde hoy (America/Guayaquil), entre dos
-- tramos SEGUIDOS de bloques distintos del mismo conductor, cuyo par de zonales es uno de los
-- 8 que SUBEN con la matriz nueva (en los dos sentidos) y cuyo hueco ya no alcanzaría. Con un
-- hueco igual al traslado sí llega, igual que la regla NO_LLEGA.
--
-- Es una aproximación de `POST /administracion/traslados/verificar-impacto`: compara tramo a
-- tramo, sin fundir las unidades compartidas. 0 filas = la migración no deja a nadie sin llegar.
-- Con filas, aplicar igual (la migración no retira nada) y reasignarlas en «Planificar el día».
--
-- Uso (no escribe nada):
--   docker exec -i transportedb psql -U postgres -d transportedb < revision-matriz-traslados-dmq.sql
-- ═══════════════════════════════════════════════════════════════════════════════

WITH suben (origen, destino, minutos) AS (
  VALUES ('CALDERON', 'QUITUMBE', 65), ('QUITUMBE', 'CALDERON', 65),
         ('VALLE_DE_LOS_CHILLOS', 'TUMBACO', 40), ('TUMBACO', 'VALLE_DE_LOS_CHILLOS', 40),
         ('CHOCO_ANDINO', 'ELOY_ALFARO', 110), ('ELOY_ALFARO', 'CHOCO_ANDINO', 110),
         ('CHOCO_ANDINO', 'QUITUMBE', 120), ('QUITUMBE', 'CHOCO_ANDINO', 120),
         ('CHOCO_ANDINO', 'LA_MARISCAL', 105), ('LA_MARISCAL', 'CHOCO_ANDINO', 105),
         ('CHOCO_ANDINO', 'MANUELA_SAENZ', 110), ('MANUELA_SAENZ', 'CHOCO_ANDINO', 110),
         ('CHOCO_ANDINO', 'VALLE_DE_LOS_CHILLOS', 125), ('VALLE_DE_LOS_CHILLOS', 'CHOCO_ANDINO', 125),
         ('CHOCO_ANDINO', 'TUMBACO', 110), ('TUMBACO', 'CHOCO_ANDINO', 110)
),
tramos AS (
  SELECT t.cond_id, t.trtr_fecha AS fecha, t.oper_id,
         coalesce(t.oper_id::text, 'tramo-' || t.trtr_id) AS bloque,
         split_part(t.trtr_hora_inicio, ':', 1)::int * 60 + split_part(t.trtr_hora_inicio, ':', 2)::int AS inicio,
         split_part(t.trtr_hora_fin, ':', 1)::int * 60 + split_part(t.trtr_hora_fin, ':', 2)::int AS fin,
         t.trtr_zonal_origen_id AS desde,
         coalesce(t.trtr_zonal_destino_id, t.trtr_zonal_origen_id) AS hasta
    FROM t_tramo_transporte t
    LEFT JOIN t_operativo o ON o.oper_id = t.oper_id
   WHERE t.cond_id IS NOT NULL
     AND t.trtr_fecha >= (now() AT TIME ZONE 'America/Guayaquil')::date
     AND (o.oper_id IS NULL OR o.oper_activo)
),
seguidos AS (
  SELECT cond_id, fecha, oper_id AS oper_b, bloque AS bloque_b, inicio, desde AS zonal_b,
         lag(oper_id) OVER w AS oper_a, lag(bloque) OVER w AS bloque_a,
         lag(fin) OVER w AS fin_a, lag(hasta) OVER w AS zonal_a
    FROM tramos
  WINDOW w AS (PARTITION BY cond_id, fecha ORDER BY inicio, fin)
)
SELECT s.fecha, c.cond_nombre_completo AS conductor,
       oa.oper_identificador AS desde_operativo, ob.oper_identificador AS hacia_operativo,
       s.inicio - s.fin_a AS hueco_min, x.minutos AS traslado_nuevo_min
  FROM seguidos s
  JOIN t_zonal za ON za.zona_id = s.zonal_a
  JOIN t_zonal zb ON zb.zona_id = s.zonal_b
  JOIN suben x ON x.origen = za.zona_codigo AND x.destino = zb.zona_codigo
  JOIN t_conductor c ON c.cond_id = s.cond_id
  LEFT JOIN t_operativo oa ON oa.oper_id = s.oper_a
  LEFT JOIN t_operativo ob ON ob.oper_id = s.oper_b
 WHERE s.bloque_a <> s.bloque_b
   AND s.inicio - s.fin_a >= 0
   AND s.inicio - s.fin_a < x.minutos
 ORDER BY s.fecha, conductor;
