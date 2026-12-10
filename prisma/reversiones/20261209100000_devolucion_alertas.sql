-- Reversión de 20261209100000_devolucion_alertas: quita la lista estructurada de alertas de la
-- devolución. El motivo numerado sigue en jobs_texto.
ALTER TABLE t_jornada_observacion DROP COLUMN IF EXISTS jobs_alertas;
