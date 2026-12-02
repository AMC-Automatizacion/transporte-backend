/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Identidad y acceso
 * Archivo: ventana-jornada.ts
 * Responsabilidad: La regla pura del cierre del registro POR JORNADA.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-12-01
 *
 * RN-56, corregida el 2026-12-01 (plan `docs/PLAN-ventana-por-jornada.md`). La ventana de carga de
 * un departamento era diaria: al llegar su hora de cierre bloqueaba el registro de TODAS las fechas.
 * Ahora cierra solo la jornada que corresponde:
 *
 *   cierre(D) = (D − 1 día) a la hora de cierre del departamento, en la zona de su ventana.
 *   Abierta si ahora < cierre(D); cerrada si ahora >= cierre(D).
 *
 * No hay hora de apertura: una fecha futura está abierta hasta su propio cierre, y el cierre de una
 * fecha no toca a las demás. La hora sale de `t_ventana_carga` (no se fija aquí). Es D − 1 de
 * calendario: la jornada del lunes cierra el domingo.
 */

import type { VentanaCarga } from '@prisma/client';

import { fechaIsoEnZona, horaEnZona } from '../../utilidades/marca-tiempo';

/** Lo que la regla necesita de la ventana del rol. */
export type VentanaDeCierre = Pick<
  VentanaCarga,
  'activo' | 'tipo' | 'horaCierre' | 'zonaHoraria'
>;

/** El estado del registro para la jornada de una fecha. */
export interface EstadoJornada {
  /** La fecha de la jornada, `AAAA-MM-DD`. */
  fecha: string;
  abierta: boolean;
  /** El instante del cierre; `null` si el departamento no tiene hora de cierre. */
  cierre: Date | null;
  /** El día del cierre (D − 1), `AAAA-MM-DD`; `null` sin hora de cierre. */
  fechaCierre: string | null;
  /** `HH:MM` del parámetro; `null` sin hora de cierre. */
  horaCierre: string | null;
  /** Redactado para el funcionario. */
  mensaje: string;
}

const MESES = [
  'enero',
  'febrero',
  'marzo',
  'abril',
  'mayo',
  'junio',
  'julio',
  'agosto',
  'septiembre',
  'octubre',
  'noviembre',
  'diciembre',
];

/** «2026-12-02» + 1 → «2026-12-03», en UTC para que la fecha de calendario no se desplace. */
export function sumarDias(fecha: string, dias: number): string {
  const [anio, mes, dia] = fecha.split('-').map(Number);
  return new Date(Date.UTC(anio, mes - 1, dia + dias))
    .toISOString()
    .slice(0, 10);
}

/** «2026-12-02» → «2 de diciembre». */
export function diaYMes(fecha: string): string {
  const [, mes, dia] = fecha.split('-').map(Number);
  return `${dia} de ${MESES[mes - 1]}`;
}

/** «13:46» → «1:46 PM» (12 h, como la dice la pantalla). */
export function comoHora12(hora: string): string {
  const [horas, minutos] = hora.split(':').map(Number);
  const sufijo = horas < 12 ? 'AM' : 'PM';
  return `${horas % 12 === 0 ? 12 : horas % 12}:${String(minutos).padStart(2, '0')} ${sufijo}`;
}

/** El instante en que el reloj de esa zona marca `fecha` a las `hora`. */
export function instanteEnZona(
  fecha: string,
  hora: string,
  zona: string,
): Date {
  const comoUtc = new Date(`${fecha}T${hora}:00Z`);
  // Lo que marca la zona en ese instante, leído otra vez como UTC: la diferencia es su desfase.
  const enZona = new Date(
    `${fechaIsoEnZona(comoUtc, zona)}T${horaEnZona(comoUtc, zona)}:00Z`,
  );
  return new Date(comoUtc.getTime() - (enZona.getTime() - comoUtc.getTime()));
}

/** La hora de cierre que rige, o `null` si la ventana no restringe (inactiva o sin hora). */
export function horaDeCierre(ventana: VentanaDeCierre | null): string | null {
  if (!ventana || !ventana.activo || ventana.tipo === 'SIN_RESTRICCION')
    return null;
  return ventana.horaCierre;
}

/** El estado de la jornada `fecha` en el momento `ahora`. */
export function estadoDeJornada(
  ventana: VentanaDeCierre | null,
  fecha: string,
  ahora: Date = new Date(),
): EstadoJornada {
  const hora = horaDeCierre(ventana);
  if (!ventana || hora === null) {
    return {
      fecha,
      abierta: true,
      cierre: null,
      fechaCierre: null,
      horaCierre: null,
      mensaje: 'El registro para esta jornada no tiene hora de cierre.',
    };
  }

  const fechaCierre = sumarDias(fecha, -1);
  const cierre = instanteEnZona(fechaCierre, hora, ventana.zonaHoraria);
  const abierta = ahora.getTime() < cierre.getTime();
  const cuando = `el ${diaYMes(fechaCierre)} a la ${comoHora12(hora)}`;

  return {
    fecha,
    abierta,
    cierre,
    fechaCierre,
    horaCierre: hora,
    mensaje: abierta
      ? `El registro para la jornada del ${diaYMes(fecha)} cierra ${cuando}.`
      : `La jornada del ${diaYMes(fecha)} cerró ${cuando}.`,
  };
}

/**
 * La primera jornada abierta desde mañana: mañana si todavía no cierra; si ya cerró, pasado mañana
 * (su cierre es mañana a la misma hora, que aún no llega).
 */
export function proximaJornadaAbierta(
  ventana: VentanaDeCierre | null,
  ahora: Date = new Date(),
): EstadoJornada {
  const zona = ventana?.zonaHoraria;
  let fecha = sumarDias(fechaIsoEnZona(ahora, zona), 1);
  let estado = estadoDeJornada(ventana, fecha, ahora);
  // Dos pasos bastan con una hora de cierre; el tope evita un bucle si la regla cambiara.
  for (let paso = 0; !estado.abierta && paso < 7; paso += 1) {
    fecha = sumarDias(fecha, 1);
    estado = estadoDeJornada(ventana, fecha, ahora);
  }
  return estado;
}
