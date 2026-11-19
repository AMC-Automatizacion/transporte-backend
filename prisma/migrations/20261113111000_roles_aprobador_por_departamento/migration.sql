-- Microservicio: transporte · Modulo: Cuadro de Colores · Feature: Aprobadores por departamento
-- Migracion: 20261113111000_roles_aprobador_por_departamento (2026-11-13)
-- Responsabilidad: El Aprobador deja de ser un rol generico con un departamento aparte y pasan a
--   existir tres roles, cada uno con su departamento fijo:
--     APROBADOR_DMIP_OPERATIVOS   -> DMIP_OPERATIVOS
--     APROBADOR_DMIP_INSPECCIONES -> DMIP_INSPECCIONES
--     APROBADOR_DMIT_INSTRUCCION  -> DMIT_INSTRUCTOR
--   1. t_rol gana el tipo (OPERACION | APROBADOR) y el departamento que aprueba.
--   2. Los permisos del generico pasan a los tres y se le quitan.
--   3. Las cuentas (t_usuario_rol) y las correspondencias de Auth (t_rol_auth) con el generico y un
--      departamento pasan al rol especifico. Cada traspaso deja un aviso (RAISE NOTICE) y su fila en
--      t_auditoria (usuario 0, correlacion migracion-20261113111000).
--   4. Se borran usro_departamento y rola_departamento con sus CHECK.
--
-- EL GENERICO NO SE BORRA DEL ENUMERADO: PostgreSQL no lo admite sin recrear el tipo. Queda como
-- FUNCIONARIO: no asignable, sin permisos y nombrado solo para el historial de aprobaciones.
-- Idempotente: una segunda corrida no encuentra nada que traspasar.

-- 1. Catalogo ----------------------------------------------------------------------------------
ALTER TABLE "t_rol" ADD COLUMN IF NOT EXISTS "rol_tipo" VARCHAR(20) NOT NULL DEFAULT 'OPERACION';
ALTER TABLE "t_rol" ADD COLUMN IF NOT EXISTS "rol_departamento" "e_rol_departamental";

ALTER TABLE "t_rol" DROP CONSTRAINT IF EXISTS "ck_rol_tipo";
ALTER TABLE "t_rol" ADD CONSTRAINT "ck_rol_tipo"
  CHECK ("rol_tipo" IN ('OPERACION', 'APROBADOR'));

-- El departamento va solo con un Aprobador, y es uno de los tres que llenan el cuadro. Un Aprobador
-- asignable lo lleva siempre (el generico retirado, no).
ALTER TABLE "t_rol" DROP CONSTRAINT IF EXISTS "ck_rol_departamento";
ALTER TABLE "t_rol" ADD CONSTRAINT "ck_rol_departamento"
  CHECK (("rol_departamento" IS NULL OR "rol_tipo" = 'APROBADOR')
     AND ("rol_departamento" IS NULL
          OR "rol_departamento" IN ('DMIP_OPERATIVOS', 'DMIP_INSPECCIONES', 'DMIT_INSTRUCTOR'))
     AND ("rol_tipo" <> 'APROBADOR' OR NOT "rol_asignable" OR "rol_departamento" IS NOT NULL));

INSERT INTO "t_rol" ("rol_codigo", "rol_nombre", "rol_orden", "rol_asignable", "rol_tipo", "rol_departamento")
VALUES
  ('APROBADOR_DMIP_OPERATIVOS', 'Aprobador · DMIP · Unidad de Operativos', 12, true, 'APROBADOR', 'DMIP_OPERATIVOS'),
  ('APROBADOR_DMIP_INSPECCIONES', 'Aprobador · DMIP · Inspecciones Técnicas y Generales', 13, true, 'APROBADOR', 'DMIP_INSPECCIONES'),
  ('APROBADOR_DMIT_INSTRUCCION', 'Aprobador · DMIT · Instrucción', 14, true, 'APROBADOR', 'DMIT_INSTRUCTOR')
ON CONFLICT ("rol_codigo") DO UPDATE
  SET "rol_nombre" = EXCLUDED."rol_nombre",
      "rol_tipo" = EXCLUDED."rol_tipo",
      "rol_departamento" = EXCLUDED."rol_departamento";

UPDATE "t_rol"
   SET "rol_nombre" = 'Aprobador (rol retirado)', "rol_asignable" = false, "rol_tipo" = 'APROBADOR'
 WHERE "rol_codigo" = 'APROBADOR';

-- 2. Permisos: los tres reciben los que tenga hoy el generico, y el generico se queda sin ninguno --
INSERT INTO "t_rol_permiso" ("rper_rol", "rper_permiso")
SELECT nuevo.rol::"e_rol_departamental", rp."rper_permiso"
  FROM "t_rol_permiso" rp
 CROSS JOIN (VALUES ('APROBADOR_DMIP_OPERATIVOS'), ('APROBADOR_DMIP_INSPECCIONES'),
                    ('APROBADOR_DMIT_INSTRUCCION')) AS nuevo(rol)
 WHERE rp."rper_rol" = 'APROBADOR'
ON CONFLICT DO NOTHING;

-- Si el generico ya no tenia permisos (segunda corrida), los de la siembra.
INSERT INTO "t_rol_permiso" ("rper_rol", "rper_permiso")
SELECT nuevo.rol::"e_rol_departamental", p.permiso
  FROM (VALUES ('APROBADOR_DMIP_OPERATIVOS'), ('APROBADOR_DMIP_INSPECCIONES'),
               ('APROBADOR_DMIT_INSTRUCCION')) AS nuevo(rol)
 CROSS JOIN (VALUES ('jornada:ver'), ('jornada:aprobar'), ('matriz:ver')) AS p(permiso)
ON CONFLICT DO NOTHING;

DELETE FROM "t_rol_permiso" WHERE "rper_rol" = 'APROBADOR';

-- 3. Traspaso de cuentas y correspondencias, con su reporte ------------------------------------
DO $$
DECLARE
  fila record;
  nuevo text;
  cuentas integer := 0;
  correspondencias integer := 0;
  tiene_columna boolean;
BEGIN
  SELECT EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_name = 't_usuario_rol' AND column_name = 'usro_departamento'
  ) INTO tiene_columna;

  IF NOT tiene_columna THEN
    RAISE NOTICE 'Aprobadores por departamento: ya migrado, no hay nada que traspasar.';
    RETURN;
  END IF;

  FOR fila IN
    EXECUTE 'SELECT ur.usua_id, u.usua_nombre, ur.usro_departamento::text AS departamento
               FROM t_usuario_rol ur JOIN t_usuario u USING (usua_id)
              WHERE ur.usro_rol = ''APROBADOR''
              ORDER BY ur.usua_id'
  LOOP
    nuevo := CASE fila.departamento
      WHEN 'DMIP_OPERATIVOS' THEN 'APROBADOR_DMIP_OPERATIVOS'
      WHEN 'DMIP_INSPECCIONES' THEN 'APROBADOR_DMIP_INSPECCIONES'
      WHEN 'DMIT_INSTRUCTOR' THEN 'APROBADOR_DMIT_INSTRUCCION'
    END;
    IF nuevo IS NULL THEN
      RAISE EXCEPTION 'La cuenta % (%) tiene el rol Aprobador sin un departamento valido (%).',
        fila.usua_id, fila.usua_nombre, fila.departamento;
    END IF;

    INSERT INTO t_usuario_rol (usua_id, usro_rol)
    VALUES (fila.usua_id, nuevo::e_rol_departamental)
    ON CONFLICT DO NOTHING;
    DELETE FROM t_usuario_rol WHERE usua_id = fila.usua_id AND usro_rol = 'APROBADOR';

    INSERT INTO t_auditoria (
      audi_entidad, audi_entidad_id, audi_accion, audi_campo, audi_valor_anterior, audi_valor_nuevo,
      audi_usuario, audi_rol, audi_correlacion
    ) VALUES (
      't_usuario_rol', fila.usua_id, 'ACTUALIZAR', 'usro_rol',
      'APROBADOR + ' || fila.departamento, nuevo,
      0, 'ADMINISTRADOR', 'migracion-20261113111000'
    );

    cuentas := cuentas + 1;
    RAISE NOTICE 'Cuenta % (%): Aprobador + % -> %', fila.usua_id, fila.usua_nombre,
      fila.departamento, nuevo;
  END LOOP;

  FOR fila IN
    EXECUTE 'SELECT rola_id_auth, rola_nombre_auth, rola_departamento::text AS departamento
               FROM t_rol_auth
              WHERE rola_rol = ''APROBADOR''
              ORDER BY rola_id_auth'
  LOOP
    nuevo := CASE fila.departamento
      WHEN 'DMIP_OPERATIVOS' THEN 'APROBADOR_DMIP_OPERATIVOS'
      WHEN 'DMIP_INSPECCIONES' THEN 'APROBADOR_DMIP_INSPECCIONES'
      WHEN 'DMIT_INSTRUCTOR' THEN 'APROBADOR_DMIT_INSTRUCCION'
    END;
    IF nuevo IS NULL THEN
      RAISE EXCEPTION 'La correspondencia % (%) apunta al Aprobador sin un departamento valido (%).',
        fila.rola_id_auth, fila.rola_nombre_auth, fila.departamento;
    END IF;

    EXECUTE 'UPDATE t_rol_auth
                SET rola_rol = $1::e_rol_departamental, rola_departamento = NULL,
                    rola_actualizado_en = now()
              WHERE rola_id_auth = $2'
      USING nuevo, fila.rola_id_auth;

    INSERT INTO t_auditoria (
      audi_entidad, audi_entidad_id, audi_accion, audi_campo, audi_valor_anterior, audi_valor_nuevo,
      audi_usuario, audi_rol, audi_correlacion
    ) VALUES (
      't_rol_auth', fila.rola_id_auth, 'ACTUALIZAR', 'rola_rol',
      'APROBADOR + ' || fila.departamento, nuevo,
      0, 'ADMINISTRADOR', 'migracion-20261113111000'
    );

    correspondencias := correspondencias + 1;
    RAISE NOTICE 'Correspondencia % (%): Aprobador + % -> %', fila.rola_id_auth,
      fila.rola_nombre_auth, fila.departamento, nuevo;
  END LOOP;

  RAISE NOTICE 'Aprobadores por departamento: % cuentas y % correspondencias traspasadas.',
    cuentas, correspondencias;
END $$;

-- 4. Fuera el departamento aparte ----------------------------------------------------------------
ALTER TABLE "t_usuario_rol" DROP CONSTRAINT IF EXISTS "ck_usuario_rol_departamento";
ALTER TABLE "t_usuario_rol" DROP COLUMN IF EXISTS "usro_departamento";
ALTER TABLE "t_rol_auth" DROP CONSTRAINT IF EXISTS "ck_rol_auth_departamento";
ALTER TABLE "t_rol_auth" DROP COLUMN IF EXISTS "rola_departamento";

-- Comprobacion: nadie conserva el generico.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM t_usuario_rol WHERE usro_rol = 'APROBADOR')
     OR EXISTS (SELECT 1 FROM t_rol_auth WHERE rola_rol = 'APROBADOR') THEN
    RAISE EXCEPTION 'Quedan cuentas o correspondencias con el Aprobador generico.';
  END IF;
END $$;
