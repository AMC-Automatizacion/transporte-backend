-- ═══════════════════════════════════════════════════════════════════════════════
-- LIMPIAPARABRISAS PASA AL 2 Y PMO AL 3; LIMPIAPARABRISAS SUGIERE «VEHÍCULO DE OTRA INSTITUCIÓN»
-- (2026-12-04, plan «orden de formularios y transporte sugerido»).
--
-- ES SOLO DATO. Los formularios se buscan por código (`LIMPIA`, `PMO`), no por id ni por número.
--
-- 1 · NÚMERO Y ORDEN. `form_numero` tiene índice único (`uq_formulario_numero`) y CHECK 1–99, y no
--     se edita desde Administración (campo fijo): se intercambia aquí pasando PMO por un número
--     libre temporal. `form_orden` (por el que ordenan catálogos, Registro, Jornada, Matriz y las
--     exportaciones) se intercambia igual. El color, el código, los prefijos (OCL, OCPMO) y los
--     operativos van con el formulario: no se tocan.
-- 2 · TRANSPORTE SUGERIDO. Limpiaparabrisas (política NO_APLICA) pasa de «Propios medios» a
--     «Vehículo de otra institución», que ya está entre sus permitidos. Se sigue editando en
--     Administración > Formularios («Transporte por defecto al registrar»).
--
-- IDEMPOTENTE: el intercambio solo corre si PMO sigue en el 2 y Limpiaparabrisas en el 3; el
-- sugerido, solo si sigue en PROPIOS_MEDIOS y la opción está permitida. Cada cambio deja su fila en
-- t_auditoria (usuario 0). Reversión: `prisma/reversiones/20261204120000_limpiaparabrisas_2_pmo_3.sql`.
-- ═══════════════════════════════════════════════════════════════════════════════

BEGIN;

DO $$
DECLARE
  pmo     public.t_formulario%ROWTYPE;
  limpia  public.t_formulario%ROWTYPE;
  libre   INTEGER;
BEGIN
  SELECT * INTO pmo FROM public.t_formulario WHERE form_codigo = 'PMO';
  SELECT * INTO limpia FROM public.t_formulario WHERE form_codigo = 'LIMPIA';

  -- 1 · Número y orden, solo con la numeración de origen.
  IF pmo.form_id IS NOT NULL AND limpia.form_id IS NOT NULL
     AND pmo.form_numero = 2 AND limpia.form_numero = 3 THEN
    -- Un número libre (el más alto sin usar) para no chocar con el índice único.
    SELECT MAX(n) INTO libre
      FROM generate_series(1, 99) AS n
     WHERE NOT EXISTS (SELECT 1 FROM public.t_formulario f WHERE f.form_numero = n);

    UPDATE public.t_formulario SET form_numero = libre WHERE form_id = pmo.form_id;
    UPDATE public.t_formulario SET form_numero = 2, form_orden = pmo.form_orden WHERE form_id = limpia.form_id;
    UPDATE public.t_formulario SET form_numero = 3, form_orden = limpia.form_orden WHERE form_id = pmo.form_id;

    INSERT INTO public.t_auditoria (
      audi_entidad, audi_entidad_id, audi_accion, audi_campo, audi_valor_anterior, audi_valor_nuevo,
      audi_usuario, audi_rol, audi_correlacion
    ) VALUES
      ('t_formulario', limpia.form_id, 'ACTUALIZAR', 'form_numero', '3', '2', 0, 'ADMINISTRADOR', 'migracion-20261204120000'),
      ('t_formulario', limpia.form_id, 'ACTUALIZAR', 'form_orden', limpia.form_orden::text, pmo.form_orden::text, 0, 'ADMINISTRADOR', 'migracion-20261204120000'),
      ('t_formulario', pmo.form_id, 'ACTUALIZAR', 'form_numero', '2', '3', 0, 'ADMINISTRADOR', 'migracion-20261204120000'),
      ('t_formulario', pmo.form_id, 'ACTUALIZAR', 'form_orden', pmo.form_orden::text, limpia.form_orden::text, 0, 'ADMINISTRADOR', 'migracion-20261204120000');
  END IF;

  -- 2 · El transporte sugerido de Limpiaparabrisas.
  IF limpia.form_id IS NOT NULL
     AND limpia.form_tipo_transporte_defecto = 'PROPIOS_MEDIOS'
     AND 'OTRA_INSTITUCION' = ANY (limpia.form_transportes_permitidos) THEN
    UPDATE public.t_formulario
       SET form_tipo_transporte_defecto = 'OTRA_INSTITUCION'
     WHERE form_id = limpia.form_id;

    INSERT INTO public.t_auditoria (
      audi_entidad, audi_entidad_id, audi_accion, audi_campo, audi_valor_anterior, audi_valor_nuevo,
      audi_usuario, audi_rol, audi_correlacion
    ) VALUES
      ('t_formulario', limpia.form_id, 'ACTUALIZAR', 'form_tipo_transporte_defecto', 'PROPIOS_MEDIOS', 'OTRA_INSTITUCION',
       0, 'ADMINISTRADOR', 'migracion-20261204120000');
  END IF;
END $$;

COMMIT;
