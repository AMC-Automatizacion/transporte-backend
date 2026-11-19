-- Microservicio: transporte · Modulo: Cuadro de Colores · Feature: Matriz de permisos
-- Migracion: 20261113120000_matriz_solo_direccion (2026-11-13)
-- Responsabilidad: Decision del negocio del 2026-11-13:
--   1. La Matriz Consolidada del Dia la ve solo la Direccion: se retira `matriz:ver` a los tres
--      Aprobadores (lo tenian desde 20261112101000, acotado a su departamento). Los Aprobadores
--      solo ven la Jornada del Dia. Ademas del permiso, `MatrizAccesoGuard` exige el rol DIRECTOR.
--   2. La Direccion ve la Jornada del Dia, los nueve formularios en lectura: recibe `jornada:ver`.
-- Idempotente.

DELETE FROM "t_rol_permiso"
 WHERE "rper_permiso" = 'matriz:ver'
   AND "rper_rol" IN ('APROBADOR_DMIP_OPERATIVOS', 'APROBADOR_DMIP_INSPECCIONES',
                      'APROBADOR_DMIT_INSTRUCCION', 'APROBADOR');

INSERT INTO "t_rol_permiso" ("rper_rol", "rper_permiso")
VALUES ('DIRECTOR', 'jornada:ver')
ON CONFLICT DO NOTHING;

-- Comprobacion: `matriz:ver` queda solo en la Direccion.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM "t_rol_permiso"
     WHERE "rper_permiso" = 'matriz:ver' AND "rper_rol" <> 'DIRECTOR'
  ) THEN
    RAISE NOTICE 'Atencion: matriz:ver sigue concedido a otro rol ademas de DIRECTOR (concedido a mano en Permisos por rol). MatrizAccesoGuard le responde 403 igual.';
  END IF;
END $$;
