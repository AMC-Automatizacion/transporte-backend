/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Reportes · generador
 * Archivo: ejecucion-reporte.ts
 * Responsabilidad: Las reglas de una ejecución: qué se puede hacer en cada estado, el tope de la
 *                  descarga directa, la caducidad, el progreso y el tamaño estimado.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-10
 *
 * CINCO ESTADOS: EN_COLA → GENERANDO → LISTO → CADUCADO, o FALLIDO. Cancelar no agrega un estado:
 * queda FALLIDO con el motivo «Cancelado por el usuario.» y desde ahí se reintenta, como en la
 * referencia visual. «Reintentar» (desde FALLIDO) y «Volver a generar» (desde CADUCADO) devuelven
 * la MISMA fila a la cola con los mismos parámetros y periodo.
 */

import type { EstadoEjecucionReporte, FormatoReporte } from '@prisma/client';

import { ValidacionError } from '../../../../common/errors/errores-dominio';
import { ReporteNoListoError } from '../errores-reportes';

export const MOTIVO_CANCELADO = 'Cancelado por el usuario.';
export const MOTIVO_SIN_ACCESO = 'Ya no tiene acceso a este reporte.';
export const MOTIVO_INTERRUMPIDO =
  'Se interrumpió la generación. Puede reintentar.';
export const MOTIVO_GENERICO =
  'No se pudo generar el reporte. Puede reintentar.';

/** Intentos antes de dar por fallida una ejecución interrumpida por un reinicio. */
export const INTENTOS_MAXIMOS = 2;

export const ESTADOS_EN_CURSO: readonly EstadoEjecucionReporte[] = [
  'EN_COLA',
  'GENERANDO',
];

export const enCurso = (estado: EstadoEjecucionReporte): boolean =>
  ESTADOS_EN_CURSO.includes(estado);

/** Desde FALLIDO o CADUCADO: vuelve a la cola. */
export function exigirReintentable(estado: EstadoEjecucionReporte): void {
  if (estado !== 'FALLIDO' && estado !== 'CADUCADO') {
    throw new ReporteNoListoError(
      'Solo se reintenta un reporte fallido o caducado.',
    );
  }
}

/** Solo lo que está en cola o generándose se cancela. */
export function exigirCancelable(estado: EstadoEjecucionReporte): void {
  if (!enCurso(estado)) {
    throw new ReporteNoListoError(
      'Este reporte ya terminó: no se puede cancelar.',
    );
  }
}

/** «Descargar ahora» solo hasta el tope (31 días); más largo va a segundo plano. */
export function exigirDescargaDirecta(dias: number, maxDias: number): void {
  if (dias > maxDias) {
    throw new ValidacionError(
      `Para más de ${maxDias} días use «Generar en segundo plano».`,
      { dias, maxDias },
    );
  }
}

/** Cuándo caduca un archivo terminado. */
export const caducidadDe = (terminado: Date, dias: number): Date =>
  new Date(terminado.getTime() + dias * 24 * 60 * 60 * 1000);

/**
 * El progreso que se muestra: consultar llega al 30 %; escribir las filas, del 30 al 95 %; el
 * 100 % es al quedar guardado.
 */
export const PROGRESO_CONSULTADO = 30;
export const progresoDeEscritura = (fraccion: number): number =>
  Math.min(95, PROGRESO_CONSULTADO + Math.round(Math.max(0, fraccion) * 65));

/** Bytes aproximados por celda y fijos por archivo (membrete, estilos). Solo orienta. */
const POR_CELDA: Record<FormatoReporte, number> = {
  PDF: 90,
  XLSX: 70,
  CSV: 18,
};
const BASE: Record<FormatoReporte, number> = {
  PDF: 110_000,
  XLSX: 9_000,
  CSV: 200,
};

export const bytesEstimados = (
  formato: FormatoReporte,
  filas: number,
  columnas: number,
): number => BASE[formato] + filas * columnas * POR_CELDA[formato];
