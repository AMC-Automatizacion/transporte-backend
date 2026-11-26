-- Reversion de 20261119140000_notificaciones_normalizar (2026-11-19).
-- Quita la cadena de reemplazo. Los textos, tipos, claves y motivos normalizados NO vuelven a su
-- forma anterior (no se guardo el texto viejo) y los avisos propios borrados no se recuperan: para
-- eso, restaurar el respaldo previo de t_notificacion.

DROP INDEX IF EXISTS public.idx_notificacion_reemplazada_por;
ALTER TABLE public.t_notificacion DROP CONSTRAINT IF EXISTS fk_notificacion_reemplazada_por;
ALTER TABLE public.t_notificacion DROP COLUMN IF EXISTS noti_reemplazada_por;
