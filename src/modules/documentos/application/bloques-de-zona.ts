/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Matriz consolidada · PDF
 * Archivo: bloques-de-zona.ts
 * Responsabilidad: Las zonas de un registro por zonas del formulario 8, para pintarlo en dos
 *   niveles en el PDF de la Matriz, igual que la pantalla.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-10-30
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 * ESPEJO DE `zonasDelBloque.util.ts` (`bloquesDeZona`) DEL FRONTEND.
 *
 * Una persona, varias zonas, un mismo `grupoRegistro`. Lo del operativo —persona, horario,
 * conductor, placa, notas— abarca todas las filas; lo de la zona —zonal, punto, tipo e
 * instituciones— abarca solo las de su zona, y el zonal lleva el rango «IG-001 a IG-010 · 10
 * controles» y, en la principal, «Zona principal». El identificador va por fila con la marca de su
 * zona (Z1, Z2…). Las filas llegan ya ordenadas por `ordenarBloque`: la principal primero y cada
 * zona con sus códigos juntos, así que una zona es un tramo CONTIGUO.
 *
 * CON UNA SOLA ZONA (2026-11-06) también es UN operativo: la zona abarca todos sus códigos con su
 * rango. La marca Z1, «Zona principal» y «Prioridad: …» solo van entre varias (`tieneVariasZonas`).
 *
 * ES PURA: sin PDFKit ni base de datos.
 * ═══════════════════════════════════════════════════════════════════════════════
 */

import { compactarIdentificadores } from '../../operativos/domain/rango-identificadores';

/** Lo que se necesita de cada fila para armar sus zonas. */
export interface FilaDeZona {
  identificador: string;
  /** La zona de la fila (su primera zonal). */
  zonaId: number | null;
  /** `null` = la fila no es de un registro por zonas. */
  esPrincipal: boolean | null;
}

/** Una zona del bloque: un tramo contiguo de filas. */
export interface ZonaDelBloque {
  /** Índice de su primera fila dentro del bloque ordenado. */
  inicio: number;
  cantidad: number;
  /** «Z1», «Z2»…: la principal es Z1. */
  marca: string;
  esPrincipal: boolean;
  /** «IG-001 a IG-010 · 10 controles». */
  rango: string;
}

/** «1 control» / «10 controles». */
export const textoControles = (cantidad: number): string =>
  `${cantidad} ${cantidad === 1 ? 'control' : 'controles'}`;

/**
 * Las zonas del bloque, o `null` si no es un registro por zonas. Desde el 2026-11-06 devuelve la
 * zona aunque sea una sola: antes devolvía `null` y el registro de una zona salía como copias.
 */
export function zonasDelBloque(
  filas: readonly FilaDeZona[],
): ZonaDelBloque[] | null {
  if (filas.length === 0 || filas.some((fila) => fila.esPrincipal === null))
    return null;
  const zonas: Omit<ZonaDelBloque, 'marca' | 'rango'>[] = [];
  filas.forEach((fila, indice) => {
    const ultima = zonas[zonas.length - 1];
    if (ultima && filas[ultima.inicio].zonaId === fila.zonaId) {
      ultima.cantidad += 1;
      return;
    }
    zonas.push({
      inicio: indice,
      cantidad: 1,
      esPrincipal: fila.esPrincipal === true,
    });
  });
  return zonas.map((zona, indice) => {
    const identificadores = filas
      .slice(zona.inicio, zona.inicio + zona.cantidad)
      .map((fila) => fila.identificador);
    return {
      ...zona,
      marca: `Z${indice + 1}`,
      rango: `${compactarIdentificadores(identificadores)} · ${textoControles(zona.cantidad)}`,
    };
  });
}

/** ¿Más de una zona? Solo entonces van la marca Z1/Z2, «Zona principal», «Prioridad» y el filete. */
export const tieneVariasZonas = (zonas: readonly ZonaDelBloque[]): boolean =>
  zonas.length > 1;

/** «16 controles · 2 zonas», bajo el nombre de la persona. */
export function resumenDeZonas(zonas: readonly ZonaDelBloque[]): string {
  const controles = zonas.reduce((suma, zona) => suma + zona.cantidad, 0);
  return `${textoControles(controles)} · ${zonas.length} ${zonas.length === 1 ? 'zona' : 'zonas'}`;
}
