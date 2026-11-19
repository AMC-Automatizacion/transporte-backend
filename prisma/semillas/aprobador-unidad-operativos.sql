-- Microservicio: transporte · Modulo: Cuadro de Colores · Feature: Aprobacion de la Jornada del Dia
-- Semilla: aprobador-unidad-operativos.sql (2026-11-12; rol por departamento desde el 2026-11-13)
-- Responsabilidad: Dar de alta a Pablo Osorio como Aprobador · DMIP · Unidad de Operativos.
--
-- NO ES UNA MIGRACION: necesita el usuario de Auth central de la persona, que no se escribe en el
-- repositorio. El ingreso empareja la cuenta por `usua_identificador_ad` (el usuario de Auth) y
-- sin el no hay como entrar. Se corre una vez por ambiente, despues de las migraciones (la
-- 20261113111000 crea el rol APROBADOR_DMIP_OPERATIVOS):
--
--   psql "$DATABASE_URL" -v usuario_auth='<usuario de Auth>' -v correo='<correo institucional>' \
--        -f prisma/semillas/aprobador-unidad-operativos.sql
--
-- Idempotente: si la cuenta ya existe, solo asegura el rol. El departamento va en el rol: no hay
-- columna aparte. Tambien se puede hacer desde «Cuentas del cuadro» (casilla «Aprobador · DMIP ·
-- Unidad de Operativos»).

\set ON_ERROR_STOP on

INSERT INTO "t_usuario" ("usua_correo", "usua_nombre", "usua_identificador_ad", "usua_activo")
VALUES (:'correo', 'Osorio Pablo', :'usuario_auth', true)
ON CONFLICT ("usua_identificador_ad") DO UPDATE SET "usua_activo" = true;

INSERT INTO "t_usuario_rol" ("usua_id", "usro_rol")
SELECT "usua_id", 'APROBADOR_DMIP_OPERATIVOS'
  FROM "t_usuario" WHERE "usua_identificador_ad" = :'usuario_auth'
ON CONFLICT ("usua_id", "usro_rol") DO NOTHING;
