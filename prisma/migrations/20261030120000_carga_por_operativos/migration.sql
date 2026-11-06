-- ═══════════════════════════════════════════════════════════════════════════════
-- CARGA DEL PERSONAL POR OPERATIVOS DE LA SEMANA, 2026-10-30.
--
-- 1 · Parámetros nuevos. La etiqueta Carga Baja/Media/Alta del PERSONAL deja de salir del índice de
--     horas (cuyos umbrales FATIGA_UMBRAL_* son de escala diaria) y se mide por OPERATIVOS del
--     período de equidad: desde CARGA_OP_MEDIA es Media, desde CARGA_OP_ALTA es Alta. El índice de
--     horas sigue igual para los conductores de la DAF y para desempatar. Se editan en «Ventanas y
--     parámetros» (regla 2). ENTERO con rango [1, 50], que ck_parametro_rango verifica.
--
-- 2 · Historial de cuadros reabiertos. t_historial_jornada se escribe al CERRAR un cuadro; desde hoy
--     se borra al REABRIRLO (CuadroDiarioService.reabrir) y se reescribe al volver a cerrarlo. Aquí se
--     limpian las filas que ya quedaron de cuadros que hoy NO están cerrados (contaban, p. ej., una
--     salida de sábado que aún no ocurrió o las horas de un operativo retirado). Cada fila borrada
--     deja su traza en t_auditoria (usuario 0, correlación migracion-20261030120000).
--
-- IDEMPOTENTE: ON CONFLICT DO NOTHING en los parámetros; la segunda corrida no encuentra historial
-- de cuadros abiertos que borrar, así que no deja traza.
-- ═══════════════════════════════════════════════════════════════════════════════

BEGIN;

-- 1 · Parámetros.
INSERT INTO public.t_parametro_politica
  (para_clave, para_valor, para_valor_siembra, para_tipo, para_descripcion, para_unidad, para_minimo, para_maximo, para_modificado_por, para_modificado_en)
VALUES
  ('CARGA_OP_MEDIA', '2', '2', 'ENTERO', 'Carga del personal. Desde cuántos operativos en el período de equidad (la semana) la persona se muestra con «Carga Media».', 'operativos', '1', '50', NULL, now()),
  ('CARGA_OP_ALTA', '3', '3', 'ENTERO', 'Carga del personal. Desde cuántos operativos en el período de equidad (la semana) la persona se muestra con «Carga Alta»; al agregarla se pide confirmación y no se le marca «Sugerido».', 'operativos', '1', '50', NULL, now())
ON CONFLICT DO NOTHING;

-- 2 · Historial de cuadros que no están cerrados (o sin cuadro).
WITH borradas AS (
  DELETE FROM public.t_historial_jornada h
   WHERE NOT EXISTS (
           SELECT 1
             FROM public.t_cuadro_diario c
            WHERE c.cuad_fecha = h.hist_fecha
              AND c.cuad_estado = 'CERRADO'
         )
  RETURNING h.hist_id, h.func_id, h.hist_fecha
)
INSERT INTO public.t_auditoria (
  audi_entidad, audi_entidad_id, audi_accion, audi_campo, audi_valor_anterior, audi_valor_nuevo,
  audi_usuario, audi_rol, audi_correlacion
)
SELECT 't_historial_jornada', b.hist_id, 'ELIMINAR', 'hist_fecha',
       to_char(b.hist_fecha, 'YYYY-MM-DD') || ' · func_id ' || b.func_id, NULL,
       0, 'ADMINISTRADOR', 'migracion-20261030120000'
  FROM borradas b;

COMMIT;
