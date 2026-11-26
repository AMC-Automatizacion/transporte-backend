-- Microservicio: transporte · Modulo: Transporte DAF · Feature: Turnos de conductores
-- Migracion: 20261124200000_turnos_conductores_publicado (2026-11-24)
-- Responsabilidad: La copia de lo publicado de cada mes (docs/PLAN-turnos-conductores-prototipo.md,
--   D1): la asignacion la lee y la pantalla cuenta los cambios sin publicar. Se llena con los
--   meses ya publicados, tal como estan hoy. DAF_MAX_DIAS_SIN_LIBRE pasa de 0 a 6 (D3) si nadie
--   lo ajusto. Idempotente.

CREATE TABLE IF NOT EXISTS public.t_turno_conductor_publicado (
  tcpu_id    SERIAL PRIMARY KEY,
  cond_id    INTEGER NOT NULL,
  tcpu_fecha DATE NOT NULL,
  tcpu_turno public.e_turno_conductor NOT NULL,
  CONSTRAINT fk_turno_publicado_conductor FOREIGN KEY (cond_id)
    REFERENCES public.t_conductor (cond_id) ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_turno_publicado_fecha
  ON public.t_turno_conductor_publicado (cond_id, tcpu_fecha);
CREATE INDEX IF NOT EXISTS idx_turno_publicado_fecha
  ON public.t_turno_conductor_publicado (tcpu_fecha);

INSERT INTO public.t_turno_conductor_publicado (cond_id, tcpu_fecha, tcpu_turno)
SELECT t.cond_id, t.tuco_fecha, t.tuco_turno
  FROM public.t_turno_conductor t
  JOIN public.t_turno_conductor_mes m
    ON m.tcme_mes = to_char(t.tuco_fecha, 'YYYY-MM')
 WHERE m.tcme_estado IN ('PUBLICADO', 'PUBLICADO_CON_CAMBIOS')
ON CONFLICT (cond_id, tcpu_fecha) DO NOTHING;

UPDATE public.t_parametro_politica
   SET para_valor = '6'
 WHERE para_clave = 'DAF_MAX_DIAS_SIN_LIBRE' AND para_valor = '0';
UPDATE public.t_parametro_politica
   SET para_valor_siembra = '6'
 WHERE para_clave = 'DAF_MAX_DIAS_SIN_LIBRE'
   AND (para_valor_siembra IS NULL OR para_valor_siembra = '0');
