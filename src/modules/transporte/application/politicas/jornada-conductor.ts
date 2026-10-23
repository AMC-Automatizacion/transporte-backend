/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Transporte DAF · jornada laboral del conductor
 * Archivo: jornada-conductor.ts
 * Responsabilidad: Llevar la jornada laboral de un conductor a la línea de tiempo del transporte.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-10-23
 *
 * LA JORNADA LABORAL REEMPLAZA AL TIPO DE CONTRATO (2026-10-23). Lo que era «nombramiento» —lunes a
 * viernes de 08H00 a 16H30— es hoy la jornada «Lunes a Viernes 8 horas» (08H00 a 16H00) más la
 * TOLERANCIA del conductor (`MINUTOS_TOLERANCIA_FIN_CONDUCTOR`, 30 min): el conductor llega hasta
 * las 16H30, como antes. Una jornada sin ventana (la 24/7) no tiene límite de hora.
 *
 * ES PURA: no lee la base ni los parámetros; los recibe.
 */

import type { JornadaLaboralValor } from '../../../talento-operativo/domain/jornada-laboral';
import { aHora, aMinutos, franjaDe, type Franja } from './linea-de-tiempo';

/** La jornada de un conductor, lista para evaluar sobre la línea de tiempo. */
export interface JornadaDelConductor {
  nombre: string;
  /** 1 = lunes … 7 = domingo. */
  dias: readonly number[];
  /** La ventana en minutos de la línea, CON la tolerancia; `null` = cualquier hora. */
  ventana: Franja | null;
  /** La jornada tal cual, para redactar el mensaje («de lunes a viernes de 08H00 a 16H30»). */
  valor: JornadaLaboralValor;
  /** Fin con la tolerancia, «16:30». `null` sin ventana. */
  finConTolerancia: string | null;
}

/**
 * La jornada del conductor sobre la línea de tiempo que empieza en `inicioJornada`, o `null` si no
 * tiene jornada asignada (entonces no se le asigna transporte).
 */
export function jornadaDelConductor(
  jornada: JornadaLaboralValor | null | undefined,
  inicioJornada: string,
  toleranciaFinMin: number,
): JornadaDelConductor | null {
  if (!jornada) return null;
  if (!jornada.horaInicio || !jornada.horaFin) {
    return {
      nombre: jornada.nombre,
      dias: jornada.dias,
      ventana: null,
      valor: jornada,
      finConTolerancia: null,
    };
  }
  const finConTolerancia = aHora(aMinutos(jornada.horaFin) + toleranciaFinMin);
  return {
    nombre: jornada.nombre,
    dias: jornada.dias,
    ventana: franjaDe(jornada.horaInicio, finConTolerancia, inicioJornada),
    valor: jornada,
    finConTolerancia,
  };
}

/** La jornada de un conductor en el día, con los parámetros del día (inicio y tolerancia). */
export function jornadaDelConductorEnDia(
  conductor: { jornadaLaboral: JornadaLaboralValor | null },
  parametros: { inicioJornada: string; toleranciaFinConductorMin: number },
): JornadaDelConductor | null {
  return jornadaDelConductor(
    conductor.jornadaLaboral,
    parametros.inicioJornada,
    parametros.toleranciaFinConductorMin,
  );
}
