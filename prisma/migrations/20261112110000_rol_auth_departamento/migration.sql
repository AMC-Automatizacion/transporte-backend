-- Microservicio: transporte · Modulo: Cuadro de Colores · Feature: Roles de Auth central
-- Migracion: 20261112110000_rol_auth_departamento (2026-11-12)
-- Responsabilidad: La correspondencia con un rol de Auth lleva DEPARTAMENTO cuando el rol del
--   cuadro es APROBADOR (126 -> Aprobador · DMIP · Unidad de Operativos), y el prefijo con que se
--   reconocen los roles de Transporte en Auth queda como parametro.
-- Idempotente en lo que inserta.

ALTER TABLE "t_rol_auth" ADD COLUMN "rola_departamento" "e_rol_departamental";

-- El departamento va con APROBADOR y solo con el; y es uno de los tres que llenan el cuadro.
ALTER TABLE "t_rol_auth" ADD CONSTRAINT "ck_rol_auth_departamento"
  CHECK ((("rola_rol" = 'APROBADOR') = ("rola_departamento" IS NOT NULL))
     AND ("rola_departamento" IS NULL
          OR "rola_departamento" IN ('DMIP_OPERATIVOS', 'DMIP_INSPECCIONES', 'DMIT_INSTRUCTOR')));

INSERT INTO "t_parametro_politica" (
  "para_clave", "para_valor", "para_tipo", "para_descripcion", "para_valor_siembra"
)
VALUES (
  'AUTH_PREFIJO_ROLES', 'Transporte - ', 'TEXTO',
  'Roles de Auth central. Prefijo del nombre con que se reconocen los roles de Transporte en Auth al dar de alta una correspondencia.',
  'Transporte - '
)
ON CONFLICT ("para_clave") DO NOTHING;
