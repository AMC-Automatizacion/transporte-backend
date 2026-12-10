-- Reversion de 20261204120000_limpiaparabrisas_2_pmo_3 (2026-12-04).
-- Devuelve PMO al 2 y Limpiaparabrisas al 3 (numero y orden) y el sugerido de Limpiaparabrisas a
-- «Propios medios». Solo actua si la numeracion es la que dejo la migracion. Deja traza en t_auditoria.

BEGIN;

DO $$
DECLARE
  pmo     public.t_formulario%ROWTYPE;
  limpia  public.t_formulario%ROWTYPE;
  libre   INTEGER;
BEGIN
  SELECT * INTO pmo FROM public.t_formulario WHERE form_codigo = 'PMO';
  SELECT * INTO limpia FROM public.t_formulario WHERE form_codigo = 'LIMPIA';

  IF pmo.form_id IS NOT NULL AND limpia.form_id IS NOT NULL
     AND pmo.form_numero = 3 AND limpia.form_numero = 2 THEN
    SELECT MAX(n) INTO libre
      FROM generate_series(1, 99) AS n
     WHERE NOT EXISTS (SELECT 1 FROM public.t_formulario f WHERE f.form_numero = n);

    UPDATE public.t_formulario SET form_numero = libre WHERE form_id = limpia.form_id;
    UPDATE public.t_formulario SET form_numero = 2, form_orden = limpia.form_orden WHERE form_id = pmo.form_id;
    UPDATE public.t_formulario SET form_numero = 3, form_orden = pmo.form_orden WHERE form_id = limpia.form_id;

    INSERT INTO public.t_auditoria (
      audi_entidad, audi_entidad_id, audi_accion, audi_campo, audi_valor_anterior, audi_valor_nuevo,
      audi_usuario, audi_rol, audi_correlacion
    ) VALUES
      ('t_formulario', pmo.form_id, 'ACTUALIZAR', 'form_numero', '3', '2', 0, 'ADMINISTRADOR', 'reversion-20261204120000'),
      ('t_formulario', limpia.form_id, 'ACTUALIZAR', 'form_numero', '2', '3', 0, 'ADMINISTRADOR', 'reversion-20261204120000');
  END IF;

  IF limpia.form_id IS NOT NULL AND limpia.form_tipo_transporte_defecto = 'OTRA_INSTITUCION' THEN
    UPDATE public.t_formulario SET form_tipo_transporte_defecto = 'PROPIOS_MEDIOS' WHERE form_id = limpia.form_id;
    INSERT INTO public.t_auditoria (
      audi_entidad, audi_entidad_id, audi_accion, audi_campo, audi_valor_anterior, audi_valor_nuevo,
      audi_usuario, audi_rol, audi_correlacion
    ) VALUES
      ('t_formulario', limpia.form_id, 'ACTUALIZAR', 'form_tipo_transporte_defecto', 'OTRA_INSTITUCION', 'PROPIOS_MEDIOS',
       0, 'ADMINISTRADOR', 'reversion-20261204120000');
  END IF;
END $$;

COMMIT;
