/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Transporte DAF · traslados entre zonales
 * Archivo: impacto-traslados.ts
 * Responsabilidad: Decir qué asignaciones ya hechas dejan de llegar (o vuelven a llegar) con una
 *                  matriz de traslados propuesta, antes de guardarla.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-10-20
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 * LA MISMA VARA QUE AL ASIGNAR. Por conductor y por día se arma su agenda con cada unidad compartida
 * fundida en UN intervalo (`agendaPorUnidad`) y se miden los pares SEGUIDOS de BLOQUES distintos
 * —el dejar y el retirar de un mismo operativo, o una cadena del mismo funcionario, no piden
 * traslado entre sí—, que es lo que mide `evaluar` en `asignacion-conductor.policy`. Cada par se
 * mide con la matriz vigente y con la propuesta (`minutosTraslado`) y con la misma regla `noLlega`
 * (hueco igual al traslado SÍ llega).
 *
 *   · NUEVA    — llegaba y con la matriz propuesta deja de llegar (lo que avisa la pantalla).
 *   · RESUELTA — no llegaba y con la propuesta sí.
 *   Un par que no llegaba y sigue sin llegar no se reporta: el cambio no lo produjo.
 *
 * La matriz es DIRIGIDA: cambiar A→B no toca B→A. No escribe nada.
 *
 * ES PURA.
 * ═══════════════════════════════════════════════════════════════════════════════
 */

import { mensajeNoLlega, noLlega } from './asignacion-conductor.policy';
import { agendaPorUnidad } from './compartir-tramo';
import type { Franja } from './linea-de-tiempo';
import {
  claveTraslado,
  minutosTraslado,
  type Lugar,
  type ParametrosTraslado,
  type TablaTraslados,
} from './traslados';

/** Un tramo asignado, con lo que el impacto necesita. */
export interface TramoDeImpacto {
  id: number;
  /** AAAA-MM-DD. */
  fecha: string;
  conductorId: number;
  conductor: string;
  placa: string | null;
  franja: Franja;
  origen: Lugar | null;
  destino: Lugar | null;
  /** «OCPMO-001-21-OCT-2026 (dejar)», «taller». */
  etiqueta: string;
  /** Con quién comparte unidad (`trtr_compartido_con_id`). */
  compartidoConTramoId: number | null;
  /** El bloque al que pertenece: el mismo para los tramos de un operativo o de una cadena. */
  bloque: string;
}

/** Un par de la matriz propuesto: `minutos: null` = volver a la regla general. */
export interface ParPropuesto {
  zonalOrigenId: number;
  zonalDestinoId: number;
  minutos: number | null;
}

export interface ParAfectado {
  fecha: string;
  conductorId: number;
  conductor: string;
  placa: string | null;
  desde: string;
  hacia: string;
  /** Minutos en la línea de la jornada (como las franjas). */
  finDesde: number;
  inicioHacia: number;
  huecoMin: number;
  antesMin: number;
  despuesMin: number;
  /** Cuánto falta con la matriz propuesta (0 en las RESUELTAS). */
  faltanMin: number;
  mensaje: string;
}

export interface ImpactoTraslados {
  nuevas: ParAfectado[];
  resueltas: ParAfectado[];
}

/** La matriz vigente con los pares propuestos aplicados (`null` borra el par). */
export function tablaPropuesta(
  vigente: TablaTraslados,
  pares: readonly ParPropuesto[],
): TablaTraslados {
  const tabla = new Map(vigente);
  for (const par of pares) {
    const clave = claveTraslado(par.zonalOrigenId, par.zonalDestinoId);
    if (par.minutos === null) tabla.delete(clave);
    else tabla.set(clave, par.minutos);
  }
  return tabla;
}

/** Un intervalo de la agenda fundida, con los bloques que contiene. */
interface EnAgenda {
  franja: Franja;
  origen: Lugar | null;
  destino: Lugar | null;
  etiqueta: string;
  bloques: ReadonlySet<string>;
}

/** Qué pares de la agenda cambian de «llega» a «no llega», o al revés. */
export function evaluarImpacto(
  tramos: readonly TramoDeImpacto[],
  vigente: TablaTraslados,
  propuesta: TablaTraslados,
  parametros: ParametrosTraslado,
): ImpactoTraslados {
  const porDia = new Map<string, TramoDeImpacto[]>();
  for (const tramo of tramos) {
    const clave = `${tramo.fecha}|${tramo.conductorId}`;
    const lista = porDia.get(clave) ?? [];
    lista.push(tramo);
    porDia.set(clave, lista);
  }

  const nuevas: ParAfectado[] = [];
  const resueltas: ParAfectado[] = [];
  for (const suyos of porDia.values()) {
    const agenda = agendaFundida(suyos);
    const { fecha, conductorId, conductor, placa } = suyos[0];
    for (let i = 0; i + 1 < agenda.length; i += 1) {
      const a = agenda[i];
      const b = agenda[i + 1];
      if ([...a.bloques].some((bloque) => b.bloques.has(bloque))) continue;
      const hueco = b.franja.inicio - a.franja.fin;
      const desde = a.destino ?? a.origen;
      const antes = minutosTraslado(desde, b.origen, vigente, parametros);
      const despues = minutosTraslado(desde, b.origen, propuesta, parametros);
      const llegaba = !noLlega(hueco, antes);
      const llega = !noLlega(hueco, despues);
      if (llegaba === llega) continue;
      const par: ParAfectado = {
        fecha,
        conductorId,
        conductor,
        placa,
        desde: a.etiqueta,
        hacia: b.etiqueta,
        finDesde: a.franja.fin,
        inicioHacia: b.franja.inicio,
        huecoMin: hueco,
        antesMin: antes,
        despuesMin: despues,
        faltanMin: llega ? 0 : despues - hueco,
        mensaje: llega
          ? `Vuelve a llegar: de ${a.etiqueta} a ${b.etiqueta} hay ${hueco} min y el traslado pasa de ${antes} a ${despues} min.`
          : mensajeNoLlega(
              { etiqueta: a.etiqueta, fin: a.franja.fin },
              { etiqueta: b.etiqueta, inicio: b.franja.inicio },
              hueco,
              despues,
            ),
      };
      (llega ? resueltas : nuevas).push(par);
    }
  }
  const orden = (x: ParAfectado, y: ParAfectado) =>
    x.fecha.localeCompare(y.fecha) ||
    x.conductor.localeCompare(y.conductor) ||
    x.finDesde - y.finDesde;
  return { nuevas: nuevas.sort(orden), resueltas: resueltas.sort(orden) };
}

/** La agenda de un conductor en un día, con cada unidad compartida como UN intervalo. */
function agendaFundida(suyos: readonly TramoDeImpacto[]): EnAgenda[] {
  // Los bloques de cada unidad: la unidad fundida lleva todos los de sus tramos.
  const bloquesDe = new Map<number, Set<string>>();
  for (const tramo of suyos) {
    const clave = tramo.compartidoConTramoId ?? tramo.id;
    const conjunto = bloquesDe.get(clave) ?? new Set<string>();
    conjunto.add(tramo.bloque);
    bloquesDe.set(clave, conjunto);
  }
  return agendaPorUnidad(
    suyos.map((t) => {
      const clave = t.compartidoConTramoId ?? t.id;
      return {
        clave,
        tramo: {
          franja: t.franja,
          origen: t.origen,
          destino: t.destino,
          etiqueta: t.etiqueta,
          bloques: bloquesDe.get(clave) as Set<string>,
        },
      };
    }),
  );
}
