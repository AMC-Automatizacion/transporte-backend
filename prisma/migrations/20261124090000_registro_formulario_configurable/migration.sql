-- Microservicio: transporte · Modulo: Cuadro de Colores · Feature: Registro de operativo configurable
-- Migracion: 20261124090000_registro_formulario_configurable (2026-11-24)
-- Responsabilidad: Preparar la matriz de configuracion del registro
--   (docs/PLAN-registro-formulario-configurable.md, B1 a B3 y B8):
--
--   1. form_nombre_corto: el nombre de «Recientes» (Fijos, PMO, Patrulla ECU...).
--   2. form_transportes_permitidos: los tipos que admite cada formulario (D2). Con vehiculo
--      obligatorio (REQUERIDO u OBLIGATORIO) quedan los cinco que piden vehiculo a la DAF; el resto
--      admite los siete.
--   3. Correccion del formulario con vehiculo obligatorio que sugeria un tipo sin vehiculo (hoy el 4,
--      ECU, sugeria Propios medios): pasa a COMPLETO. No reescribe operativos.
--   4. HORARIOS_FRECUENTES: los atajos de horario del registro.
--   5. Cargos invalidos del personal (menos de 3 caracteres o sin letras, como «ok») quedan en NULL,
--      con su traza en t_auditoria (correlacion migracion-20261124090000) y un aviso por cada uno.
--
-- Idempotente: correrla dos veces deja lo mismo. Sin ramas por numero de formulario: decide la
-- politica de vehiculo de cada fila.

-- 1 y 2. Columnas -------------------------------------------------------------------------------
ALTER TABLE public.t_formulario ADD COLUMN IF NOT EXISTS form_nombre_corto VARCHAR(30);

ALTER TABLE public.t_formulario
  ADD COLUMN IF NOT EXISTS form_transportes_permitidos public.e_tipo_transporte[] NOT NULL
  DEFAULT ARRAY['COMPLETO', 'SOLO_INICIO', 'SOLO_FIN', 'INICIO_Y_FIN', 'PROPIOS_MEDIOS',
                'OTRA_INSTITUCION', 'SOLO_MOVILIZACION']::public.e_tipo_transporte[];

-- Nombres cortos de los formularios institucionales (por codigo; los demas usan su codigo).
UPDATE public.t_formulario AS f
   SET form_nombre_corto = n.corto
  FROM (VALUES
    ('FIJOS', 'Fijos'),
    ('PMO', 'PMO'),
    ('LIMPIA', 'Limpiaparabrisas'),
    ('ECU', 'Patrulla ECU'),
    ('REACD', 'Patrulla UIG-UIT'),
    ('REACN', 'Patrulla nocturna'),
    ('DMIT', 'DMIT-DMIP'),
    ('INSP', 'Inspecciones'),
    ('CBQ', 'CBQ')
  ) AS n(codigo, corto)
 WHERE f.form_codigo = n.codigo
   AND f.form_nombre_corto IS NULL;

-- Permitidos segun la politica de vehiculo (D2). Solo toca los que siguen con los siete de la
-- columna recien creada: lo que un administrador ya ajusto no se pisa.
UPDATE public.t_formulario
   SET form_transportes_permitidos = ARRAY['COMPLETO', 'SOLO_INICIO', 'SOLO_FIN', 'INICIO_Y_FIN',
                                           'SOLO_MOVILIZACION']::public.e_tipo_transporte[]
 WHERE form_politica_vehiculo IN ('REQUERIDO', 'OBLIGATORIO')
   AND cardinality(form_transportes_permitidos) = 7;

-- 3. Sugerido coherente con vehiculo obligatorio --------------------------------------------------
UPDATE public.t_formulario
   SET form_tipo_transporte_defecto = 'COMPLETO'
 WHERE form_politica_vehiculo IN ('REQUERIDO', 'OBLIGATORIO')
   AND form_tipo_transporte_defecto IN ('PROPIOS_MEDIOS', 'OTRA_INSTITUCION');

-- 4. Atajos de horario ----------------------------------------------------------------------------
INSERT INTO public.t_parametro_politica (
  para_clave, para_valor, para_tipo, para_descripcion, para_unidad, para_minimo, para_maximo,
  para_valor_siembra
)
VALUES (
  'HORARIOS_FRECUENTES', '08:00-16:00,08:00-16:30,16:30-00:30,20:00-04:00', 'TEXTO',
  'Registro de operativo. Atajos de horario (inicio-fin, separados por comas, hasta 6).',
  NULL, NULL, NULL, '08:00-16:00,08:00-16:30,16:30-00:30,20:00-04:00'
)
ON CONFLICT (para_clave) DO NOTHING;

-- 5. Cargos invalidos -----------------------------------------------------------------------------
DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT func_id, func_cargo
      FROM public.t_funcionario
     WHERE func_cargo IS NOT NULL
       AND (length(btrim(func_cargo)) < 3 OR btrim(func_cargo) !~ '[[:alpha:]]{2}')
  LOOP
    UPDATE public.t_funcionario SET func_cargo = NULL WHERE func_id = r.func_id;

    INSERT INTO public.t_auditoria
      (audi_entidad, audi_entidad_id, audi_accion, audi_campo, audi_valor_anterior,
       audi_valor_nuevo, audi_usuario, audi_rol, audi_correlacion)
    VALUES
      ('t_funcionario', r.func_id, 'ACTUALIZAR', 'func_cargo', r.func_cargo, NULL, 0,
       'ADMINISTRADOR', 'migracion-20261124090000');

    RAISE NOTICE 'Cargo invalido «%» del funcionario % quedo vacio.', r.func_cargo, r.func_id;
  END LOOP;
END $$;
