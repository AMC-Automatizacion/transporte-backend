/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Flota · mantenimiento
 * Archivo: semana-mantenimiento.ts
 * Responsabilidad: Componer la vista semanal de vehículos parados por mantenimiento.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-10-06
 *
 * Siete días desde `desde`. Cada día de cada vehículo muestra el estado de la cita que lo cubre
 * (PROGRAMADO si la cita aún no lo declara —las paradas anteriores a la Fase 5 no lo tenían—,
 * EN_TALLER o LISTO) con su motivo; un día sin cita, `null`. Si dos citas se pisan, gana la que
 * empezó después (la más reciente). Pura.
 */

export type EstadoDiaTaller = 'PROGRAMADO' | 'EN_TALLER' | 'LISTO';

export interface CitaTaller {
  vehiculoId: number | null;
  desde: Date;
  hasta: Date;
  estadoMantenimiento: string | null;
  motivo: string | null;
}

export interface SemanaDeVehiculo {
  vehiculoId: number;
  placa: string;
  dias: { fecha: string; estado: EstadoDiaTaller | null; motivo?: string }[];
}

const DIA_MS = 24 * 60 * 60 * 1000;
const iso = (fecha: Date): string => fecha.toISOString().slice(0, 10);

/** Los siete días (AAAA-MM-DD) desde `desde`. */
export function diasDeSemana(desde: Date): string[] {
  return Array.from({ length: 7 }, (_, i) =>
    iso(new Date(desde.getTime() + i * DIA_MS)),
  );
}

export function componerSemana(
  desde: Date,
  vehiculos: readonly { id: number; placa: string }[],
  citas: readonly CitaTaller[],
): SemanaDeVehiculo[] {
  const dias = diasDeSemana(desde);
  return vehiculos.map((vehiculo) => {
    const propias = citas.filter((c) => c.vehiculoId === vehiculo.id);
    return {
      vehiculoId: vehiculo.id,
      placa: vehiculo.placa,
      dias: dias.map((fecha) => {
        const cubre = propias
          .filter((c) => iso(c.desde) <= fecha && iso(c.hasta) >= fecha)
          .sort((a, b) => b.desde.getTime() - a.desde.getTime())[0];
        if (!cubre) return { fecha, estado: null };
        const estado = (cubre.estadoMantenimiento ??
          'PROGRAMADO') as EstadoDiaTaller;
        return cubre.motivo
          ? { fecha, estado, motivo: cubre.motivo }
          : { fecha, estado };
      }),
    };
  });
}
