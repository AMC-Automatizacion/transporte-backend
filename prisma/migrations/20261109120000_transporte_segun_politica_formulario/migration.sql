-- ═══════════════════════════════════════════════════════════════════════════════
-- Microservicio: transporte · Módulo: Cuadro de Colores · Feature: Transporte requerido
-- Migración: 20261109120000_transporte_segun_politica_formulario (2026-11-09).
--
-- EL FORMULARIO MANDA SOBRE EL TIPO DE TRANSPORTE (RN-41 y RN-42). Un formulario que no habilita
-- vehículo (`NO_APLICA`: 1 FIJOS, 3 LIMPIA, 9 CBQ) solo admite Propios medios u Otra institución.
-- Hasta hoy el registro ofrecía los seis tipos en todos, y un «Dejar y retirar» en LIMPIA quedaba
-- sin alerta en el cuadro («Propios medios») pero pendiente para la DAF. Desde esta versión el
-- servidor rechaza esa combinación (`tipoAdmitidoPorPolitica`); esto corrige lo ya guardado:
--
-- 1. FORMULARIOS. Los `NO_APLICA` cuyo transporte por defecto pide vehículo (hoy el 9 · CBQ, con
--    «Completo») pasan a Propios medios.
-- 2. OPERATIVOS ACTIVOS de esos formularios con un tipo que pide vehículo pasan a Propios medios:
--    se borran sus tramos (sin conductor, ver abajo), se limpian el macrooperativo, la solicitud de
--    compartir unidad y la marca de liberado. Quien había pedido compartir unidad CON uno de ellos
--    pierde esa solicitud: ya no hay unidad que compartir.
--
-- NO SE LIBERA NADA SIN VISTO BUENO. Si alguno ya tiene conductor (en el operativo o en un tramo),
-- la migración se detiene y lo lista: la DAF debe quitar esa asignación antes. El reporte de solo
-- lectura `npm run reporte:transporte-sin-vehiculo` muestra lo mismo antes de instalar.
--
-- Cada cambio deja su fila en t_auditoria (usuario 0, correlación migracion-20261109120000).
-- IDEMPOTENTE: la segunda corrida no encuentra nada que cambiar y no deja traza.
-- ═══════════════════════════════════════════════════════════════════════════════

BEGIN;

-- 0 · Con conductor asignado no se toca nada.
DO $$
DECLARE
  asignados TEXT;
BEGIN
  SELECT string_agg(DISTINCT format('%s (formulario %s)', o.oper_identificador, f.form_numero), '; ')
    INTO asignados
    FROM public.t_operativo o
    JOIN public.t_formulario f ON f.form_id = o.form_id
   WHERE o.oper_activo
     AND f.form_politica_vehiculo = 'NO_APLICA'
     AND o.oper_tipo_transporte NOT IN ('PROPIOS_MEDIOS', 'OTRA_INSTITUCION')
     AND (o.cond_id IS NOT NULL
          OR EXISTS (SELECT 1 FROM public.t_tramo_transporte t
                      WHERE t.oper_id = o.oper_id AND t.cond_id IS NOT NULL));

  IF asignados IS NOT NULL THEN
    RAISE EXCEPTION 'Hay operativos de formularios sin vehículo que ya tienen conductor asignado: %. Pida a la DAF que quite esas asignaciones en «Planificar el día» antes de aplicar esta migración.', asignados;
  END IF;
END $$;

-- 1 · Transporte por defecto de los formularios sin vehículo.
WITH pendientes AS (
  SELECT form_id, form_tipo_transporte_defecto::text AS anterior
    FROM public.t_formulario
   WHERE form_politica_vehiculo = 'NO_APLICA'
     AND form_tipo_transporte_defecto NOT IN ('PROPIOS_MEDIOS', 'OTRA_INSTITUCION')
),
cambiados AS (
  UPDATE public.t_formulario f
     SET form_tipo_transporte_defecto = 'PROPIOS_MEDIOS'
    FROM pendientes p
   WHERE f.form_id = p.form_id
  RETURNING f.form_id
)
INSERT INTO public.t_auditoria (
  audi_entidad, audi_entidad_id, audi_accion, audi_campo, audi_valor_anterior, audi_valor_nuevo,
  audi_usuario, audi_rol, audi_correlacion
)
SELECT 't_formulario', p.form_id, 'ACTUALIZAR', 'form_tipo_transporte_defecto', p.anterior,
       'PROPIOS_MEDIOS', 0, 'ADMINISTRADOR', 'migracion-20261109120000'
  FROM pendientes p
  JOIN cambiados c ON c.form_id = p.form_id;

-- 2 · Operativos activos de esos formularios con un tipo que pide vehículo.
CREATE TEMP TABLE tmp_sin_vehiculo ON COMMIT DROP AS
SELECT o.oper_id, o.oper_tipo_transporte::text AS anterior
  FROM public.t_operativo o
  JOIN public.t_formulario f ON f.form_id = o.form_id
 WHERE o.oper_activo
   AND f.form_politica_vehiculo = 'NO_APLICA'
   AND o.oper_tipo_transporte NOT IN ('PROPIOS_MEDIOS', 'OTRA_INSTITUCION');

-- 2a · Quien pidió compartir unidad con uno de ellos pierde la solicitud.
INSERT INTO public.t_auditoria (
  oper_id, audi_entidad, audi_entidad_id, audi_accion, audi_campo, audi_valor_anterior,
  audi_valor_nuevo, audi_usuario, audi_rol, audi_correlacion
)
SELECT o.oper_id, 't_operativo', o.oper_id, 'ACTUALIZAR', 'oper_compartir_con_id',
       o.oper_compartir_con_id::text, NULL, 0, 'ADMINISTRADOR', 'migracion-20261109120000'
  FROM public.t_operativo o
 WHERE o.oper_compartir_con_id IN (SELECT oper_id FROM tmp_sin_vehiculo)
   AND o.oper_id NOT IN (SELECT oper_id FROM tmp_sin_vehiculo);

UPDATE public.t_operativo
   SET oper_compartir_con_id = NULL,
       oper_compartir_solicitado_por = NULL,
       oper_compartir_solicitado_en = NULL
 WHERE oper_compartir_con_id IN (SELECT oper_id FROM tmp_sin_vehiculo)
   AND oper_id NOT IN (SELECT oper_id FROM tmp_sin_vehiculo);

-- 2b · Sus tramos (ninguno tiene conductor: lo comprobó el paso 0).
DELETE FROM public.t_tramo_transporte
 WHERE oper_id IN (SELECT oper_id FROM tmp_sin_vehiculo);

-- 2c · El tipo pasa a Propios medios, sin lo que solo vale con transporte de la DAF.
UPDATE public.t_operativo o
   SET oper_tipo_transporte = 'PROPIOS_MEDIOS',
       oper_es_macrooperativo = FALSE,
       oper_justificacion_exclusivo = NULL,
       oper_compartir_con_id = NULL,
       oper_compartir_solicitado_por = NULL,
       oper_compartir_solicitado_en = NULL,
       oper_transporte_liberado_en = NULL
  FROM tmp_sin_vehiculo s
 WHERE o.oper_id = s.oper_id;

INSERT INTO public.t_auditoria (
  oper_id, audi_entidad, audi_entidad_id, audi_accion, audi_campo, audi_valor_anterior,
  audi_valor_nuevo, audi_usuario, audi_rol, audi_correlacion
)
SELECT s.oper_id, 't_operativo', s.oper_id, 'ACTUALIZAR', 'oper_tipo_transporte', s.anterior,
       'PROPIOS_MEDIOS', 0, 'ADMINISTRADOR', 'migracion-20261109120000'
  FROM tmp_sin_vehiculo s;

COMMIT;
