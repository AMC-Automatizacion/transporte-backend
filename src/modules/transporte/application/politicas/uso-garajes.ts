/**
 * Microservicio: transporte
 * Módulo: Transporte DAF
 * Feature: Flota y garajes
 * Archivo: uso-garajes.ts
 * Responsabilidad: «Uso reciente» y «X de N hoy» de cada garaje a partir de los destinos.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-24
 *
 * USO RECIENTE: el destino más reciente de cada vehículo en el garaje dentro de la ventana
 *   (hoy − VENTANA_USO_DIAS hasta mañana), del más nuevo al más viejo. Mañana es «programado».
 * OCUPADOS HOY: vehículos distintos con destino en el garaje HOY. Ni ayer ni mañana cuentan.
 *
 * ES PURA: recibe los destinos y el día.
 */

/** Días hacia atrás que mira «Uso reciente» (docs/PLAN-flota-garajes-prototipo.md, B6). */
export const VENTANA_USO_DIAS = 45;

export const MS_DIA = 86_400_000;

export interface UsoDeGaraje {
  vehiculoId: number;
  placa: string;
  ultimaFecha: Date;
}

export function usosRecientes(
  destinos: readonly {
    ubicacionId: number;
    vehiculoId: number;
    placa: string;
    fecha: Date;
  }[],
  hoy: Date,
): { usos: Map<number, UsoDeGaraje[]>; ocupadosHoy: Map<number, number> } {
  const ultimo = new Map<string, UsoDeGaraje & { ubicacionId: number }>();
  const hoyUno = new Map<number, Set<number>>();
  for (const d of destinos) {
    const clave = `${d.ubicacionId}:${d.vehiculoId}`;
    const previo = ultimo.get(clave);
    if (!previo || d.fecha > previo.ultimaFecha) {
      ultimo.set(clave, {
        ubicacionId: d.ubicacionId,
        vehiculoId: d.vehiculoId,
        placa: d.placa,
        ultimaFecha: d.fecha,
      });
    }
    if (d.fecha.getTime() === hoy.getTime()) {
      const set = hoyUno.get(d.ubicacionId) ?? new Set<number>();
      set.add(d.vehiculoId);
      hoyUno.set(d.ubicacionId, set);
    }
  }

  const usos = new Map<number, UsoDeGaraje[]>();
  for (const { ubicacionId, ...uso } of ultimo.values()) {
    const lista = usos.get(ubicacionId) ?? [];
    lista.push(uso);
    usos.set(ubicacionId, lista);
  }
  for (const lista of usos.values()) {
    lista.sort(
      (a, b) =>
        b.ultimaFecha.getTime() - a.ultimaFecha.getTime() ||
        a.placa.localeCompare(b.placa),
    );
  }
  const ocupadosHoy = new Map(
    [...hoyUno].map(([id, set]) => [id, set.size] as const),
  );
  return { usos, ocupadosHoy };
}
