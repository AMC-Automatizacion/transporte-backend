/**
 * App: Transporte
 * Módulo: Transporte (DAF)
 * Feature: Planificar el día · Vehículos de hoy
 * Archivo: conductor-del-dia.ts
 * Responsabilidad: Decidir si los pares vehículo ↔ conductor de una jornada valen, con el motivo
 *   escrito para el funcionario.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-12-02
 *
 * Plan `docs/PLAN-vehiculos-hoy-conductor.md`. El vehículo habitual solo sugiere; quién conduce cada
 * vehículo se decide por día al confirmar los que salen. Un par vale si:
 *   · el vehículo SALE ese día (por eso ya no está en taller ni de baja: lo valida la confirmación);
 *   · el conductor está activo, tiene turno publicado ese día (D, N, E o A: la regla única de oferta)
 *     y no está ausente;
 *   · el conductor no conduce otro vehículo ese día, y el vehículo no tiene dos conductores.
 * Lo que no vale es 409 `CONDUCTOR_DEL_DIA_INVALIDO`.
 */

/** Los turnos con servicio: los únicos días en que el conductor conduce (regla única de oferta). */
export const TURNOS_CON_SERVICIO: ReadonlySet<string> = new Set([
  'DIA',
  'NOCHE',
  'ECU_NOCHE',
  'ADMINISTRATIVO',
]);

export interface ParDelDia {
  vehiculoId: number;
  conductorId: number;
}

export interface DatosConductorDelDia {
  pares: readonly ParDelDia[];
  salen: ReadonlySet<number>;
  placaDe: ReadonlyMap<number, string>;
  /** Conductores activos: id → nombre. */
  conductores: ReadonlyMap<number, string>;
  /** Turno publicado de cada conductor ese día. */
  turnos: ReadonlyMap<number, string>;
  ausentes: ReadonlySet<number>;
}

/** `null` si todos los pares valen; si no, el primer motivo con su detalle. */
export const motivoConductorDelDia = (
  datos: DatosConductorDelDia,
): { mensaje: string; detalles: ParDelDia } | null => {
  const vehiculoDe = new Map<number, number>();
  const conductorDe = new Map<number, number>();
  for (const par of datos.pares) {
    const placa =
      datos.placaDe.get(par.vehiculoId) ?? `el vehículo ${par.vehiculoId}`;
    const nombre = datos.conductores.get(par.conductorId);
    if (!datos.salen.has(par.vehiculoId)) {
      return {
        mensaje: `${placa} no sale ese día: no se le asigna conductor.`,
        detalles: par,
      };
    }
    if (nombre === undefined) {
      return {
        mensaje: `El conductor de ${placa} no existe o está dado de baja.`,
        detalles: par,
      };
    }
    if (datos.ausentes.has(par.conductorId)) {
      return {
        mensaje: `${nombre} está ausente ese día: no puede conducir ${placa}.`,
        detalles: par,
      };
    }
    const turno = datos.turnos.get(par.conductorId);
    if (turno === undefined || !TURNOS_CON_SERVICIO.has(turno)) {
      return {
        mensaje: `${nombre} no tiene turno publicado ese día: no puede conducir ${placa}.`,
        detalles: par,
      };
    }
    const otro = vehiculoDe.get(par.conductorId);
    if (otro !== undefined && otro !== par.vehiculoId) {
      return {
        mensaje: `${nombre} ya conduce ${datos.placaDe.get(otro) ?? 'otro vehículo'} ese día: un conductor, un vehículo.`,
        detalles: par,
      };
    }
    const otroConductor = conductorDe.get(par.vehiculoId);
    if (otroConductor !== undefined && otroConductor !== par.conductorId) {
      return {
        mensaje: `${placa} tiene dos conductores: elija uno.`,
        detalles: par,
      };
    }
    vehiculoDe.set(par.conductorId, par.vehiculoId);
    conductorDe.set(par.vehiculoId, par.conductorId);
  }
  return null;
};
