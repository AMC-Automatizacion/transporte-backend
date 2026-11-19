-- Microservicio: transporte · Modulo: Cuadro de Colores · Feature: Aprobacion de la Jornada del Dia
-- Migracion: 20261112100000_rol_aprobador (2026-11-12)
-- Responsabilidad: Anadir el rol APROBADOR al enumerado de roles.
--
-- SOLO EL VALOR, Y EN SU PROPIA MIGRACION. `ALTER TYPE ... ADD VALUE` no puede usarse en la misma
-- transaccion que lo anade («unsafe use of new value of enum type»), y Prisma envuelve cada
-- migracion en una. Las tablas, el rol del catalogo y sus permisos van en la siguiente,
-- `20261112101000_jornada_aprobacion`. SI SE FUSIONAN LAS DOS, EL DESPLIEGUE FALLA.

ALTER TYPE public.e_rol_departamental ADD VALUE IF NOT EXISTS 'APROBADOR';
