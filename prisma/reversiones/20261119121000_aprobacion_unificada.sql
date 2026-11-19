-- Reversion de 20261119121000_aprobacion_unificada (2026-11-19).
-- Los valores APROBACION_PARCIAL y APROBADO_POR_TODOS de e_accion_aprobacion no se quitan:
-- PostgreSQL no borra valores de un enum, y los eventos que los usan siguen siendo historial.

DROP INDEX IF EXISTS public.idx_notificacion_clave;
ALTER TABLE public.t_notificacion DROP COLUMN IF EXISTS noti_clave;
ALTER TABLE public.t_notificacion DROP COLUMN IF EXISTS noti_detalle;
ALTER TABLE public.t_notificacion DROP COLUMN IF EXISTS noti_tipo;
DROP TYPE IF EXISTS public.e_tipo_notificacion;
