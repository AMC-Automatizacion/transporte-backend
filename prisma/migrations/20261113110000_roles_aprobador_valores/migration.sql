-- Microservicio: transporte · Modulo: Cuadro de Colores · Feature: Aprobadores por departamento
-- Migracion: 20261113110000_roles_aprobador_valores (2026-11-13)
-- Responsabilidad: Anadir al enumerado de roles los tres Aprobadores, uno por departamento.
--
-- SOLO LOS VALORES, Y EN SU PROPIA MIGRACION, como `20261112100000_rol_aprobador`: `ALTER TYPE ...
-- ADD VALUE` no puede usarse en la misma transaccion que lo anade. El catalogo, los permisos y el
-- traspaso de las cuentas van en la siguiente, `20261113111000_roles_aprobador_por_departamento`.

ALTER TYPE public.e_rol_departamental ADD VALUE IF NOT EXISTS 'APROBADOR_DMIP_OPERATIVOS';
ALTER TYPE public.e_rol_departamental ADD VALUE IF NOT EXISTS 'APROBADOR_DMIP_INSPECCIONES';
ALTER TYPE public.e_rol_departamental ADD VALUE IF NOT EXISTS 'APROBADOR_DMIT_INSTRUCCION';
