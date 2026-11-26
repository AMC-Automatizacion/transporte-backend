-- Microservicio: transporte · Modulo: Cuadro de Colores · Feature: Roles de Auth central
-- Migracion: 20261113100000_roles_auth_prefijo (2026-11-13)
-- Responsabilidad: El prefijo con que se reconocen en Auth los roles de Transporte se llama
--   ROLES_AUTH_PREFIJO (antes AUTH_PREFIJO_ROLES). Conserva el valor si ya se habia cambiado.
-- Idempotente.

UPDATE "t_parametro_politica"
SET "para_clave" = 'ROLES_AUTH_PREFIJO'
WHERE "para_clave" = 'AUTH_PREFIJO_ROLES'
  AND NOT EXISTS (
    SELECT 1 FROM "t_parametro_politica" WHERE "para_clave" = 'ROLES_AUTH_PREFIJO'
  );

INSERT INTO "t_parametro_politica" (
  "para_clave", "para_valor", "para_tipo", "para_descripcion", "para_valor_siembra"
)
VALUES (
  'ROLES_AUTH_PREFIJO', 'Transporte - ', 'TEXTO',
  'Roles de Auth central. Prefijo del nombre con que se reconocen los roles de Transporte en Auth al dar de alta una correspondencia.',
  'Transporte - '
)
ON CONFLICT ("para_clave") DO NOTHING;

DELETE FROM "t_parametro_politica" WHERE "para_clave" = 'AUTH_PREFIJO_ROLES';
