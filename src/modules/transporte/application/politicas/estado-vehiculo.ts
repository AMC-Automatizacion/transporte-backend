/**
 * App: Transporte
 * Módulo: Transporte (DAF)
 * Feature: Flota y Planificar el día · estado del vehículo en una fecha
 * Archivo: estado-vehiculo.ts
 * Responsabilidad: La regla ÚNICA de «¿el vehículo está en taller ese día?» que usan Flota (columna
 *   «Hoy» y KPI «En taller hoy») y «Vehículos de hoy» de Planificar el día.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-12-03
 *
 * Plan `docs/PLAN-vehiculos-hoy-rotacion.md`. Un vehículo tiene UN registro de taller: la parada
 * de mantenimiento de Flota (`t_disponibilidad`, estado MANTENIMIENTO). Está en taller en la
 * jornada D si desde ≤ D ≤ hasta y la cita no está LISTO (LISTO lo devolvió a circulación). Si dos
 * paradas cubren D, manda la que termina más tarde. Uno dado de baja es DE_BAJA aunque tenga
 * paradas. Pura.
 */

/** Una parada de taller tal como sale de la base. */
export interface ParadaDeTaller {
  id: number;
  vehiculoId: number | null;
  desde: Date;
  hasta: Date;
  motivo: string | null;
  estadoMantenimiento: string | null;
}

/** La parada que deja el vehículo en taller, en AAAA-MM-DD. */
export interface PeriodoDeTaller {
  id: number;
  desde: string;
  hasta: string;
  motivo: string | null;
}

export type EstadoVehiculo =
  | { estado: 'DE_BAJA' }
  | { estado: 'EN_TALLER'; taller: PeriodoDeTaller }
  | { estado: 'DISPONIBLE' };

const iso = (fecha: Date): string => fecha.toISOString().slice(0, 10);

/** La parada que cubre `fecha` para el vehículo (la que termina más tarde), o `null`. */
export function paradaQueCubre(
  vehiculoId: number,
  paradas: readonly ParadaDeTaller[],
  fecha: Date,
): PeriodoDeTaller | null {
  const dia = iso(fecha);
  const cubre = paradas
    .filter(
      (p) =>
        p.vehiculoId === vehiculoId &&
        p.estadoMantenimiento !== 'LISTO' &&
        iso(p.desde) <= dia &&
        iso(p.hasta) >= dia,
    )
    .sort((a, b) => b.hasta.getTime() - a.hasta.getTime() || a.id - b.id)[0];
  return cubre
    ? {
        id: cubre.id,
        desde: iso(cubre.desde),
        hasta: iso(cubre.hasta),
        motivo: cubre.motivo,
      }
    : null;
}

/** El estado del vehículo en `fecha`: DE_BAJA, EN_TALLER (con su periodo) o DISPONIBLE. */
export function estadoVehiculo(
  vehiculo: { id: number; activo: boolean },
  paradas: readonly ParadaDeTaller[],
  fecha: Date,
): EstadoVehiculo {
  if (!vehiculo.activo) return { estado: 'DE_BAJA' };
  const taller = paradaQueCubre(vehiculo.id, paradas, fecha);
  return taller ? { estado: 'EN_TALLER', taller } : { estado: 'DISPONIBLE' };
}

/** Los vehículos en taller en `fecha`, con su periodo. */
export function periodosEnTaller(
  paradas: readonly ParadaDeTaller[],
  fecha: Date,
): Map<number, PeriodoDeTaller> {
  const resultado = new Map<number, PeriodoDeTaller>();
  const ids = new Set(
    paradas.map((p) => p.vehiculoId).filter((id): id is number => id !== null),
  );
  for (const id of ids) {
    const taller = paradaQueCubre(id, paradas, fecha);
    if (taller) resultado.set(id, taller);
  }
  return resultado;
}

/**
 * El uso de cada vehículo en los 7 días anteriores a la jornada: los días distintos en que salió
 * (con tramos asignados o con conductor del día). Ordena la rotación: el menos usado primero.
 */
export function usoSemanal(
  fecha: Date,
  salidas: readonly { vehiculoId: number | null; fecha: Date }[],
): Map<number, number> {
  const fin = iso(fecha);
  const inicio = iso(new Date(fecha.getTime() - 7 * 24 * 60 * 60 * 1000));
  const dias = new Map<number, Set<string>>();
  for (const s of salidas) {
    if (s.vehiculoId === null) continue;
    const dia = iso(s.fecha);
    if (dia < inicio || dia >= fin) continue;
    const propios = dias.get(s.vehiculoId) ?? new Set<string>();
    propios.add(dia);
    dias.set(s.vehiculoId, propios);
  }
  return new Map([...dias].map(([id, set]) => [id, set.size]));
}
