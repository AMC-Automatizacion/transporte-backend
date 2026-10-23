-- ═══════════════════════════════════════════════════════════════════════════════
-- Microservicio: transporte · Módulo: Cuadro de Colores · Feature: Ventanas y parámetros
-- Migración: 20261024090000_parametros_siembra_y_mensajes_ventana (2026-10-24).
--
-- 1. VALOR DE SIEMBRA. `para_valor_siembra` guarda el valor con que la migración que creó cada
--    clave la sembró. La pantalla lo compara con el valor vigente para marcar «Modificado» y
--    ofrecer «Restaurar». Una clave sin siembra conocida (creada a mano) queda en NULL: no lleva
--    ni marca ni restaurar. Un parámetro nuevo lo trae en su propio INSERT.
--
-- 2. MENSAJES DE LAS VENTANAS. Los textos de DMIP, DMIT y DAF se quedaron con horas escritas a
--    mano (18H25, 18H28) que ya no son las de la ventana; `20261007171000` solo las informó. Se
--    reemplazan por el mensaje sugerido con {apertura} / {cierre}, el mismo que ofrece la
--    pantalla (`mensajeSugerido` del frontend). Solo se tocan las ventanas con restricción cuyo
--    mensaje aún tiene una hora fija; cada cambio deja su fila en t_auditoria (usuario 0).
--
-- ADITIVA E IDEMPOTENTE: la columna se agrega una vez, la siembra solo llena NULL y un mensaje
-- con marcadores ya no tiene horas fijas, así que repetirla no cambia nada ni deja traza.
-- ═══════════════════════════════════════════════════════════════════════════════

BEGIN;

-- 1 · Valor de siembra.
ALTER TABLE public.t_parametro_politica
  ADD COLUMN IF NOT EXISTS para_valor_siembra VARCHAR(120) NULL;

WITH siembra (clave, valor) AS (
  VALUES
    -- 20260819210000 · los ocho originales (HORA_CIERRE_DEPARTAMENTAL ya no existe).
    ('JORNADA_MAXIMA_HORAS', '12'),
    ('TOPE_SALIDAS_PESADAS', '3'),
    ('PERIODO_COMPUTO_SALIDAS', 'MENSUAL'),
    ('HORA_LIMITE_CUADRO', '16:30'),
    ('FRANJA_NOCTURNA_INICIO', '20:00'),
    ('FRANJA_NOCTURNA_FIN', '05:00'),
    ('DIAS_DESCANSO_PATRULLA', '1'),
    -- Cobertura por turnos de Instrucción.
    ('HORA_TURNO_DIURNO_INICIO', '08:00'),
    ('HORA_TURNO_DIURNO_FIN', '16:30'),
    ('HORA_TURNO_NOCTURNO_INICIO', '17:30'),
    ('HORA_TURNO_NOCTURNO_FIN', '02:00'),
    ('COBERTURA_MAX_DIAS_SIN_DESCANSO', '0'),
    ('COBERTURA_PERMITE_NOCTURNO_A_DIURNO', 'SIN_CONFIGURAR'),
    -- Equidad y fatiga (PERIODO_EQUIDAD pasó a SEMANAL en 20260925120000, a pedido del negocio).
    ('PERIODO_EQUIDAD', 'SEMANAL'),
    ('FATIGA_UMBRAL_AMBAR', '6'),
    ('FATIGA_UMBRAL_ROJO', '10'),
    ('PESO_HORAS_DIA', '1'),
    ('PESO_SALIDAS_PESADAS', '2'),
    ('PESO_PATRULLA_RECIENTE', '3'),
    ('PESO_CARGA_PERIODO', '1'),
    ('EQUIDAD_MARGEN', '0.25'),
    -- Transporte DAF.
    ('INICIO_JORNADA_TRANSPORTE', '05:00'),
    ('DAF_DURACION_TRAMO_MIN', '30'),
    ('DAF_DURACION_DEJAR_MIN', '30'),
    ('DAF_DURACION_RETIRAR_MIN', '30'),
    ('DAF_MAX_JORNADA_HORAS', '14'),
    ('DAF_JORNADA_AVISO_HORAS', '12'),
    ('DAF_DESCANSO_MIN_HORAS', '9'),
    ('DAF_HUECO_MINIMO_MIN', '60'),
    ('MINUTOS_TOLERANCIA_FIN_CONDUCTOR', '30'),
    ('TRASLADO_MISMA_ZONA_MIN', '15'),
    ('TRASLADO_MISMO_SECTOR_MIN', '30'),
    ('TRASLADO_OTRO_SECTOR_MIN', '60'),
    ('COSTO_PENALIZACION_AVISO', '30'),
    ('COSTO_ACTIVAR_LIBRE', '120'),
    ('COSTO_ARRANQUE_LEJOS', '20'),
    ('HORA_TURNO_CONDUCTOR_DIA_INICIO', '06:00'),
    ('HORA_TURNO_CONDUCTOR_DIA_FIN', '18:00'),
    ('HORA_TURNO_CONDUCTOR_NOCHE_INICIO', '18:00'),
    ('HORA_TURNO_CONDUCTOR_NOCHE_FIN', '06:00'),
    ('HORA_TURNO_CONDUCTOR_ECU_NOCHE_INICIO', '20:00'),
    ('HORA_TURNO_CONDUCTOR_ECU_NOCHE_FIN', '05:00'),
    ('COMPARTIR_VENTANA_MIN', '30'),
    ('GUARDA_HORA_TARDE', '20:00'),
    ('DURACION_TAREA_TALLER_MIN', '60'),
    ('DAF_MIN_CONDUCTORES_DIA', 'SIN_CONFIGURAR'),
    ('DAF_MIN_CONDUCTORES_NOCHE', 'SIN_CONFIGURAR'),
    ('DAF_MAX_DIAS_SIN_LIBRE', '0'),
    ('DAF_PERMITE_NOCHE_A_DIA', 'SIN_CONFIGURAR'),
    ('DAF_DIAS_AVISO_VENCIMIENTO', '30'),
    ('DAF_KM_MAXIMO', '999999'),
    ('MIS_OPERATIVOS_RANGO_MAX_DIAS', '31')
)
UPDATE public.t_parametro_politica p
   SET para_valor_siembra = s.valor
  FROM siembra s
 WHERE p.para_clave = s.clave
   AND p.para_valor_siembra IS NULL;

-- 2 · Mensajes de las ventanas con una hora escrita a mano → mensaje sugerido con marcadores.
WITH pendientes AS (
  SELECT vcar_id,
         vcar_mensaje_cierre AS anterior,
         CASE WHEN vcar_rol = 'DAF'
           THEN 'La ventana de asignación de transporte va de {apertura} a {cierre}. Fuera de ese intervalo no se puede asignar conductor ni vehículo.'
           ELSE 'La ventana de carga de su departamento cerró a las {cierre}. Vuelve a abrirse mañana a las {apertura}.'
         END AS nuevo
    FROM public.t_ventana_carga
   WHERE vcar_tipo <> 'SIN_RESTRICCION'
     AND vcar_mensaje_cierre ~ '(^|[^0-9])([01]?[0-9]|2[0-3])[Hh:][0-5][0-9]([^0-9]|$)'
),
cambiados AS (
  UPDATE public.t_ventana_carga v
     SET vcar_mensaje_cierre = p.nuevo
    FROM pendientes p
   WHERE v.vcar_id = p.vcar_id
  RETURNING v.vcar_id
)
INSERT INTO public.t_auditoria (
  audi_entidad, audi_entidad_id, audi_accion, audi_campo, audi_valor_anterior, audi_valor_nuevo,
  audi_usuario, audi_rol, audi_correlacion
)
SELECT 't_ventana_carga', p.vcar_id, 'ACTUALIZAR', 'vcar_mensaje_cierre', p.anterior, p.nuevo,
       0, 'ADMINISTRADOR', 'migracion-20261024090000'
  FROM pendientes p
  JOIN cambiados c ON c.vcar_id = p.vcar_id;

COMMIT;
