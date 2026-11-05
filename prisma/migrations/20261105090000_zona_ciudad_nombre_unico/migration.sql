-- ═══════════════════════════════════════════════════════════════════════════════
-- ZONAS DE LA CIUDAD ADMINISTRABLES, 2026-11-05.
--
-- `t_zonal` vuelve a administrarse desde la aplicación («Zonas de la ciudad»): el administrador
-- crea, renombra, cambia el sector y desactiva zonas sin migraciones. El servicio ya compara el
-- nombre sin tildes ni mayúsculas (`ZonasCiudadService`); este índice deja el blindaje también en
-- la base, para que dos peticiones simultáneas no creen dos «Matriz».
--
-- Sin tildes no se puede indexar sin la extensión `unaccent`, que no está instalada: el índice
-- compara en minúsculas y sin espacios sobrantes, y las tildes las cubre el servicio.
--
-- IDEMPOTENTE. Si ya hubiera dos nombres iguales, se detiene con un mensaje en vez de fallar a
-- medias: hay que renombrar uno a mano antes de reintentar.
-- ═══════════════════════════════════════════════════════════════════════════════

DO $$
DECLARE
  repetidos TEXT;
BEGIN
  SELECT string_agg(nombre, ', ')
    INTO repetidos
    FROM (
      SELECT lower(btrim(zona_nombre)) AS nombre
        FROM public.t_zonal
       GROUP BY 1
      HAVING count(*) > 1
    ) AS r;

  IF repetidos IS NOT NULL THEN
    RAISE EXCEPTION 'Hay zonas de la ciudad con el mismo nombre (%). Renombre una antes de aplicar esta migración.', repetidos;
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS uq_zonal_nombre
  ON public.t_zonal (lower(btrim(zona_nombre)));
