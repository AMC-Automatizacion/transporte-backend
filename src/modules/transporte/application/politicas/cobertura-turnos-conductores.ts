/**
 * Microservicio: transporte
 * Módulo: Transporte DAF
 * Feature: Turnos de conductores
 * Archivo: cobertura-turnos-conductores.ts
 * Responsabilidad: Cuántas solicitudes de transporte hay cada día (los «requeridos» de la fila de
 *   cobertura).
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-24
 *
 * REQUERIDOS (docs/PLAN-turnos-conductores-prototipo.md, D4): una solicitud por REGISTRO que pide
 * vehículo a la DAF ese día —la misma regla de «Planificar el día»: `pideVehiculoDaf`, sin propios
 * medios ni formularios `NO_APLICA`—. Una patrulla 5/6 o un registro por zonas del 8 cuenta una vez.
 *
 * ES PURA.
 */

import { TurnoConductor } from '@prisma/client';

import { pideVehiculoDaf } from '../../../operativos/domain/tipo-transporte';

/** Los turnos que cuentan como «con turno»: los que la asignación ofrece. */
export const TURNOS_CON_SERVICIO: readonly TurnoConductor[] = [
  TurnoConductor.DIA,
  TurnoConductor.NOCHE,
  TurnoConductor.ECU_NOCHE,
  TurnoConductor.ADMINISTRATIVO,
];

export function solicitudesPorDia(
  operativos: readonly {
    id: number;
    fecha: string;
    esLote: boolean;
    grupoRegistro: string | null;
    tipoTransporte: string;
    estadoTransporte: string;
    formulario: { politicaVehiculo: string };
  }[],
): Record<string, number> {
  const vistos = new Set<string>();
  const porDia: Record<string, number> = {};
  for (const operativo of operativos) {
    if (
      !pideVehiculoDaf(
        operativo.tipoTransporte as Parameters<typeof pideVehiculoDaf>[0],
      )
    )
      continue;
    if (operativo.estadoTransporte === 'PROPIOS_MEDIOS') continue;
    if (operativo.formulario.politicaVehiculo === 'NO_APLICA') continue;
    const clave =
      operativo.esLote && operativo.grupoRegistro
        ? `${operativo.fecha}:r:${operativo.grupoRegistro}`
        : `${operativo.fecha}:o:${operativo.id}`;
    if (vistos.has(clave)) continue;
    vistos.add(clave);
    porDia[operativo.fecha] = (porDia[operativo.fecha] ?? 0) + 1;
  }
  return porDia;
}
