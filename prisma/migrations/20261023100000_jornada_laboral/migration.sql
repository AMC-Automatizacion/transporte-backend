-- ═══════════════════════════════════════════════════════════════════════════════
-- Microservicio: transporte · Módulo: Cuadro de Colores · Feature: Jornada laboral
-- Migración: 20261023100000_jornada_laboral (2026-10-23).
--
-- LA JORNADA LABORAL REEMPLAZA AL TIPO DE CONTRATO (decisión del negocio). Nombramiento y
-- ocasional se dan de baja; lo que de ellos dependía (RN-26, RN-33: en qué días y horas se puede
-- convocar a una persona o a un conductor) pasa a depender de su JORNADA, un catálogo que el
-- administrador general mantiene en «Ventanas y parámetros».
--
--   · t_jornada_laboral    → nombre, días (1 = lunes … 7 = domingo) y una ventana OPCIONAL.
--                             Sin ventana = cualquier hora de esos días (la 24/7).
--   · func/cond.jorl_id    → la jornada de cada funcionario y de cada conductor. NULA = sin
--                             jornada: no se convoca hasta que se le asigne (decisión del negocio).
--   · Se SIEMBRAN las dos jornadas que pidió el negocio: «Lunes a Viernes 8 horas» (08:00–16:00)
--     y «Lunes a Domingo 24/7» (sin horario).
--   · NADIE queda con jornada: el negocio pidió que el administrador la asigne a cada uno.
--
-- SE DA DE BAJA, Y ES IRREVERSIBLE: func_tipo_contrato, cond_tipo_contrato, idx_funcionario_contrato,
-- el enumerado e_tipo_contrato y los parámetros HORA_NOMBRAMIENTO_*. La hora de fin del conductor
-- (16:30 frente a las 16:00 del personal) pasa a MINUTOS_TOLERANCIA_FIN_CONDUCTOR, que se suma al
-- fin de la ventana de su jornada. Respaldar la base (pg_dump) antes de aplicarla.
--
-- IDEMPOTENTE: cada objeto con IF [NOT] EXISTS o un bloque que comprueba su existencia; la siembra
-- con WHERE NOT EXISTS. Repetirla no cambia nada.
-- ═══════════════════════════════════════════════════════════════════════════════

BEGIN;

-- ── 1 · El catálogo ──
CREATE TABLE IF NOT EXISTS t_jornada_laboral (
  jorl_id            SERIAL       PRIMARY KEY,
  jorl_nombre        VARCHAR(80)  NOT NULL,
  jorl_dias          SMALLINT[]   NOT NULL,
  jorl_hora_inicio   VARCHAR(5)   NULL,
  jorl_hora_fin      VARCHAR(5)   NULL,
  jorl_activo        BOOLEAN      NOT NULL DEFAULT TRUE,
  jorl_creado_por    INTEGER      NULL,
  jorl_creado_en     TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
  jorl_modificado_por INTEGER     NULL,
  jorl_modificado_en TIMESTAMPTZ(3) NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_jornada_laboral_nombre ON t_jornada_laboral (jorl_nombre);

DO $$
BEGIN
  -- De uno a siete días, cada uno entre 1 (lunes) y 7 (domingo). Que no se repitan lo exige el DTO:
  -- PostgreSQL no admite una subconsulta dentro de un CHECK.
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ck_jornada_dias') THEN
    ALTER TABLE t_jornada_laboral ADD CONSTRAINT ck_jornada_dias CHECK (
      cardinality(jorl_dias) BETWEEN 1 AND 7
      AND 1 <= ALL (jorl_dias) AND 7 >= ALL (jorl_dias)
    );
  END IF;

  -- La ventana va entera o no va: las dos horas o ninguna.
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ck_jornada_horas_par') THEN
    ALTER TABLE t_jornada_laboral ADD CONSTRAINT ck_jornada_horas_par
      CHECK ((jorl_hora_inicio IS NULL) = (jorl_hora_fin IS NULL));
  END IF;

  -- HH:MM en punto o y media (RN-07), como el resto de horas del cuadro.
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ck_jornada_hora_formato') THEN
    ALTER TABLE t_jornada_laboral ADD CONSTRAINT ck_jornada_hora_formato CHECK (
      (jorl_hora_inicio IS NULL OR jorl_hora_inicio ~ '^([01][0-9]|2[0-3]):(00|30)$')
      AND (jorl_hora_fin IS NULL OR jorl_hora_fin ~ '^([01][0-9]|2[0-3]):(00|30)$')
    );
  END IF;

  -- Inicio y fin distintos. Se admite cruzar la medianoche (22:00 a 06:00).
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ck_jornada_hora_distinta') THEN
    ALTER TABLE t_jornada_laboral ADD CONSTRAINT ck_jornada_hora_distinta
      CHECK (jorl_hora_inicio IS NULL OR jorl_hora_inicio <> jorl_hora_fin);
  END IF;
END $$;

-- ── 2 · Las dos jornadas del negocio ──
-- Horas fijadas por el negocio el 2026-10-23 (08:00 a 16:00). Se cambian luego en «Ventanas y
-- parámetros › Jornadas laborales», no aquí.
INSERT INTO t_jornada_laboral (jorl_nombre, jorl_dias, jorl_hora_inicio, jorl_hora_fin)
SELECT 'Lunes a Viernes 8 horas', ARRAY[1, 2, 3, 4, 5]::SMALLINT[], '08:00', '16:00'
WHERE NOT EXISTS (SELECT 1 FROM t_jornada_laboral WHERE jorl_nombre = 'Lunes a Viernes 8 horas');

INSERT INTO t_jornada_laboral (jorl_nombre, jorl_dias, jorl_hora_inicio, jorl_hora_fin)
SELECT 'Lunes a Domingo 24/7', ARRAY[1, 2, 3, 4, 5, 6, 7]::SMALLINT[], NULL, NULL
WHERE NOT EXISTS (SELECT 1 FROM t_jornada_laboral WHERE jorl_nombre = 'Lunes a Domingo 24/7');

-- ── 3 · La jornada de cada funcionario y de cada conductor (nula: sin jornada) ──
ALTER TABLE t_funcionario ADD COLUMN IF NOT EXISTS jorl_id INTEGER NULL;
ALTER TABLE t_conductor ADD COLUMN IF NOT EXISTS jorl_id INTEGER NULL;

DO $$
BEGIN
  -- RESTRICT: una jornada en uso no se borra; se desactiva.
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_funcionario_jornada') THEN
    ALTER TABLE t_funcionario ADD CONSTRAINT fk_funcionario_jornada
      FOREIGN KEY (jorl_id) REFERENCES t_jornada_laboral (jorl_id) ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_conductor_jornada') THEN
    ALTER TABLE t_conductor ADD CONSTRAINT fk_conductor_jornada
      FOREIGN KEY (jorl_id) REFERENCES t_jornada_laboral (jorl_id) ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;

-- Las FK RESTRICT necesitan su índice; además el maestro se filtra por jornada.
CREATE INDEX IF NOT EXISTS idx_funcionario_jornada ON t_funcionario (jorl_id);
CREATE INDEX IF NOT EXISTS idx_conductor_jornada ON t_conductor (jorl_id);

-- ── 4 · Tolerancia del conductor (antes, su propia hora de fin del nombramiento) ──
-- 30 minutos, decisión del negocio: con la jornada de 08:00 a 16:00, el conductor llega hasta las 16:30.
INSERT INTO t_parametro_politica
  (para_clave, para_valor, para_tipo, para_descripcion, para_unidad, para_minimo, para_maximo, para_modificado_por, para_modificado_en)
SELECT 'MINUTOS_TOLERANCIA_FIN_CONDUCTOR', '30', 'ENTERO',
       'Transporte. Minutos que un conductor puede seguir después del fin de la ventana de su jornada laboral (la de lunes a viernes termina a las 16:00; el conductor, a las 16:30).',
       'minutos', '0', '240', NULL, now()
WHERE NOT EXISTS (SELECT 1 FROM t_parametro_politica WHERE para_clave = 'MINUTOS_TOLERANCIA_FIN_CONDUCTOR');

-- ── 5 · El permiso para administrar el catálogo ──
-- Lo tienen quienes administraban las horas del nombramiento (los parámetros generales): el
-- ADMINISTRADOR y el ADMINISTRADOR_DMIP. Los administradores DMIT y DAF tienen
-- parametros:administrar solo para SUS parámetros, y no administran jornadas.
INSERT INTO "t_permiso" ("perm_codigo","perm_modulo","perm_descripcion")
VALUES ('jornadas:administrar', 'configuracion', 'Administrar el catálogo de jornadas laborales')
ON CONFLICT DO NOTHING;

INSERT INTO "t_rol_permiso" ("rper_rol","rper_permiso")
VALUES ('ADMINISTRADOR', 'jornadas:administrar'),
       ('ADMINISTRADOR_DMIP', 'jornadas:administrar')
ON CONFLICT DO NOTHING;

-- ── 6 · La baja del tipo de contrato ──
DELETE FROM t_parametro_politica
 WHERE para_clave IN ('HORA_NOMBRAMIENTO_INICIO', 'HORA_NOMBRAMIENTO_FIN', 'HORA_NOMBRAMIENTO_CONDUCTOR_FIN');

DROP INDEX IF EXISTS idx_funcionario_contrato;
ALTER TABLE t_funcionario DROP COLUMN IF EXISTS func_tipo_contrato;
ALTER TABLE t_conductor DROP COLUMN IF EXISTS cond_tipo_contrato;
DROP TYPE IF EXISTS e_tipo_contrato;

COMMIT;
