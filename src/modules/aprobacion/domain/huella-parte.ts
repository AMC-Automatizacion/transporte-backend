/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Aprobación por persona
 * Archivo: huella-parte.ts
 * Responsabilidad: La huella de lo que el Aprobador aprobó de una asignación, para saber si la
 *   parte sigue aprobada o volvió a pendiente por una edición posterior.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-19
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 * EDITAR VUELVE A PENDIENTE SOLO LO QUE SE EDITÓ (decisión del 2026-11-19).
 *
 * La huella de una asignación junta tres cosas:
 *   · los DATOS COMUNES del operativo: horario, punto, zonales, tipo de control, instituciones,
 *     tipo de transporte y macrooperativo. Cambiar uno cambia la huella de TODAS sus personas:
 *     vuelve a pendiente para todos los departamentos;
 *   · la PERSONA: quién es y su turno propio;
 *   · el PERSONAL DE SU DEPARTAMENTO en el registro: agregar o quitar a alguien del mismo
 *     departamento reabre esa parte y no la del otro.
 *
 * Cuando el turno de una persona estira la ventana del operativo, cambia el horario común y se
 * reabre todo (decisión 2 del plan). El conductor y la placa que pone la DAF NO entran: asignar
 * transporte no reabre aprobaciones.
 *
 * Una parte APROBADA cuya huella ya no coincide se lee como PENDIENTE. Pura (salvo el SHA-256 de
 * Node): la usan la Jornada, la Matriz, el cierre y la reconciliación del estado.
 * ═══════════════════════════════════════════════════════════════════════════════
 */

import { createHash } from 'node:crypto';

/** Los datos comunes del operativo que entran en la huella. */
export interface ComunesDelOperativo {
  horaInicio: string;
  horaFin: string;
  puntoEncuentroId: number | null;
  puntoLibre: string | null;
  tipoControlId: number | null;
  tipoLibre: string | null;
  tipoTransporte: string;
  esMacrooperativo: boolean;
  /** Opcionales: una lectura que no los trae cuenta como sin ninguno (vacío). */
  zonales?: readonly { zonalId: number }[];
  instituciones?: readonly { institucionId: number }[];
  tiposControl?: readonly { tipoId: number }[];
}

/** La persona y su turno propio. */
export interface PersonaDeLaHuella {
  funcionarioId: number;
  horaInicio: string | null;
  horaFin: string | null;
}

const ordenados = (valores: readonly number[]): number[] =>
  [...valores].sort((a, b) => a - b);

/**
 * La huella de una asignación.
 *
 * @param mismoDepartamento los `funcionarioId` del registro que son del mismo departamento.
 */
export function huellaDeParte(
  operativo: ComunesDelOperativo,
  persona: PersonaDeLaHuella,
  mismoDepartamento: readonly number[],
): string {
  const contenido = JSON.stringify({
    h: [operativo.horaInicio, operativo.horaFin],
    p: [operativo.puntoEncuentroId, operativo.puntoLibre?.trim() ?? null],
    t: [
      operativo.tipoControlId,
      operativo.tipoLibre?.trim() ?? null,
      ordenados((operativo.tiposControl ?? []).map((fila) => fila.tipoId)),
    ],
    z: ordenados((operativo.zonales ?? []).map((fila) => fila.zonalId)),
    i: ordenados(
      (operativo.instituciones ?? []).map((fila) => fila.institucionId),
    ),
    tr: [operativo.tipoTransporte, operativo.esMacrooperativo],
    yo: [persona.funcionarioId, persona.horaInicio, persona.horaFin],
    dep: ordenados([...new Set(mismoDepartamento)]),
  });
  return createHash('sha256').update(contenido).digest('hex');
}

/**
 * ¿La parte guardada sigue vigente? Sin huella (las que creó la migración del 2026-11-19) cuenta
 * como vigente: la reconciliación le pone la de ese momento.
 */
export function parteVigente(
  guardada: { huella: string | null } | null,
  actual: string,
): boolean {
  return (
    guardada !== null &&
    (guardada.huella === null || guardada.huella === actual)
  );
}
