-- Microservicio: transporte · Modulo: Cuadro de Colores · Feature: Aprobacion de jornada unificada
-- Migracion: 20261119121000_aprobacion_unificada (2026-11-19)
-- Responsabilidad: Dar a los avisos de la campana un tipo, un detalle y una clave de reemplazo.
--
-- · noti_tipo: el icono y el color del aviso (envio, aprobado, devuelto, reabierto, parcial...).
--   NULL en los avisos anteriores a esta migracion.
-- · noti_detalle: la segunda linea, «DMIT · Instruccion · jornada 20/11 · «motivo»».
-- · noti_clave: un aviso por operativo compartido y usuario. El nuevo «parcial» o «aprobado por
--   todos» borra el anterior con la misma clave (no se acumulan los obsoletos).
-- Aditiva e idempotente: se puede correr dos veces sin efecto.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'e_tipo_notificacion') THEN
    CREATE TYPE public.e_tipo_notificacion AS ENUM (
      'ENVIO', 'APROBADO', 'DEVUELTO', 'REABIERTO', 'PARCIAL', 'CAMBIO', 'RETIRO'
    );
  END IF;
END $$;

ALTER TABLE public.t_notificacion ADD COLUMN IF NOT EXISTS noti_tipo public.e_tipo_notificacion;
ALTER TABLE public.t_notificacion ADD COLUMN IF NOT EXISTS noti_detalle VARCHAR(300);
ALTER TABLE public.t_notificacion ADD COLUMN IF NOT EXISTS noti_clave VARCHAR(120);

CREATE INDEX IF NOT EXISTS idx_notificacion_clave
  ON public.t_notificacion (usua_id, noti_clave)
  WHERE noti_clave IS NOT NULL;
