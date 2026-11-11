/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Reportes
 * Archivo: reporte-zonas.ts
 * Responsabilidad: Componer el reporte de zonas: operativos y personas por zona de la ciudad.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-09
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 * EL NOMBRE ES EL DEL MAESTRO (`t_zonal`, «Zonas de la ciudad»), la única fuente desde el
 * 2026-11-05: una zonal de formulario no tiene nombre propio.
 *
 * UN REGISTRO CUENTA EN CADA ZONA QUE ATIENDE. El registro por zonas del 8 que cubre tres zonas
 * suma 1 en cada una, pero 1 en el total: por eso los porcentajes por zona pueden sumar más de
 * 100 %. El porcentaje es sobre los operativos (registros) del periodo.
 * ═══════════════════════════════════════════════════════════════════════════════
 *
 * ES UNA FUNCIÓN PURA.
 */

import {
  porcentaje,
  type Indicador,
  type RegistroDelReporte,
} from './reporte-operativos';

export interface ZonaDelReporte {
  id: number;
  nombre: string;
  orden: number;
}

export interface CoberturaZonal {
  operativoId: number;
  zonaId: number;
}

export interface FilaPorZonal {
  zonaId: number;
  zona: string;
  operativos: number;
  personas: number;
  /** % de los operativos del periodo que atienden esta zona; `null` sin operativos. */
  pct: number | null;
}

export interface IndicadoresZonas {
  operativos: Indicador;
  zonasAtendidas: Indicador;
  zonasSinOperativos: Indicador;
  /** Registros que atienden más de una zona. */
  variasZonas: Indicador;
}

export interface ReporteZonas {
  indicadores: IndicadoresZonas;
  porZonal: FilaPorZonal[];
  zonasSinOperativos: { zonaId: number; zona: string }[];
  /** Registros sin ninguna zona (no entran en ninguna fila). */
  sinZonal: number;
}

const solo = (valor: number): Indicador => ({ valor, anterior: null });

export function componerReporteZonas(entrada: {
  registros: readonly RegistroDelReporte[];
  cobertura: readonly CoberturaZonal[];
  zonas: readonly ZonaDelReporte[];
}): ReporteZonas {
  const zonasDe = new Map<number, Set<number>>();
  for (const { operativoId, zonaId } of entrada.cobertura) {
    const lista = zonasDe.get(operativoId) ?? new Set<number>();
    lista.add(zonaId);
    zonasDe.set(operativoId, lista);
  }
  const total = entrada.registros.length;

  const acumulado = new Map<
    number,
    { operativos: number; personas: Set<number> }
  >();
  let sinZonal = 0;
  let variasZonas = 0;
  for (const registro of entrada.registros) {
    const suyas = new Set(
      registro.operativoIds.flatMap((id) => [...(zonasDe.get(id) ?? [])]),
    );
    if (suyas.size === 0) sinZonal += 1;
    if (suyas.size > 1) variasZonas += 1;
    for (const zonaId of suyas) {
      const fila = acumulado.get(zonaId) ?? {
        operativos: 0,
        personas: new Set<number>(),
      };
      fila.operativos += 1;
      for (const persona of registro.personas) fila.personas.add(persona);
      acumulado.set(zonaId, fila);
    }
  }

  const porZonal = entrada.zonas
    .filter((zona) => acumulado.has(zona.id))
    .map((zona) => {
      const fila = acumulado.get(zona.id) as {
        operativos: number;
        personas: Set<number>;
      };
      return {
        zonaId: zona.id,
        zona: zona.nombre,
        operativos: fila.operativos,
        personas: fila.personas.size,
        pct: porcentaje(fila.operativos, total),
      };
    })
    .sort(
      (a, b) =>
        b.operativos - a.operativos || a.zona.localeCompare(b.zona, 'es'),
    );

  const sinOperativos = entrada.zonas
    .filter((zona) => !acumulado.has(zona.id))
    .sort((a, b) => a.orden - b.orden)
    .map((zona) => ({ zonaId: zona.id, zona: zona.nombre }));

  return {
    indicadores: {
      operativos: solo(total),
      zonasAtendidas: solo(porZonal.length),
      zonasSinOperativos: solo(sinOperativos.length),
      variasZonas: solo(variasZonas),
    },
    porZonal,
    zonasSinOperativos: sinOperativos,
    sinZonal,
  };
}
