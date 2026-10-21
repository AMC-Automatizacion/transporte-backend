-- ═══════════════════════════════════════════════════════════════════════════════
-- MATRIZ VALIDADA DE TRASLADOS DEL DMQ · 2026-10-21 (plan «matriz-traslados-dmq»)
--
-- La DAF entregó los tiempos reales (en minutos) entre las 10 zonales administrativas. Se guardan
-- como valor PROPIO de t_traslado_zonal los 90 pares fuera de la diagonal, también los que hoy
-- coinciden con la regla general: son tiempos validados y no deben moverse si mañana cambia un
-- parámetro TRASLADO_*_MIN. La matriz es SIMÉTRICA (A→B = B→A).
--
-- LA DIAGONAL NO SE GUARDA: la misma zonal la fija TRASLADO_MISMA_ZONA_MIN (15), que ya coincide
-- con la tabla, y TrasladosService rechaza un par de una zonal a sí misma. El DMQ no entra.
--
-- POR CÓDIGO DE ZONAL, NO POR ID: los id cambian entre ambientes. Si una zonal no existe en un
-- ambiente, sus pares se omiten sin fallar.
--
-- RESPETA LO EDITADO A MANO (D4):
--   · el par que no existe se inserta;
--   · el par de Chocó Andino que sigue en el 90 de la siembra (20261006090000) se actualiza;
--   · cualquier otro par que ya exista (lo editó la DAF en «Traslados entre zonales») NO se toca.
--
-- TRAZA (D5): una fila resumen en t_auditoria con lo insertado y lo actualizado, solo si cambió
-- algo. No hay usuario: es una migración, así que va con usuario 0 y el rol dueño de la matriz.
--
-- ADITIVA E IDEMPOTENTE: repetirla no inserta ni actualiza nada y, por tanto, tampoco deja traza.
-- Antes de aplicarla en un ambiente con asignaciones, correr la revisión de solo lectura de
-- docs/COMANDOS-PREPRODUCCION.md («Traslados: revisión previa de la matriz del DMQ»).
-- ═══════════════════════════════════════════════════════════════════════════════

WITH datos (origen, destino, minutos) AS (
  VALUES
    ('EUGENIO_ESPEJO', 'LA_DELICIA', 30),
    ('EUGENIO_ESPEJO', 'CALDERON', 30),
    ('EUGENIO_ESPEJO', 'ELOY_ALFARO', 35),
    ('EUGENIO_ESPEJO', 'QUITUMBE', 45),
    ('EUGENIO_ESPEJO', 'LA_MARISCAL', 15),
    ('EUGENIO_ESPEJO', 'MANUELA_SAENZ', 25),
    ('EUGENIO_ESPEJO', 'VALLE_DE_LOS_CHILLOS', 45),
    ('EUGENIO_ESPEJO', 'TUMBACO', 30),
    ('EUGENIO_ESPEJO', 'CHOCO_ANDINO', 90),
    ('LA_DELICIA', 'EUGENIO_ESPEJO', 30),
    ('LA_DELICIA', 'CALDERON', 25),
    ('LA_DELICIA', 'ELOY_ALFARO', 45),
    ('LA_DELICIA', 'QUITUMBE', 60),
    ('LA_DELICIA', 'LA_MARISCAL', 35),
    ('LA_DELICIA', 'MANUELA_SAENZ', 40),
    ('LA_DELICIA', 'VALLE_DE_LOS_CHILLOS', 60),
    ('LA_DELICIA', 'TUMBACO', 45),
    ('LA_DELICIA', 'CHOCO_ANDINO', 75),
    ('CALDERON', 'EUGENIO_ESPEJO', 30),
    ('CALDERON', 'LA_DELICIA', 25),
    ('CALDERON', 'ELOY_ALFARO', 50),
    ('CALDERON', 'QUITUMBE', 65),
    ('CALDERON', 'LA_MARISCAL', 40),
    ('CALDERON', 'MANUELA_SAENZ', 45),
    ('CALDERON', 'VALLE_DE_LOS_CHILLOS', 55),
    ('CALDERON', 'TUMBACO', 35),
    ('CALDERON', 'CHOCO_ANDINO', 90),
    ('ELOY_ALFARO', 'EUGENIO_ESPEJO', 35),
    ('ELOY_ALFARO', 'LA_DELICIA', 45),
    ('ELOY_ALFARO', 'CALDERON', 50),
    ('ELOY_ALFARO', 'QUITUMBE', 25),
    ('ELOY_ALFARO', 'LA_MARISCAL', 25),
    ('ELOY_ALFARO', 'MANUELA_SAENZ', 20),
    ('ELOY_ALFARO', 'VALLE_DE_LOS_CHILLOS', 40),
    ('ELOY_ALFARO', 'TUMBACO', 50),
    ('ELOY_ALFARO', 'CHOCO_ANDINO', 110),
    ('QUITUMBE', 'EUGENIO_ESPEJO', 45),
    ('QUITUMBE', 'LA_DELICIA', 60),
    ('QUITUMBE', 'CALDERON', 65),
    ('QUITUMBE', 'ELOY_ALFARO', 25),
    ('QUITUMBE', 'LA_MARISCAL', 40),
    ('QUITUMBE', 'MANUELA_SAENZ', 35),
    ('QUITUMBE', 'VALLE_DE_LOS_CHILLOS', 45),
    ('QUITUMBE', 'TUMBACO', 60),
    ('QUITUMBE', 'CHOCO_ANDINO', 120),
    ('LA_MARISCAL', 'EUGENIO_ESPEJO', 15),
    ('LA_MARISCAL', 'LA_DELICIA', 35),
    ('LA_MARISCAL', 'CALDERON', 40),
    ('LA_MARISCAL', 'ELOY_ALFARO', 25),
    ('LA_MARISCAL', 'QUITUMBE', 40),
    ('LA_MARISCAL', 'MANUELA_SAENZ', 15),
    ('LA_MARISCAL', 'VALLE_DE_LOS_CHILLOS', 40),
    ('LA_MARISCAL', 'TUMBACO', 35),
    ('LA_MARISCAL', 'CHOCO_ANDINO', 105),
    ('MANUELA_SAENZ', 'EUGENIO_ESPEJO', 25),
    ('MANUELA_SAENZ', 'LA_DELICIA', 40),
    ('MANUELA_SAENZ', 'CALDERON', 45),
    ('MANUELA_SAENZ', 'ELOY_ALFARO', 20),
    ('MANUELA_SAENZ', 'QUITUMBE', 35),
    ('MANUELA_SAENZ', 'LA_MARISCAL', 15),
    ('MANUELA_SAENZ', 'VALLE_DE_LOS_CHILLOS', 35),
    ('MANUELA_SAENZ', 'TUMBACO', 40),
    ('MANUELA_SAENZ', 'CHOCO_ANDINO', 110),
    ('VALLE_DE_LOS_CHILLOS', 'EUGENIO_ESPEJO', 45),
    ('VALLE_DE_LOS_CHILLOS', 'LA_DELICIA', 60),
    ('VALLE_DE_LOS_CHILLOS', 'CALDERON', 55),
    ('VALLE_DE_LOS_CHILLOS', 'ELOY_ALFARO', 40),
    ('VALLE_DE_LOS_CHILLOS', 'QUITUMBE', 45),
    ('VALLE_DE_LOS_CHILLOS', 'LA_MARISCAL', 40),
    ('VALLE_DE_LOS_CHILLOS', 'MANUELA_SAENZ', 35),
    ('VALLE_DE_LOS_CHILLOS', 'TUMBACO', 40),
    ('VALLE_DE_LOS_CHILLOS', 'CHOCO_ANDINO', 125),
    ('TUMBACO', 'EUGENIO_ESPEJO', 30),
    ('TUMBACO', 'LA_DELICIA', 45),
    ('TUMBACO', 'CALDERON', 35),
    ('TUMBACO', 'ELOY_ALFARO', 50),
    ('TUMBACO', 'QUITUMBE', 60),
    ('TUMBACO', 'LA_MARISCAL', 35),
    ('TUMBACO', 'MANUELA_SAENZ', 40),
    ('TUMBACO', 'VALLE_DE_LOS_CHILLOS', 40),
    ('TUMBACO', 'CHOCO_ANDINO', 110),
    ('CHOCO_ANDINO', 'EUGENIO_ESPEJO', 90),
    ('CHOCO_ANDINO', 'LA_DELICIA', 75),
    ('CHOCO_ANDINO', 'CALDERON', 90),
    ('CHOCO_ANDINO', 'ELOY_ALFARO', 110),
    ('CHOCO_ANDINO', 'QUITUMBE', 120),
    ('CHOCO_ANDINO', 'LA_MARISCAL', 105),
    ('CHOCO_ANDINO', 'MANUELA_SAENZ', 110),
    ('CHOCO_ANDINO', 'VALLE_DE_LOS_CHILLOS', 125),
    ('CHOCO_ANDINO', 'TUMBACO', 110)

),
pares AS (
  SELECT zo.zona_id AS origen_id,
         zd.zona_id AS destino_id,
         d.minutos,
         (d.origen = 'CHOCO_ANDINO' OR d.destino = 'CHOCO_ANDINO') AS de_choco
    FROM datos d
    JOIN public.t_zonal zo ON zo.zona_codigo = d.origen
    JOIN public.t_zonal zd ON zd.zona_codigo = d.destino
),
actualizados AS (
  UPDATE public.t_traslado_zonal t
     SET trzo_minutos = p.minutos
    FROM pares p
   WHERE t.trzo_zonal_origen_id = p.origen_id
     AND t.trzo_zonal_destino_id = p.destino_id
     AND p.de_choco
     AND t.trzo_minutos = 90
     AND p.minutos <> 90
  RETURNING t.trzo_id
),
insertados AS (
  INSERT INTO public.t_traslado_zonal (trzo_zonal_origen_id, trzo_zonal_destino_id, trzo_minutos)
  SELECT origen_id, destino_id, minutos FROM pares
  ON CONFLICT (trzo_zonal_origen_id, trzo_zonal_destino_id) DO NOTHING
  RETURNING trzo_id
)
INSERT INTO public.t_auditoria (
  audi_entidad, audi_entidad_id, audi_accion, audi_campo, audi_valor_anterior, audi_valor_nuevo,
  audi_usuario, audi_rol, audi_correlacion
)
SELECT 't_traslado_zonal', 0, 'ACTUALIZAR', 'carga_matriz_dmq', NULL,
       format('insertados=%s; actualizados=%s', (SELECT count(*) FROM insertados), (SELECT count(*) FROM actualizados)),
       0, 'DAF', 'migracion-20261021090000'
 WHERE (SELECT count(*) FROM insertados) + (SELECT count(*) FROM actualizados) > 0;
