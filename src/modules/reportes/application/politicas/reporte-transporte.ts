/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Reportes
 * Archivo: reporte-transporte.ts
 * Responsabilidad: Componer el reporte de transporte: solicitudes del periodo y uso de cada vehículo.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-09
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 * UNA SOLICITUD POR REGISTRO, COMO EN «PLANIFICAR EL DÍA».
 *
 * La patrulla 5/6 y el registro por zonas del 8 piden UN vehículo (`esLoteDeRegistro`). Es
 * solicitud lo que pide vehículo a la DAF (`pideVehiculoDaf`) y no quedó en «Propios medios»;
 * asignada, la que tiene conductor y placa (estado ASIGNADO).
 *
 * UNA FILA POR PLACA (decisión del 2026-11-09). En un periodo de varios días:
 *   · traslados: los tramos de operativos del alcance que hizo esa placa;
 *   · jornada: la MÁS LARGA de un día, medida como el lapso del primer al último tramo (D8), con
 *     TODOS los tramos de la placa ese día (también las tareas), contra `DAF_MAX_JORNADA_HORAS`;
 *   · hojas: «X de Y». La hoja de ruta se emite por conductor y día; cuenta como emitida si la
 *     huella de los tramos de ese conductor ese día es la guardada (`estadoHojaRuta`).
 * ═══════════════════════════════════════════════════════════════════════════════
 *
 * ES UNA FUNCIÓN PURA: recibe registros, tramos y emisiones ya leídos.
 */

import {
  estadoHojaRuta,
  huellaDeTramos,
} from '../../../transporte/application/politicas/hoja-ruta-emision';
import { franjaDe } from '../../../transporte/application/politicas/linea-de-tiempo';
import type { Indicador, RegistroDelReporte } from './reporte-operativos';

/** Un tramo con conductor del periodo. */
export interface TramoDelReporte {
  id: number;
  fecha: string;
  tipo: string;
  horaInicio: string;
  horaFin: string;
  operativoId: number | null;
  conductorId: number;
  conductor: string;
  vehiculoId: number | null;
  placa: string | null;
  compartidoConTramoId: number | null;
}

export interface EmisionDelReporte {
  fecha: string;
  conductorId: number;
  huella: string;
}

export interface IndicadoresTransporte {
  solicitudes: Indicador;
  asignadas: Indicador;
  pendientes: Indicador;
  /** Registros que no piden vehículo a la DAF: propios medios u otra institución. */
  sinVehiculoDaf: Indicador;
}

export interface FilaPorVehiculo {
  placa: string;
  /** El conductor con más traslados en esa placa. */
  conductor: string;
  /** Cuántos conductores distintos la llevaron. */
  conductores: number;
  traslados: number;
  diasConSalida: number;
  /** La jornada más larga de un día, en horas con un decimal (D8). */
  horas: number;
  excedeJornada: boolean;
  hojasEmitidas: number;
  hojasTotal: number;
  hojaRuta: 'EMITIDA' | 'PENDIENTE';
}

export interface ReporteTransporte {
  indicadores: IndicadoresTransporte;
  /** Desglose de `sinVehiculoDaf`. */
  propiosMedios: number;
  otraInstitucion: number;
  maxJornadaHoras: number;
  porVehiculo: FilaPorVehiculo[];
}

const esSolicitud = (r: RegistroDelReporte): boolean =>
  r.pideVehiculo && !r.propiosMedios;

function cifras(registros: readonly RegistroDelReporte[]) {
  const solicitudes = registros.filter(esSolicitud);
  const asignadas = solicitudes.filter((r) => r.asignado).length;
  return {
    solicitudes: solicitudes.length,
    asignadas,
    pendientes: solicitudes.length - asignadas,
    sinVehiculoDaf: registros.filter((r) => !esSolicitud(r)).length,
  };
}

const unDecimal = (valor: number): number => Math.round(valor * 10) / 10;

/** El lapso del primer inicio al último fin de unos tramos de UN día, en minutos (D8). */
export function lapsoDelDia(
  tramos: readonly { horaInicio: string; horaFin: string }[],
  inicioJornada: string,
): number {
  if (tramos.length === 0) return 0;
  const franjas = tramos.map((t) =>
    franjaDe(t.horaInicio, t.horaFin, inicioJornada),
  );
  return (
    Math.max(...franjas.map((f) => f.fin)) -
    Math.min(...franjas.map((f) => f.inicio))
  );
}

function agrupar<T>(lista: readonly T[], clave: (x: T) => string) {
  const mapa = new Map<string, T[]>();
  for (const elemento of lista) {
    const k = clave(elemento);
    const grupo = mapa.get(k) ?? [];
    grupo.push(elemento);
    mapa.set(k, grupo);
  }
  return mapa;
}

export function componerReporteTransporte(entrada: {
  registros: readonly RegistroDelReporte[];
  registrosAnteriores: readonly RegistroDelReporte[];
  tramos: readonly TramoDelReporte[];
  emisiones: readonly EmisionDelReporte[];
  inicioJornada: string;
  maxJornadaHoras: number;
}): ReporteTransporte {
  const actual = cifras(entrada.registros);
  const previo = cifras(entrada.registrosAnteriores);

  // Los tramos son del representante del registro: basta con todos los códigos del alcance.
  const delAlcance = new Set(entrada.registros.flatMap((r) => r.operativoIds));
  const porConductorYDia = agrupar(
    entrada.tramos,
    (t) => `${t.fecha}|${t.conductorId}`,
  );
  const porVehiculoYDia = agrupar(
    entrada.tramos.filter((t) => t.vehiculoId !== null),
    (t) => `${t.fecha}|${t.vehiculoId}`,
  );
  const emisionDe = new Map(
    entrada.emisiones.map((e) => [`${e.fecha}|${e.conductorId}`, e]),
  );
  const emitida = (clave: string): boolean =>
    estadoHojaRuta(
      huellaDeTramos(porConductorYDia.get(clave) ?? []),
      emisionDe.get(clave) ?? null,
    ) === 'EMITIDA';

  const propios = entrada.tramos.filter(
    (t) =>
      t.vehiculoId !== null &&
      t.operativoId !== null &&
      delAlcance.has(t.operativoId),
  );
  const porVehiculo = [...agrupar(propios, (t) => String(t.vehiculoId))]
    .map(([vehiculoId, suyos]) => {
      const dias = [...new Set(suyos.map((t) => t.fecha))];
      const minutos = Math.max(
        ...dias.map((fecha) =>
          lapsoDelDia(
            porVehiculoYDia.get(`${fecha}|${vehiculoId}`) ?? [],
            entrada.inicioJornada,
          ),
        ),
      );
      const traslados = agrupar(suyos, (t) => t.conductor);
      const [conductor] = [...traslados.entries()].sort(
        (a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0], 'es'),
      )[0];
      const hojas = [
        ...new Set(suyos.map((t) => `${t.fecha}|${t.conductorId}`)),
      ];
      const emitidas = hojas.filter(emitida).length;
      const horas = unDecimal(minutos / 60);
      return {
        placa: suyos[0].placa ?? '—',
        conductor,
        conductores: traslados.size,
        traslados: suyos.length,
        diasConSalida: dias.length,
        horas,
        excedeJornada: minutos > entrada.maxJornadaHoras * 60,
        hojasEmitidas: emitidas,
        hojasTotal: hojas.length,
        hojaRuta:
          emitidas === hojas.length
            ? ('EMITIDA' as const)
            : ('PENDIENTE' as const),
      };
    })
    .sort(
      (a, b) =>
        b.horas - a.horas ||
        b.traslados - a.traslados ||
        a.placa.localeCompare(b.placa),
    );

  return {
    indicadores: {
      solicitudes: { valor: actual.solicitudes, anterior: previo.solicitudes },
      asignadas: { valor: actual.asignadas, anterior: previo.asignadas },
      pendientes: { valor: actual.pendientes, anterior: previo.pendientes },
      sinVehiculoDaf: {
        valor: actual.sinVehiculoDaf,
        anterior: previo.sinVehiculoDaf,
      },
    },
    propiosMedios: entrada.registros.filter(
      (r) => !esSolicitud(r) && r.tipoTransporte !== 'OTRA_INSTITUCION',
    ).length,
    otraInstitucion: entrada.registros.filter(
      (r) => r.tipoTransporte === 'OTRA_INSTITUCION',
    ).length,
    maxJornadaHoras: entrada.maxJornadaHoras,
    porVehiculo,
  };
}
