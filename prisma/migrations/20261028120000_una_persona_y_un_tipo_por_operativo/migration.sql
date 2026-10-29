-- UNA PERSONA Y UN TIPO DE PERSONAL POR OPERATIVO. 2026-10-28.
--
-- El formulario 8 (Inspecciones Técnicas y Generales) lleva UNA sola persona por operativo y UN
-- solo tipo de personal (Inspector General o Inspector Técnico). Se expresa con dos datos del
-- formulario, no con un `if` sobre su número:
--   · `form_max_personas`: tope de personas por operativo. NULL = sin tope (los demás).
--   · `form_elegir_una_area`: el registro elige primero el tipo de personal y todas las personas
--     deben ser de esa misma área.
ALTER TABLE "t_formulario"
  ADD COLUMN "form_max_personas" SMALLINT,
  ADD COLUMN "form_elegir_una_area" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "t_formulario"
  ADD CONSTRAINT "ck_formulario_max_personas"
  CHECK ("form_max_personas" IS NULL OR "form_max_personas" >= 1);

UPDATE "t_formulario"
   SET "form_max_personas" = 1,
       "form_elegir_una_area" = true
 WHERE "form_numero" = 8;
