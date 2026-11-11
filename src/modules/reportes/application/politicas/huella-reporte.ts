/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Reportes · generador
 * Archivo: huella-reporte.ts
 * Responsabilidad: La huella de la configuración de un reporte (para avisar «Ya tiene este reporte
 *                  listo») y el título con que se muestra en el centro de descargas.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-10
 *
 * HUELLA: SHA-256 de un JSON canónico con tipo, fechas ABSOLUTAS, departamento, zonal, formulario,
 * columnas EN SU ORDEN y formato. «Esta semana» y sus dos fechas escritas a mano dan la misma
 * huella; cambiar el orden de las columnas da otra (el archivo es otro).
 *
 * TÍTULO: el nombre de la plantilla si salió de una; si no, el reporte y su filtro principal: la
 * zonal; si no hay, el departamento; si no hay, «Todas las zonas». El periodo NO va: tiene su
 * columna en el centro.
 */

import { createHash } from 'node:crypto';

import type { FormatoExportacion } from '../generador-reportes.service';
import type { Departamento, TipoReporte } from './alcance-reporte';
import { NOMBRE_DEPARTAMENTO } from './documento-reporte';

/** Lo que distingue un reporte de otro. */
export interface ConfiguracionReporte {
  tipo: TipoReporte;
  formato: FormatoExportacion;
  /** Claves del catálogo, en el orden del archivo. */
  columnas: readonly string[];
  desde: string;
  hasta: string;
  departamento?: Departamento | null;
  formularioId?: number | null;
  zonaId?: number | null;
}

export const huellaDe = (c: ConfiguracionReporte): string =>
  createHash('sha256')
    .update(
      JSON.stringify([
        c.tipo,
        c.desde,
        c.hasta,
        c.departamento ?? null,
        c.zonaId ?? null,
        c.formularioId ?? null,
        [...c.columnas],
        c.formato,
      ]),
    )
    .digest('hex');

export const NOMBRE_CORTO_REPORTE: Record<TipoReporte, string> = {
  operativos: 'Operativos',
  personal: 'Personal y carga',
  transporte: 'Transporte',
  zonas: 'Zonas',
};

export const TODAS_LAS_ZONAS = 'Todas las zonas';

/** El título de una ejecución. Máximo 150 caracteres (la columna). */
export function tituloDeEjecucion(datos: {
  tipo: TipoReporte;
  plantilla?: string | null;
  zona?: string | null;
  departamento?: Departamento | null;
}): string {
  const filtro =
    datos.zona?.trim() ||
    (datos.departamento ? NOMBRE_DEPARTAMENTO[datos.departamento] : '') ||
    TODAS_LAS_ZONAS;
  const titulo =
    datos.plantilla?.trim() ||
    `${NOMBRE_CORTO_REPORTE[datos.tipo]} · ${filtro}`;
  return titulo.slice(0, 150);
}
