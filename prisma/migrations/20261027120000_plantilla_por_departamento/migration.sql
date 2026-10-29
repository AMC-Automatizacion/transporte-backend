-- ═══════════════════════════════════════════════════════════════════════════════
-- Microservicio: transporte · Módulo: Cuadro de Colores · Feature: Órdenes de servicio
-- Migración: 20261027120000_plantilla_por_departamento (2026-10-27).
--
-- UN FORMATO DE ORDEN POR DEPARTAMENTO. Hasta hoy cada Director tenía su plantilla (2026-10-05).
-- Desde aquí hay tres, administradas por la Dirección: DMIT · Instrucción, DMIP · Unidad de
-- Operativos y DMIP · Inspecciones Técnicas y Generales. La orden de cada persona sale con el formato
-- del departamento de SU ÁREA (no del formulario).
--
-- 1. COLUMNA. `plor_departamento`, con un índice único parcial: uno por departamento.
-- 2. LOS TRES FORMATOS nacen como copia de la plantilla ACTUAL (decisión del usuario): la de un
--    Director actualizada más recientemente; si no hay ninguna, la base institucional o la global.
--    Cada uno con su versión 1 en el historial inmutable.
-- 3. BORRADORES (vigentes y sin número) pasan al formato de su departamento, como si se regeneraran
--    al guardar la plantilla. Las órdenes VIGENTES y REEMPLAZADAS no se tocan: siguen con su versión.
--
-- Aditiva e idempotente: no borra las plantillas por Director ni la base (quedan sin uso) y cada paso
-- se salta lo que ya está hecho.
-- ═══════════════════════════════════════════════════════════════════════════════
BEGIN;

ALTER TABLE t_plantilla_orden
  ADD COLUMN IF NOT EXISTS plor_departamento e_rol_departamental;

CREATE UNIQUE INDEX IF NOT EXISTS uq_plantilla_departamento
  ON t_plantilla_orden (plor_departamento) WHERE plor_departamento IS NOT NULL;

-- ── 2. Los tres formatos, copiados de la plantilla actual ──
INSERT INTO t_plantilla_orden (
  plor_clave, plor_apartados, plor_datos_generales, plor_departamento,
  plor_version, plor_es_base, plor_actualizado_en, plor_actualizado_por
)
SELECT 'departamento-' || lower(d.departamento::text),
       o.plor_apartados,
       o.plor_datos_generales,
       d.departamento,
       1,
       FALSE,
       CURRENT_TIMESTAMP,
       o.plor_actualizado_por
  FROM (VALUES
          ('DMIT_INSTRUCTOR'::e_rol_departamental),
          ('DMIP_OPERATIVOS'::e_rol_departamental),
          ('DMIP_INSPECCIONES'::e_rol_departamental)
       ) AS d(departamento)
 CROSS JOIN LATERAL (
   SELECT p.plor_apartados, p.plor_datos_generales, p.plor_actualizado_por
     FROM t_plantilla_orden p
    WHERE p.plor_departamento IS NULL
    ORDER BY (p.plor_director_id IS NOT NULL) DESC,
             p.plor_es_base DESC,
             p.plor_actualizado_en DESC,
             p.plor_id DESC
    LIMIT 1
 ) AS o
 WHERE NOT EXISTS (
   SELECT 1 FROM t_plantilla_orden x WHERE x.plor_departamento = d.departamento
 );

-- Su versión 1 en el historial.
INSERT INTO t_plantilla_orden_version (
  plor_id, plov_version, plov_apartados, plov_datos_generales, plov_creado_por
)
SELECT p.plor_id, p.plor_version, p.plor_apartados, p.plor_datos_generales, p.plor_actualizado_por
  FROM t_plantilla_orden p
 WHERE p.plor_departamento IS NOT NULL
   AND NOT EXISTS (
     SELECT 1 FROM t_plantilla_orden_version v
      WHERE v.plor_id = p.plor_id AND v.plov_version = p.plor_version
   );

-- ── 3. Los borradores, al formato del departamento de su persona ──
UPDATE t_orden_servicio o
   SET oser_plantilla_id      = p.plor_id,
       oser_plantilla_version = p.plor_version
  FROM t_funcionario f, t_plantilla_orden p
 WHERE f.func_id = o.func_id
   AND o.oser_vigente
   AND o.oser_numero_secuencial IS NULL
   AND p.plor_departamento = CASE f.func_area
         WHEN 'INSTRUCCION' THEN 'DMIT_INSTRUCTOR'::e_rol_departamental
         WHEN 'OPERATIVOS'  THEN 'DMIP_OPERATIVOS'::e_rol_departamental
         WHEN 'GENERAL'     THEN 'DMIP_INSPECCIONES'::e_rol_departamental
         WHEN 'TECNICO'     THEN 'DMIP_INSPECCIONES'::e_rol_departamental
       END
   AND NOT EXISTS (
     SELECT 1 FROM t_plantilla_orden actual
      WHERE actual.plor_id = o.oser_plantilla_id AND actual.plor_departamento IS NOT NULL
   );

COMMIT;
