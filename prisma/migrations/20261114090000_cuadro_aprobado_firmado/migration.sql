-- Microservicio: transporte · Modulo: Cuadro de Colores · Feature: Aprobar y firmar el cuadro
-- Migracion: 20261114090000_cuadro_aprobado_firmado (2026-11-14)
-- Responsabilidad: La Direccion APRUEBA Y FIRMA el cuadro del dia con su firma electronica (el
--   mismo servicio de Auth que firma las ordenes de servicio). «Aprobar cuadro» reemplaza a
--   «Cerrar cuadro»: el estado interno sigue siendo CERRADO (bloquea, habilita las ordenes y
--   consolida el historial) y la firma vive aqui.
--   1. t_cuadro_firma: el PDF firmado CIFRADO (misma clave que las ordenes), su SHA-256, quien firmo
--      y cuando, el titular del certificado, y el motivo y los departamentos pendientes si los habia.
--      Una sola firma VIGENTE por cuadro (indice unico parcial); reabrir la anula y queda de historia.
--   2. Los parametros del bloque de firma: cargo y dependencia del firmante.
-- Idempotente.

CREATE TABLE IF NOT EXISTS "t_cuadro_firma" (
    "cufi_id"          SERIAL         NOT NULL,
    "cuad_id"          INTEGER        NOT NULL,
    "cufi_pdf_cifrado" BYTEA          NOT NULL,
    "cufi_bytes"       INTEGER        NOT NULL,
    "cufi_sha256"      VARCHAR(64)    NOT NULL,
    "cufi_titular"     VARCHAR(300)   NOT NULL,
    "cufi_firmado_por" INTEGER        NOT NULL,
    "cufi_firmado_en"  TIMESTAMPTZ(3) NOT NULL,
    "cufi_motivo"      TEXT,
    "cufi_pendientes"  TEXT,
    "cufi_vigente"     BOOLEAN        NOT NULL DEFAULT true,
    "cufi_anulada_por" INTEGER,
    "cufi_anulada_en"  TIMESTAMPTZ(3),
    CONSTRAINT "t_cuadro_firma_pkey" PRIMARY KEY ("cufi_id"),
    CONSTRAINT "ck_cuadro_firma_sha256" CHECK ("cufi_sha256" ~ '^[0-9a-f]{64}$')
);

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_cuadro_firma_cuadro') THEN
    ALTER TABLE "t_cuadro_firma" ADD CONSTRAINT "fk_cuadro_firma_cuadro"
      FOREIGN KEY ("cuad_id") REFERENCES "t_cuadro_diario"("cuad_id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_cuadro_firma_usuario') THEN
    ALTER TABLE "t_cuadro_firma" ADD CONSTRAINT "fk_cuadro_firma_usuario"
      FOREIGN KEY ("cufi_firmado_por") REFERENCES "t_usuario"("usua_id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS "idx_cuadro_firma_cuadro" ON "t_cuadro_firma"("cuad_id");
-- Una sola firma vigente por cuadro: dos a la vez dirian dos documentos oficiales distintos.
CREATE UNIQUE INDEX IF NOT EXISTS "uq_cuadro_firma_vigente"
  ON "t_cuadro_firma"("cuad_id") WHERE "cufi_vigente";

INSERT INTO "t_parametro_politica" (
  "para_clave", "para_valor", "para_tipo", "para_descripcion", "para_valor_siembra"
)
VALUES
  ('MATRIZ_FIRMANTE_CARGO', 'Funcionario Directivo 9', 'TEXTO',
   'Matriz consolidada. Cargo de quien aprueba y firma el cuadro, bajo su firma electronica.',
   'Funcionario Directivo 9'),
  ('MATRIZ_FIRMANTE_DEPENDENCIA',
   'AGENCIA METROPOLITANA DE CONTROL - DIRECCIÓN METROPOLITANA DE INSPECCIÓN', 'TEXTO',
   'Matriz consolidada. Dependencia de quien aprueba y firma el cuadro, bajo su firma electronica.',
   'AGENCIA METROPOLITANA DE CONTROL - DIRECCIÓN METROPOLITANA DE INSPECCIÓN')
ON CONFLICT ("para_clave") DO NOTHING;
