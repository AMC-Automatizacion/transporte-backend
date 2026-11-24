-- Reversion de 20261123090000_notificaciones_panel_compacto (2026-11-23).
-- Quita las columnas del panel compacto y el parametro de retencion. La obsolescencia y la
-- resolucion repetidas (paso 5) no se deshacen: son las mismas de 20261119140000.

DELETE FROM public.t_parametro_politica WHERE para_clave = 'NOTIFICACIONES_RETENCION_DIAS';
DROP INDEX IF EXISTS public.idx_notificacion_jornada;
ALTER TABLE public.t_notificacion DROP COLUMN IF EXISTS noti_departamento;
ALTER TABLE public.t_notificacion DROP COLUMN IF EXISTS noti_fecha_jornada;
ALTER TABLE public.t_notificacion DROP COLUMN IF EXISTS noti_requiere_accion;
