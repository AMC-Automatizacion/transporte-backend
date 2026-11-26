-- Reversion de 20261124200000_turnos_conductores_publicado (2026-11-24).
-- Quita la copia de lo publicado (la asignacion vuelve a leer lo vivo de los meses publicados) y
-- devuelve DAF_MAX_DIAS_SIN_LIBRE a 0 si sigue en 6.

DROP TABLE IF EXISTS public.t_turno_conductor_publicado;
UPDATE public.t_parametro_politica SET para_valor = '0'
 WHERE para_clave = 'DAF_MAX_DIAS_SIN_LIBRE' AND para_valor = '6';
UPDATE public.t_parametro_politica SET para_valor_siembra = '0'
 WHERE para_clave = 'DAF_MAX_DIAS_SIN_LIBRE' AND para_valor_siembra = '6';
