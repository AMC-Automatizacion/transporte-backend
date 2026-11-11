-- Envio por correo de las ordenes de servicio firmadas (2026-11-12). Aditiva e idempotente.
--
-- t_orden_envio_correo: cada envio de una orden firmada al correo de su funcionario, por el servicio
--   de notificaciones de la AMC (el mismo de Resolucion). Guarda a quien se envio, que direcciones
--   acepto o rechazo el servicio, el identificador del mensaje, quien lo envio y cuando. NO guarda el
--   PDF: se adjunta el firmado que ya vive cifrado en t_orden_firma.
-- e_accion_auditoria: ENVIAR_CORREO, para la traza de cada envio.

ALTER TYPE "e_accion_auditoria" ADD VALUE IF NOT EXISTS 'ENVIAR_CORREO';

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'e_estado_envio_correo') THEN
    CREATE TYPE "e_estado_envio_correo" AS ENUM ('ENVIADO', 'PARCIAL', 'RECHAZADO', 'FALLIDO');
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS "t_orden_envio_correo" (
    "oenv_id"            SERIAL NOT NULL,
    "oser_id"            INTEGER NOT NULL,
    "oenv_destinatarios" VARCHAR(160)[] NOT NULL,
    "oenv_aceptados"     VARCHAR(160)[] NOT NULL DEFAULT '{}',
    "oenv_rechazados"    VARCHAR(160)[] NOT NULL DEFAULT '{}',
    "oenv_estado"        "e_estado_envio_correo" NOT NULL,
    "oenv_mensaje_id"    VARCHAR(200),
    "oenv_motivo"        VARCHAR(300),
    "oenv_simulado"      BOOLEAN NOT NULL DEFAULT false,
    "usua_id"            INTEGER NOT NULL,
    "oenv_enviado_en"    TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "t_orden_envio_correo_pkey" PRIMARY KEY ("oenv_id"),
    CONSTRAINT "ck_envio_correo_destinatarios" CHECK (cardinality("oenv_destinatarios") > 0),
    CONSTRAINT "fk_envio_correo_orden" FOREIGN KEY ("oser_id")
      REFERENCES "t_orden_servicio" ("oser_id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "fk_envio_correo_usuario" FOREIGN KEY ("usua_id")
      REFERENCES "t_usuario" ("usua_id") ON DELETE RESTRICT ON UPDATE CASCADE
);
-- El ultimo envio de cada orden es lo que la pantalla muestra.
CREATE INDEX IF NOT EXISTS "idx_envio_correo_orden" ON "t_orden_envio_correo" ("oser_id", "oenv_enviado_en" DESC);

COMMIT;
