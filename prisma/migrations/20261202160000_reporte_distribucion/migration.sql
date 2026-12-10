-- Reporte «Distribución personal - vehicular» (2026-12-02, plan docs/PLAN-reporte-distribucion.md).
--   1. t_nota_distribucion: las notas libres y las citas de taller que el planificador agrega a la
--      jornada; salen en el reporte del día.
--   2. Parámetros de la DAF que imprime el reporte: el supervisor (nombre y placa) y los horarios de
--      día y de noche. Se editan en «Ventanas y parámetros» (prefijo DAF_: Administrador DAF).
-- Aditiva e idempotente.

CREATE TABLE IF NOT EXISTS "t_nota_distribucion" (
  "nodi_id"             SERIAL PRIMARY KEY,
  "nodi_fecha"          DATE NOT NULL,
  "nodi_tipo"           VARCHAR(10) NOT NULL,
  "nodi_conductor"      VARCHAR(160),
  "nodi_placa"          VARCHAR(12),
  "nodi_detalle"        VARCHAR(300) NOT NULL,
  "nodi_registrado_por" INTEGER NOT NULL,
  "nodi_registrado_en"  TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ck_nota_distribucion_tipo" CHECK ("nodi_tipo" IN ('NOTA', 'CITA'))
);

CREATE INDEX IF NOT EXISTS "idx_nota_distribucion_fecha" ON "t_nota_distribucion" ("nodi_fecha");

INSERT INTO public.t_parametro_politica (
  para_clave, para_valor, para_tipo, para_descripcion, para_unidad, para_minimo, para_maximo,
  para_valor_siembra
)
VALUES
  ('DAF_REPORTE_SUPERVISOR', 'SIN_CONFIGURAR', 'TEXTO',
   'Reporte de distribución. Supervisor (uno o varios nombres) o SIN_CONFIGURAR.',
   NULL, NULL, NULL, 'SIN_CONFIGURAR'),
  ('DAF_REPORTE_SUPERVISOR_PLACA', 'SIN_CONFIGURAR', 'TEXTO',
   'Reporte de distribución. Placa del vehículo del supervisor (AAA-9999) o SIN_CONFIGURAR.',
   NULL, NULL, NULL, 'SIN_CONFIGURAR'),
  ('DAF_REPORTE_HORARIO_DIA', '08H00 - 16H30', 'TEXTO',
   'Reporte de distribución. Horario del turno día, tal como se imprime.',
   NULL, NULL, NULL, '08H00 - 16H30'),
  ('DAF_REPORTE_HORARIO_NOCHE', '17H30 A 02H00', 'TEXTO',
   'Reporte de distribución. Horario del turno noche, tal como se imprime.',
   NULL, NULL, NULL, '17H30 A 02H00')
ON CONFLICT (para_clave) DO NOTHING;
