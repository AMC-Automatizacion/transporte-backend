/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Formularios y catálogos
 * Archivo: configuracion-id.ts
 * Responsabilidad: Traducir la configuración del Id Operativo leída de la base al objeto del dominio.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-18
 *
 * Una sola traducción para los tres consumidores: el Id del alta (`FormulariosService`), los
 * catálogos del registro y la tabla de administración. Así los tres ven el mismo orden de tipos
 * y la misma regla.
 */

import type { FormularioConConfiguracionId } from '../infrastructure/formularios.repository';
import type { ConfiguracionIdOperativo } from '../domain/configuracion-id-operativo';

export function aConfiguracionId(
  fila: FormularioConConfiguracionId,
): ConfiguracionIdOperativo {
  return {
    modo: fila.modoIdOperativo,
    tipos: fila.tiposOperativo
      .map((tipo) => ({
        codigo: tipo.codigo,
        nombre: tipo.nombre,
        orden: tipo.orden,
        activo: tipo.activo,
      }))
      .sort((a, b) => a.orden - b.orden || a.codigo.localeCompare(b.codigo)),
    regla: fila.reglaTipo
      ? {
          criterio: fila.reglaTipo.criterio,
          institucionIds: fila.reglaTipo.instituciones
            .map((fila) => fila.institucionId)
            .sort((a, b) => a - b),
          tipoSiCumple: fila.reglaTipo.tipoSiCumple,
          tipoEnOtroCaso: fila.reglaTipo.tipoEnOtroCaso,
        }
      : null,
  };
}
