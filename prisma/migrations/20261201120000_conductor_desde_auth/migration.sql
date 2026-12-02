-- Nuevo conductor desde Auth central (2026-12-01, plan docs/PLAN-conductor-desde-auth.md).
--   1. `cond_auth_id`: el usuario de Auth central del que se tomaron la cédula y el nombre. Nulo en
--      los conductores registrados a mano y en los anteriores a esta migración.
--   2. La DAF y el Administrador DAF consultan el directorio de Auth para dar de alta conductores:
--      reciben `personal:directorio:ver` (el Administrador general ya lo tenía).
-- Aditiva e idempotente.

ALTER TABLE "t_conductor" ADD COLUMN IF NOT EXISTS "cond_auth_id" INTEGER;

INSERT INTO "t_rol_permiso" ("rper_rol", "rper_permiso")
VALUES ('DAF', 'personal:directorio:ver'),
       ('ADMINISTRADOR_DAF', 'personal:directorio:ver')
ON CONFLICT DO NOTHING;
