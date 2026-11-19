/**
 * Microservicio: transporte
 * Módulo: Común
 * Feature: Tareas diarias
 * Archivo: proxima-corrida.ts
 * Responsabilidad: Decir cuánto falta para la próxima corrida diaria de una tarea a una hora de Quito.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-19
 *
 * Salió de `caducidad-reportes.service.ts` (2026-11-10) para que la use también la retención de
 * avisos de la campana. Sin `@nestjs/schedule`: quien la usa programa un `setTimeout` hasta la
 * próxima corrida y luego cada 24 h. Quito no cambia de hora en el año, así que no se desfasa.
 */

/** 24 horas en milisegundos. */
export const UN_DIA_MS = 24 * 60 * 60 * 1000;
/** Quito: UTC−5 todo el año. */
const DESFASE_QUITO_MS = -5 * 60 * 60 * 1000;

/** Milisegundos desde `ahora` hasta la próxima `hora`:00 de Quito. */
export function hastaLaProximaCorrida(ahora: Date, hora: number): number {
  const enQuito = new Date(ahora.getTime() + DESFASE_QUITO_MS);
  const objetivo = new Date(enQuito);
  objetivo.setUTCHours(hora, 0, 0, 0);
  if (objetivo.getTime() <= enQuito.getTime()) {
    objetivo.setUTCDate(objetivo.getUTCDate() + 1);
  }
  return objetivo.getTime() - enQuito.getTime();
}
