-- Reversion de 20261119130000_notificaciones_ciclo (2026-11-19).
-- Vuelve a noti_leida (booleano): leido = tiene noti_leida_en. Se pierde el motivo de cierre.

ALTER TABLE public.t_notificacion ADD COLUMN IF NOT EXISTS noti_leida BOOLEAN NOT NULL DEFAULT FALSE;
UPDATE public.t_notificacion SET noti_leida = TRUE WHERE noti_leida_en IS NOT NULL;
DROP INDEX IF EXISTS public.idx_notificacion_creada;
DROP INDEX IF EXISTS public.idx_notificacion_usuario;
CREATE INDEX IF NOT EXISTS idx_notificacion_usuario
  ON public.t_notificacion (usua_id, noti_leida, noti_creada_en DESC);
ALTER TABLE public.t_notificacion DROP COLUMN IF EXISTS noti_motivo_cierre;
ALTER TABLE public.t_notificacion DROP COLUMN IF EXISTS noti_leida_en;
DROP TYPE IF EXISTS public.e_motivo_cierre_notificacion;
