-- Microservicio: transporte · Modulo: Cuadro de Colores · Feature: Reportes
-- Migracion: 20261109150000_reportes_permisos_y_rango (2026-11-09)
-- Responsabilidad: Abrir el modulo de REPORTES, de solo lectura.
--   1. Cuatro permisos atomicos, uno por reporte. Operativos, Personal y carga, y Zonas los tienen
--      la Direccion y los tres departamentales; Transporte, la Direccion y la DAF. El ALCANCE de los
--      datos no lo da el permiso: lo decide el servidor con t_formulario_rol (RN-48).
--   2. REPORTES_RANGO_MAX_DIAS: dias maximos por consulta (siembra 92, un trimestre).
-- Se cambian desde «Permisos por rol» y «Ventanas y parametros» sin desplegar.
-- Aditiva e idempotente: repetirla no cambia nada (ni pisa un valor ya editado).

INSERT INTO "t_permiso" ("perm_codigo","perm_modulo","perm_descripcion")
VALUES ('reportes:operativos', 'reportes', 'Consultar y exportar el reporte de operativos'),
       ('reportes:personal',   'reportes', 'Consultar y exportar el reporte de personal y carga'),
       ('reportes:transporte', 'reportes', 'Consultar y exportar el reporte de transporte'),
       ('reportes:zonas',      'reportes', 'Consultar y exportar el reporte de zonas')
ON CONFLICT DO NOTHING;

INSERT INTO "t_rol_permiso" ("rper_rol","rper_permiso")
SELECT r.rol::e_rol_departamental, p.permiso
  FROM (VALUES ('DIRECTOR'), ('DMIP_OPERATIVOS'), ('DMIP_INSPECCIONES'), ('DMIT_INSTRUCTOR')) AS r(rol)
 CROSS JOIN (VALUES ('reportes:operativos'), ('reportes:personal'), ('reportes:zonas')) AS p(permiso)
UNION ALL
SELECT r.rol::e_rol_departamental, 'reportes:transporte'
  FROM (VALUES ('DIRECTOR'), ('DAF')) AS r(rol)
ON CONFLICT DO NOTHING;

INSERT INTO "t_parametro_politica" (
  "para_clave","para_valor","para_tipo","para_descripcion","para_unidad","para_minimo","para_maximo",
  "para_valor_siembra"
)
VALUES (
  'REPORTES_RANGO_MAX_DIAS', '92', 'ENTERO',
  'Reportes. Máximo de días que se pueden consultar de una vez con el filtro Desde–Hasta (ambos inclusive).',
  'días', '1', '366', '92'
)
ON CONFLICT ("para_clave") DO NOTHING;
