-- Microservicio: transporte · Modulo: Cuadro de Colores · Feature: Aprobacion por persona
-- Migracion: 20261119101000_aprobacion_por_persona (2026-11-19)
-- Responsabilidad: Aprobar POR PERSONA en los formularios compartidos (4 y 6).
--
-- Hasta hoy el operativo de un formulario compartido era del departamento que lo registro
-- (oper_creado_por_rol): Navarrete (DMIP Operativos) aprobo a Camila Ayala, que es de Instruccion,
-- en OCECU-001-20-NOV-2026, y Salazar (DMIT Instruccion) veia 0 operativos.
--
-- Regla nueva: cada asignacion (operativo + persona) es del departamento del AREA de la persona
-- (INSTRUCCION -> DMIT_INSTRUCTOR, OPERATIVOS -> DMIP_OPERATIVOS, GENERAL/TECNICO ->
-- DMIP_INSPECCIONES). Si ese departamento no llena el formulario, del que registro el operativo.
-- En los formularios de un solo departamento, de ese departamento, como siempre.
--
--   a) aper_departamento: el departamento del area de la persona. No hay historial de area: se
--      rellena con el area actual y se listan las personas cuya area cambio (t_auditoria) despues
--      de alguna de sus asignaciones, para revisarlas a mano.
--   b) t_jornada_aprobacion_asignacion (sin fila = pendiente) y t_jornada_observacion.func_id.
--   c) Cada jornada APROBADA aprueba SOLO las asignaciones que la regla nueva le atribuye.
--   d) Las que aprobo el departamento equivocado quedan PENDIENTES para el correcto: RAISE NOTICE
--      y t_auditoria (usuario 0, correlacion migracion-20261119101000) por cada una.
--   e) Un departamento APROBADO que queda con asignaciones pendientes, en un cuadro no cerrado,
--      vuelve a EN_REVISION con el evento CAMBIO_POSTERIOR. Los cuadros CERRADOS no cambian.
--
-- Idempotente: cada paso comprueba lo que ya existe.

-- a) Departamento de la asignacion ------------------------------------------------------------
ALTER TABLE public.t_asignacion_personal
  ADD COLUMN IF NOT EXISTS aper_departamento public.e_rol_departamental;

UPDATE public.t_asignacion_personal a
   SET aper_departamento = CASE f.func_area
         WHEN 'INSTRUCCION' THEN 'DMIT_INSTRUCTOR'::public.e_rol_departamental
         WHEN 'OPERATIVOS'  THEN 'DMIP_OPERATIVOS'::public.e_rol_departamental
         ELSE 'DMIP_INSPECCIONES'::public.e_rol_departamental
       END
  FROM public.t_funcionario f
 WHERE f.func_id = a.func_id
   AND a.aper_departamento IS NULL;

ALTER TABLE public.t_asignacion_personal ALTER COLUMN aper_departamento SET NOT NULL;

CREATE INDEX IF NOT EXISTS idx_asignacion_departamento
  ON public.t_asignacion_personal (aper_departamento, oper_id);

DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT DISTINCT f.func_id, f.func_apellidos, f.func_nombres
      FROM public.t_auditoria au
      JOIN public.t_funcionario f ON f.func_id = au.audi_entidad_id
      JOIN public.t_asignacion_personal a ON a.func_id = f.func_id
     WHERE au.audi_entidad = 't_funcionario'
       AND au.audi_campo IN ('func_area', 'area')
       AND au.audi_momento > a.aper_creado_en
  LOOP
    RAISE NOTICE 'Revisar a mano: % % (func %) cambio de area despues de una asignacion; se tomo su area actual.',
      r.func_apellidos, r.func_nombres, r.func_id;
  END LOOP;
END $$;

-- b) Tablas ------------------------------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'e_estado_parte') THEN
    CREATE TYPE public.e_estado_parte AS ENUM ('APROBADA', 'DEVUELTA');
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS public.t_jornada_aprobacion_asignacion (
  jaas_id           serial PRIMARY KEY,
  japr_id           integer NOT NULL,
  aper_id           integer NOT NULL,
  oper_id           integer NOT NULL,
  func_id           integer NOT NULL,
  jaas_departamento public.e_rol_departamental NOT NULL,
  jaas_estado       public.e_estado_parte NOT NULL,
  jaas_usuario      integer NOT NULL,
  jaas_fecha        timestamp(3) with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
  jaas_huella       varchar(64),
  CONSTRAINT fk_jaas_aprobacion FOREIGN KEY (japr_id)
    REFERENCES public.t_jornada_aprobacion (japr_id) ON UPDATE CASCADE ON DELETE CASCADE,
  CONSTRAINT fk_jaas_asignacion FOREIGN KEY (aper_id)
    REFERENCES public.t_asignacion_personal (aper_id) ON UPDATE CASCADE ON DELETE CASCADE,
  CONSTRAINT fk_jaas_operativo FOREIGN KEY (oper_id)
    REFERENCES public.t_operativo (oper_id) ON UPDATE CASCADE ON DELETE CASCADE
);

-- La huella de lo aprobado (huella-parte.ts). Nula en las filas que crea esta migracion: la
-- reconciliacion del backend le pone la de ese momento.
ALTER TABLE public.t_jornada_aprobacion_asignacion ADD COLUMN IF NOT EXISTS jaas_huella varchar(64);

CREATE UNIQUE INDEX IF NOT EXISTS uq_jaas_asignacion
  ON public.t_jornada_aprobacion_asignacion (aper_id);
CREATE INDEX IF NOT EXISTS idx_jaas_aprobacion_estado
  ON public.t_jornada_aprobacion_asignacion (japr_id, jaas_estado);
CREATE INDEX IF NOT EXISTS idx_jaas_operativo
  ON public.t_jornada_aprobacion_asignacion (oper_id);

ALTER TABLE public.t_jornada_observacion ADD COLUMN IF NOT EXISTS func_id integer;

-- Atribucion de cada asignacion vigente, antes (quien registro) y ahora (area de la persona).
DROP TABLE IF EXISTS tmp_atribucion;
CREATE TEMP TABLE tmp_atribucion AS
WITH roles AS (
  SELECT form_id, array_agg(frol_rol) AS roles, count(DISTINCT frol_rol) AS cuantos
    FROM public.t_formulario_rol
   GROUP BY form_id
)
SELECT a.aper_id,
       a.func_id,
       o.oper_id,
       o.cuad_id,
       o.oper_identificador,
       c.cuad_estado,
       coalesce(r.cuantos, 0) > 1 AS compartido,
       CASE WHEN coalesce(r.cuantos, 0) > 1 THEN o.oper_creado_por_rol
            WHEN r.cuantos = 1 THEN r.roles[1]
            ELSE o.oper_creado_por_rol END AS antes,
       CASE WHEN coalesce(r.cuantos, 0) > 1 AND a.aper_departamento = ANY (r.roles) THEN a.aper_departamento
            WHEN coalesce(r.cuantos, 0) > 1 THEN o.oper_creado_por_rol
            WHEN r.cuantos = 1 THEN r.roles[1]
            ELSE o.oper_creado_por_rol END AS ahora
  FROM public.t_asignacion_personal a
  JOIN public.t_operativo o ON o.oper_id = a.oper_id AND o.oper_activo
  JOIN public.t_cuadro_diario c ON c.cuad_id = o.cuad_id
  LEFT JOIN roles r ON r.form_id = o.form_id;

-- c) Cada jornada aprobada aprueba lo que hoy le pertenece -------------------------------------
INSERT INTO public.t_jornada_aprobacion_asignacion
  (japr_id, aper_id, oper_id, func_id, jaas_departamento, jaas_estado, jaas_usuario, jaas_fecha)
SELECT j.japr_id, t.aper_id, t.oper_id, t.func_id, t.ahora, 'APROBADA',
       coalesce(j.japr_aprobado_por, 0), coalesce(j.japr_aprobado_en, j.japr_actualizado_en)
  FROM tmp_atribucion t
  JOIN public.t_jornada_aprobacion j
    ON j.cuad_id = t.cuad_id AND j.japr_departamento = t.ahora AND j.japr_estado = 'APROBADO'
ON CONFLICT (aper_id) DO NOTHING;

-- d) Lo que aprobo el departamento equivocado queda pendiente para el correcto -----------------
DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT t.*, f.func_apellidos, f.func_nombres
      FROM tmp_atribucion t
      JOIN public.t_funcionario f ON f.func_id = t.func_id
      JOIN public.t_jornada_aprobacion j
        ON j.cuad_id = t.cuad_id AND j.japr_departamento = t.antes AND j.japr_estado = 'APROBADO'
     WHERE t.antes <> t.ahora
       AND NOT EXISTS (
         SELECT 1 FROM public.t_jornada_aprobacion_asignacion p WHERE p.aper_id = t.aper_id)
     ORDER BY t.oper_identificador
  LOOP
    RAISE NOTICE '% / % %: aprobada por %, queda pendiente para %.',
      r.oper_identificador, r.func_apellidos, r.func_nombres, r.antes, r.ahora;

    IF NOT EXISTS (
      SELECT 1 FROM public.t_auditoria
       WHERE audi_correlacion = 'migracion-20261119101000'
         AND audi_entidad = 't_asignacion_personal'
         AND audi_entidad_id = r.aper_id
    ) THEN
      INSERT INTO public.t_auditoria
        (oper_id, audi_entidad, audi_entidad_id, audi_accion, audi_campo,
         audi_valor_anterior, audi_valor_nuevo, audi_usuario, audi_rol, audi_correlacion)
      VALUES
        (r.oper_id, 't_asignacion_personal', r.aper_id, 'ACTUALIZAR', 'aprobacion',
         'APROBADA por ' || r.antes, 'PENDIENTE para ' || r.ahora, 0, r.ahora,
         'migracion-20261119101000');
    END IF;
  END LOOP;
END $$;

-- e) Departamento aprobado con partes pendientes vuelve a revision -----------------------------
DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT DISTINCT j.japr_id, j.japr_departamento, c.cuad_fecha
      FROM public.t_jornada_aprobacion j
      JOIN public.t_cuadro_diario c ON c.cuad_id = j.cuad_id AND c.cuad_estado <> 'CERRADO'
      JOIN tmp_atribucion t ON t.cuad_id = j.cuad_id AND t.ahora = j.japr_departamento
     WHERE j.japr_estado = 'APROBADO'
       AND NOT EXISTS (
         SELECT 1 FROM public.t_jornada_aprobacion_asignacion p WHERE p.aper_id = t.aper_id)
  LOOP
    UPDATE public.t_jornada_aprobacion
       SET japr_estado = 'EN_REVISION', japr_aprobado_por = NULL, japr_aprobado_en = NULL,
           japr_actualizado_en = CURRENT_TIMESTAMP
     WHERE japr_id = r.japr_id;

    INSERT INTO public.t_jornada_aprobacion_evento
      (japr_id, jaev_accion, jaev_estado_anterior, jaev_estado_nuevo, jaev_usuario,
       jaev_usuario_nombre, jaev_rol, jaev_departamento, jaev_comentario)
    VALUES
      (r.japr_id, 'CAMBIO_POSTERIOR', 'APROBADO', 'EN_REVISION', 0, 'Sistema',
       r.japr_departamento, r.japr_departamento,
       'Vuelve a revisión: la aprobación pasó a ser por persona y hay personal de su departamento sin aprobar.');

    INSERT INTO public.t_auditoria
      (audi_entidad, audi_entidad_id, audi_accion, audi_campo, audi_valor_anterior,
       audi_valor_nuevo, audi_usuario, audi_rol, audi_correlacion)
    VALUES
      ('t_jornada_aprobacion', r.japr_id, 'ACTUALIZAR', 'estado', 'APROBADO', 'EN_REVISION', 0,
       r.japr_departamento, 'migracion-20261119101000');

    RAISE NOTICE 'Jornada % del % vuelve a EN_REVISION: tiene personal sin aprobar.',
      r.japr_departamento, r.cuad_fecha;
  END LOOP;
END $$;

DROP TABLE IF EXISTS tmp_atribucion;
