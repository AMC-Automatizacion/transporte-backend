-- Ordenes de servicio firmadas con la firma electronica del Director (2026-11-10).
-- Aditiva e idempotente.
--
-- t_orden_firma: una fila por orden firmada (1:1 con t_orden_servicio). Guarda el PDF firmado
--   CIFRADO (AES-256-GCM, mismo formato y clave que los reportes) para entregarlo siempre igual: la
--   firma es sobre esos bytes exactos. Va en tabla aparte para que los listados de ordenes no carguen
--   el archivo. Editar la orden borra la fila (vuelve a «Pendiente de firma»).
-- Accion FIRMAR en la auditoria. Nunca se guarda la clave del certificado.

ALTER TYPE "e_accion_auditoria" ADD VALUE IF NOT EXISTS 'FIRMAR';

CREATE TABLE IF NOT EXISTS "t_orden_firma" (
    "oser_id"               INTEGER NOT NULL,
    "orfi_pdf_cifrado"      BYTEA NOT NULL,
    "orfi_bytes"            INTEGER NOT NULL,
    "orfi_certificado"      VARCHAR(300) NOT NULL,
    "orfi_firmada_por"      INTEGER NOT NULL,
    "orfi_firmada_en"       TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "t_orden_firma_pkey" PRIMARY KEY ("oser_id"),
    CONSTRAINT "ck_orden_firma_bytes" CHECK ("orfi_bytes" > 0)
);

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_orden_firma_orden') THEN
    ALTER TABLE "t_orden_firma"
      ADD CONSTRAINT "fk_orden_firma_orden" FOREIGN KEY ("oser_id")
      REFERENCES "t_orden_servicio" ("oser_id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_orden_firma_usuario') THEN
    ALTER TABLE "t_orden_firma"
      ADD CONSTRAINT "fk_orden_firma_usuario" FOREIGN KEY ("orfi_firmada_por")
      REFERENCES "t_usuario" ("usua_id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;
