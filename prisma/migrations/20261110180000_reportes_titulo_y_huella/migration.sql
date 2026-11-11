-- Reportes · titulo, plantilla de origen y huella de cada ejecucion (2026-11-10).
-- Aditiva e idempotente.
--
-- reej_titulo: el nombre que muestra el centro de descargas. Es una foto al crear la ejecucion:
--   el nombre de la plantilla, o el reporte con su filtro principal (zonal, si no departamento, si
--   no «Todas las zonas»). Renombrar o quitar la plantilla no cambia el historial.
-- reej_plantilla_id: de que plantilla salio, si salio de una.
-- reej_huella: SHA-256 de la configuracion (tipo, fechas, departamento, zonal, formulario, columnas
--   en orden y formato). Con ella se avisa «Ya tiene este reporte listo». Las filas anteriores
--   quedan sin huella y nunca cuentan como duplicado.

ALTER TABLE "t_reporte_ejecucion"
  ADD COLUMN IF NOT EXISTS "reej_titulo" VARCHAR(150) NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS "reej_plantilla_id" INTEGER,
  ADD COLUMN IF NOT EXISTS "reej_huella" CHAR(64);

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_ejecucion_plantilla') THEN
    ALTER TABLE "t_reporte_ejecucion"
      ADD CONSTRAINT "fk_ejecucion_plantilla" FOREIGN KEY ("reej_plantilla_id")
      REFERENCES "t_reporte_plantilla" ("repl_id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

-- El aviso de duplicado solo mira las listas de cada persona.
CREATE INDEX IF NOT EXISTS "idx_ejecucion_huella_lista"
  ON "t_reporte_ejecucion" ("usua_id", "reej_huella") WHERE "reej_estado" = 'LISTO';

-- Titulo de las filas que ya existen, con el mismo criterio que tituloDeEjecucion.
UPDATE "t_reporte_ejecucion" e
SET "reej_titulo" =
  (CASE e."reej_tipo"
     WHEN 'OPERATIVOS' THEN 'Operativos'
     WHEN 'PERSONAL'   THEN 'Personal y carga'
     WHEN 'TRANSPORTE' THEN 'Transporte'
     ELSE 'Zonas' END)
  || ' · ' ||
  COALESCE(
    (SELECT z."zona_nombre" FROM "t_zonal" z
      WHERE z."zona_id" = NULLIF(e."reej_filtros"->>'zonaId', '')::INTEGER),
    CASE e."reej_filtros"->>'departamento'
      WHEN 'DMIP_OPERATIVOS'   THEN 'DMIP Operativos'
      WHEN 'DMIP_INSPECCIONES' THEN 'DMIP Inspecciones'
      WHEN 'DMIT_INSTRUCTOR'   THEN 'DMIT Instrucción'
    END,
    'Todas las zonas')
WHERE e."reej_titulo" = '';
