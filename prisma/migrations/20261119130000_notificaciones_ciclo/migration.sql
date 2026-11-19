-- Microservicio: transporte · Modulo: Cuadro de Colores · Feature: Campana de notificaciones
-- Migracion: 20261119130000_notificaciones_ciclo (2026-11-19)
-- Responsabilidad: Dar a los avisos de la campana un ciclo de vida: cuando dejaron de estar sin leer
--   y por que (leida, resuelta u obsoleta), y un indice para la retencion de 90 dias.
--
-- · noti_leida_en reemplaza a noti_leida: los ya leidos toman su fecha de creacion y el motivo LEIDA.
-- · noti_motivo_cierre: LEIDA (clic o «Marcar todas»), RESUELTA (ya no pide accion), OBSOLETA (llego
--   otra mas nueva de la misma clave).
-- · idx_notificacion_usuario pasa a (usua_id, noti_creada_en DESC); idx_notificacion_creada para el
--   job diario que borra lo de mas de 90 dias.
-- Idempotente: se puede correr dos veces sin efecto. Reversion en prisma/reversiones/.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'e_motivo_cierre_notificacion') THEN
    CREATE TYPE public.e_motivo_cierre_notificacion AS ENUM ('LEIDA', 'RESUELTA', 'OBSOLETA');
  END IF;
END $$;

ALTER TABLE public.t_notificacion ADD COLUMN IF NOT EXISTS noti_leida_en TIMESTAMPTZ(3);
ALTER TABLE public.t_notificacion
  ADD COLUMN IF NOT EXISTS noti_motivo_cierre public.e_motivo_cierre_notificacion;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 't_notificacion' AND column_name = 'noti_leida'
  ) THEN
    UPDATE public.t_notificacion
       SET noti_leida_en = noti_creada_en, noti_motivo_cierre = 'LEIDA'
     WHERE noti_leida AND noti_leida_en IS NULL;
    DROP INDEX IF EXISTS public.idx_notificacion_usuario;
    ALTER TABLE public.t_notificacion DROP COLUMN noti_leida;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_notificacion_usuario
  ON public.t_notificacion (usua_id, noti_creada_en DESC);
CREATE INDEX IF NOT EXISTS idx_notificacion_creada
  ON public.t_notificacion (noti_creada_en);
