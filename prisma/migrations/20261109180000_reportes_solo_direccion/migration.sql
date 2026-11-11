-- Microservicio: transporte · Modulo: Cuadro de Colores · Feature: Reportes
-- Migracion: 20261109180000_reportes_solo_direccion (2026-11-09)
-- Responsabilidad: Decision del negocio: POR AHORA la reporteria es SOLO de la Direccion.
--   1. Los cuatro permisos de reportes quedan otorgados a DIRECTOR (se aseguran por si faltaran).
--   2. Se retiran de DMIP_OPERATIVOS, DMIP_INSPECCIONES, DMIT_INSTRUCTOR y DAF, que los recibieron
--      en la migracion 20261109150000.
-- Se pueden volver a conceder desde «Permisos por rol» sin desplegar: esta migracion corre una sola
-- vez y no pisa lo que se otorgue despues. El ALCANCE para otro rol ya esta preparado en el servidor
-- (los formularios que escribe o aporta, FormulariosService.obtenerPermitidos).
-- Idempotente: repetirla no cambia nada.

INSERT INTO "t_permiso" ("perm_codigo","perm_modulo","perm_descripcion")
VALUES ('reportes:operativos', 'reportes', 'Consultar y exportar el reporte de operativos'),
       ('reportes:personal',   'reportes', 'Consultar y exportar el reporte de personal y carga'),
       ('reportes:transporte', 'reportes', 'Consultar y exportar el reporte de transporte'),
       ('reportes:zonas',      'reportes', 'Consultar y exportar el reporte de zonas')
ON CONFLICT DO NOTHING;

INSERT INTO "t_rol_permiso" ("rper_rol","rper_permiso")
SELECT 'DIRECTOR'::e_rol_departamental, p.permiso
  FROM (VALUES ('reportes:operativos'), ('reportes:personal'), ('reportes:transporte'), ('reportes:zonas')) AS p(permiso)
ON CONFLICT DO NOTHING;

DELETE FROM "t_rol_permiso"
 WHERE "rper_permiso" IN ('reportes:operativos', 'reportes:personal', 'reportes:transporte', 'reportes:zonas')
   AND "rper_rol" IN ('DMIP_OPERATIVOS', 'DMIP_INSPECCIONES', 'DMIT_INSTRUCTOR', 'DAF');
