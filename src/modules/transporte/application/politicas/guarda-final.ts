/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Transporte DAF · fin del día
 * Archivo: guarda-final.ts
 * Responsabilidad: Sugerir dónde queda cada vehículo al cerrar el día y quién lo toma mañana.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-10-06
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 * LA GUARDA FINAL DECIDE CÓMO EMPIEZA MAÑANA (reunión DAF). Si el vehículo queda en Calderón, lo
 * recoge un conductor del norte; si el conductor tiene parqueadero autorizado, se lo lleva y al día
 * siguiente repite vehículo.
 *
 * REGLAS (Art. 8 del Reglamento: el vehículo pernocta en un garaje autorizado o, con acta, en el
 * domicilio del conductor):
 *   · Si el último tramo termina TARDE (a partir de GUARDA_HORA_TARDE, parámetro):
 *       – con acta de parqueadero VIGENTE → su domicilio (el conductor no cruza la ciudad de noche);
 *       – sin acta → el garaje autorizado más cercano al SECTOR DE SU DOMICILIO.
 *   · Si termina temprano → el garaje autorizado más cercano a su ÚLTIMO PUNTO.
 *   «Más cercano» = menor traslado según la misma regla de `traslados.ts`; empate, por nombre.
 *
 * CONTINUIDAD: «mismo conductor y vehículo» si se lo lleva a casa o si mañana tiene turno; si no,
 * «mañana lo toma un conductor del sector X», con X el sector donde queda.
 *
 * ES PURA.
 * ═══════════════════════════════════════════════════════════════════════════════
 */

import {
  minutosTraslado,
  type Lugar,
  type ParametrosTraslado,
  type TablaTraslados,
} from './traslados';

export interface Garaje {
  ubicacionId: number;
  nombre: string;
  lugar: Lugar;
}

export interface VehiculoAlCierre {
  vehiculoId: number;
  placa: string;
  /** Fin del último tramo del día, en minutos de la línea de tiempo. */
  ultimoFin: number;
  /** Dónde terminó su último tramo. */
  ultimoPunto: Lugar | null;
  conductor: {
    id: number;
    nombre: string;
    sector: string | null;
    actaVigente: boolean;
  } | null;
  /** ¿El mismo conductor tiene turno (no libre) mañana? */
  conductorTrabajaManana: boolean;
}

export interface ParametrosGuarda {
  /** GUARDA_HORA_TARDE en minutos de la línea de tiempo. */
  horaTarde: number;
  tabla: TablaTraslados;
  traslado: ParametrosTraslado;
}

export interface GuardaSugerida {
  vehiculoId: number;
  placa: string;
  tipo: 'GARAJE' | 'DOMICILIO';
  ubicacionId: number | null;
  ubicacion: string | null;
  conductorId: number | null;
  tarde: boolean;
  motivo: string;
  continuidad: string;
}

/** El garaje autorizado más cercano a un lugar (o `null` si no hay garajes). */
export function garajeMasCercano(
  desde: Lugar | null,
  garajes: readonly Garaje[],
  parametros: ParametrosGuarda,
): Garaje | null {
  if (garajes.length === 0) return null;
  return [...garajes].sort(
    (a, b) =>
      minutosTraslado(desde, a.lugar, parametros.tabla, parametros.traslado) -
        minutosTraslado(
          desde,
          b.lugar,
          parametros.tabla,
          parametros.traslado,
        ) || a.nombre.localeCompare(b.nombre),
  )[0];
}

export function sugerirGuarda(
  vehiculo: VehiculoAlCierre,
  garajes: readonly Garaje[],
  parametros: ParametrosGuarda,
): GuardaSugerida {
  const tarde = vehiculo.ultimoFin >= parametros.horaTarde;
  const conductor = vehiculo.conductor;
  const base = {
    vehiculoId: vehiculo.vehiculoId,
    placa: vehiculo.placa,
    tarde,
  };

  if (tarde && conductor?.actaVigente) {
    return {
      ...base,
      tipo: 'DOMICILIO',
      ubicacionId: null,
      ubicacion: null,
      conductorId: conductor.id,
      motivo: `Termina tarde y ${conductor.nombre} tiene acta de parqueadero vigente: se lo lleva a su domicilio.`,
      continuidad: 'Mañana: mismo conductor y vehículo.',
    };
  }

  const desde: Lugar | null =
    tarde && conductor?.sector
      ? { zonalId: null, sector: conductor.sector }
      : vehiculo.ultimoPunto;
  const garaje = garajeMasCercano(desde, garajes, parametros);
  const motivo = tarde
    ? `Termina tarde: queda en el garaje autorizado más cercano al domicilio de ${conductor?.nombre ?? 'su conductor'}.`
    : 'Queda en el garaje autorizado más cercano a su último punto.';
  const continuidad = vehiculo.conductorTrabajaManana
    ? 'Mañana: mismo conductor y vehículo.'
    : `Mañana lo toma un conductor del sector ${garaje?.lugar.sector ?? 'donde queda'}.`;

  return {
    ...base,
    tipo: 'GARAJE',
    ubicacionId: garaje?.ubicacionId ?? null,
    ubicacion: garaje?.nombre ?? null,
    conductorId: conductor?.id ?? null,
    motivo: garaje
      ? motivo
      : 'No hay garajes autorizados registrados: indique dónde queda.',
    continuidad,
  };
}
