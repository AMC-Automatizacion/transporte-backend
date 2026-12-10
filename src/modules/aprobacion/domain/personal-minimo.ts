/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Aprobación de la Jornada del Día
 * Archivo: personal-minimo.ts
 * Responsabilidad: Decir qué operativos de la jornada no tienen ninguna persona asignada, para que
 *   su Aprobador no los apruebe así.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-12-08
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 * PARA APROBAR, CADA OPERATIVO CON AL MENOS UNA PERSONA (decisión del negocio, 2026-12-08).
 *
 * Desde el 2026-12-04 un operativo de un solo código se registra sin personal y se completa
 * después. La Unidad de Operativos pidió que su Aprobador no apruebe la jornada mientras alguno de
 * SUS formularios (hoy del 1 al 4) siga sin nadie: cuenta cualquier persona, de cualquier área (en
 * el 4, de Operativos o de Instrucción). El aporte de Instrucción del 4 sigue con su propia regla
 * (`aporte-faltante.ts`).
 *
 * DESDE EL 2026-12-10 TAMPOCO SE ENVÍA: quien llena no envía ni reenvía la jornada con un operativo
 * sin nadie (el mismo conjunto: un aporte ajeno que falta en un operativo que ya tiene a alguien no
 * cuenta aquí).
 *
 * «POR EL MOMENTO», SOLO LA UNIDAD DE OPERATIVOS: por eso es un conjunto de departamentos, no un
 * número de formulario. Los formularios son los que el departamento posee (`form_rol_dueno`).
 * Sumar otro departamento es agregarlo a `DEPARTAMENTOS_CON_PERSONAL_MINIMO`.
 *
 * Cuenta REGISTROS, no códigos: un registro agrupado (`esLoteDeRegistro`) tiene personal si alguno
 * de sus códigos lo tiene. Pura.
 * ═══════════════════════════════════════════════════════════════════════════════
 */

import type { RolDepartamental } from '@prisma/client';

import { esLoteDeRegistro } from '../../operativos/domain/registro-operativo';

/** Los departamentos cuyo Aprobador exige al menos una persona en cada operativo de sus formularios. */
export const DEPARTAMENTOS_CON_PERSONAL_MINIMO: ReadonlySet<RolDepartamental> =
  new Set<RolDepartamental>(['DMIP_OPERATIVOS']);

/** Un operativo de la jornada, con cuántas personas tiene asignadas. */
export interface CandidatoPersonalMinimo {
  identificador: string;
  grupoRegistro: string;
  origenId: number | null;
  formulario: { variosPorPersona: boolean; rolDueno: RolDepartamental };
  personas: number;
}

/** Lo que pinta la barra de aprobación y lo que propone el modal de «Devolver». */
export interface SinPersonalVista {
  /** La observación, lista para devolver la jornada con ella. */
  texto: string;
  /** Los identificadores de los operativos sin personal (uno por registro, el primero). */
  operativos: string[];
}

/**
 * Los operativos de los formularios de `departamento` sin ninguna persona, o `null` si el
 * departamento no exige el mínimo o si todos tienen a alguien.
 */
export function sinPersonalDe(
  candidatos: readonly CandidatoPersonalMinimo[],
  departamento: RolDepartamental,
): SinPersonalVista | null {
  if (!DEPARTAMENTOS_CON_PERSONAL_MINIMO.has(departamento)) return null;

  const registros = new Map<string, { primero: string; personas: number }>();
  for (const operativo of candidatos) {
    if (operativo.formulario.rolDueno !== departamento) continue;
    const clave = esLoteDeRegistro(operativo)
      ? operativo.grupoRegistro
      : `operativo:${operativo.identificador}`;
    const actual = registros.get(clave);
    if (actual) actual.personas += operativo.personas;
    else
      registros.set(clave, {
        primero: operativo.identificador,
        personas: operativo.personas,
      });
  }

  const sinNadie = [...registros.values()]
    .filter((registro) => registro.personas === 0)
    .map((registro) => registro.primero);
  if (sinNadie.length === 0) return null;

  const lista = sinNadie.join(', ');
  const texto =
    sinNadie.length === 1
      ? `El operativo ${lista} no tiene personal asignado.`
      : `${sinNadie.length} operativos no tienen personal asignado: ${lista}.`;
  return { texto, operativos: sinNadie };
}

/** El motivo del 409: no se aprueba hasta que cada operativo tenga al menos una persona. */
export function motivoNoAprobarSinPersonal(aviso: SinPersonalVista): string {
  return `${aviso.texto} No se puede aprobar: cada operativo debe tener al menos una persona. Devuelva la jornada o asígnela.`;
}

/** El motivo del 409 al enviar: no se envía hasta que cada operativo tenga al menos una persona. */
export function motivoNoEnviarSinPersonal(aviso: SinPersonalVista): string {
  return `${aviso.texto} No se puede enviar a aprobación: asigne al menos una persona a cada operativo.`;
}
