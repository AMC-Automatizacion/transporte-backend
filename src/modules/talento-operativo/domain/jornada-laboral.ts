/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Jornada laboral
 * Archivo: jornada-laboral.ts
 * Responsabilidad: Decidir si una jornada laboral admite un día y un horario, y nombrarla.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-10-23
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 * LA JORNADA LABORAL REEMPLAZA AL TIPO DE CONTRATO (2026-10-23, decisión del negocio).
 *
 * Antes, «nombramiento» significaba «de lunes a viernes de 08H00 a 16H00» y «ocasional», «sin
 * restricción». Ahora cada persona y cada conductor tienen una JORNADA de un catálogo: unos DÍAS
 * (1 = lunes … 7 = domingo) y una VENTANA opcional. Sin ventana, cualquier hora de esos días: así
 * es la 24/7. Las reglas de descanso, el cruce de horarios y las ausencias NO viven aquí y siguen
 * igual para todas las jornadas.
 *
 * SIN JORNADA NO SE CONVOCA: el negocio decidió que nadie quede convocable por omisión.
 *
 * ES PURA y la usan las dos políticas: la del personal (`descanso-personal.policy.ts`) y la del
 * conductor (`asignacion-conductor.policy.ts`), cada una con su forma de medir el horario.
 * ═══════════════════════════════════════════════════════════════════════════════
 */

/** Lo que las reglas necesitan de una jornada. */
export interface JornadaLaboralValor {
  nombre: string;
  /** 1 = lunes … 7 = domingo. */
  dias: readonly number[];
  /** Ventana HH:MM; las dos nulas = sin horario. */
  horaInicio: string | null;
  horaFin: string | null;
}

/** Por qué una jornada no admite la asignación. */
export type MotivoJornada =
  | 'SIN_JORNADA'
  | 'DIA_FUERA_DE_JORNADA'
  | 'FUERA_DE_HORARIO';

const NOMBRES_DIA = [
  'lunes',
  'martes',
  'miércoles',
  'jueves',
  'viernes',
  'sábado',
  'domingo',
] as const;

/** El día ISO (1 = lunes … 7 = domingo) de una fecha de calendario, leída en UTC como las demás. */
export function diaIsoDe(fecha: Date): number {
  const dia = fecha.getUTCDay();
  return dia === 0 ? 7 : dia;
}

/** El nombre del día ISO: 6 → «sábado». */
export const nombreDia = (diaIso: number): string =>
  NOMBRES_DIA[diaIso - 1] ?? '';

/** La ventana de la jornada, o `null` si no tiene horario. */
export function ventanaDe(
  jornada: JornadaLaboralValor,
): { inicio: string; fin: string } | null {
  return jornada.horaInicio && jornada.horaFin
    ? { inicio: jornada.horaInicio, fin: jornada.horaFin }
    : null;
}

/**
 * Si la jornada admite ese día y ese horario.
 *
 * `cabeEnVentana` lo decide quien llama, porque el personal y el conductor miden el horario de
 * forma distinta (rango HH:MM del operativo frente a tramos de la línea de tiempo). Solo se le
 * pregunta si la jornada tiene ventana.
 */
export function admiteJornada(
  jornada: JornadaLaboralValor | null | undefined,
  diaIso: number,
  cabeEnVentana: (ventana: { inicio: string; fin: string }) => boolean,
): MotivoJornada | null {
  if (!jornada) return 'SIN_JORNADA';
  if (!jornada.dias.includes(diaIso)) return 'DIA_FUERA_DE_JORNADA';
  const ventana = ventanaDe(jornada);
  if (ventana && !cabeEnVentana(ventana)) return 'FUERA_DE_HORARIO';
  return null;
}

/** `08:00` → `08H00`, la forma institucional. */
const institucional = (hora: string): string => hora.replace(':', 'H');

/** Los días en palabras: «lunes a viernes», «lunes a domingo», «lunes, miércoles y viernes». */
export function textoDias(dias: readonly number[]): string {
  const ordenados = [...new Set(dias)].sort((a, b) => a - b);
  if (ordenados.length === 0) return '';
  const seguidos = ordenados.every(
    (dia, i) => i === 0 || dia === ordenados[i - 1] + 1,
  );
  if (seguidos && ordenados.length > 2) {
    return `${nombreDia(ordenados[0])} a ${nombreDia(ordenados[ordenados.length - 1])}`;
  }
  const nombres = ordenados.map(nombreDia);
  return nombres.length === 1
    ? nombres[0]
    : `${nombres.slice(0, -1).join(', ')} y ${nombres[nombres.length - 1]}`;
}

/**
 * La jornada en una frase, para los mensajes: «de lunes a viernes de 08H00 a 16H00», o «de lunes a
 * domingo, a cualquier hora» si no tiene horario. `finAlternativo` deja al conductor decir su fin
 * con la tolerancia (16H30).
 */
export function textoJornada(
  jornada: JornadaLaboralValor,
  finAlternativo?: string,
): string {
  const ventana = ventanaDe(jornada);
  const dias = textoDias(jornada.dias);
  return ventana
    ? `de ${dias} de ${institucional(ventana.inicio)} a ${institucional(finAlternativo ?? ventana.fin)}`
    : `de ${dias}, a cualquier hora`;
}
