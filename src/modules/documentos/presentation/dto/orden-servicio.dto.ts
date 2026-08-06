/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Órdenes de servicio
 * Archivo: orden-servicio.dto.ts
 * Responsabilidad: Componer la respuesta de la orden de servicio.
 * Desarrollador: Steven Matute
 * Fecha: 2026-08-06
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 * LA RESPUESTA LLEVA EL DATO AISLADO TAL COMO SE GUARDÓ. Ni un campo más.
 *
 * Es donde INV-24 podría romperse sin que nadie lo note: bastaría con «enriquecer» la
 * respuesta con el punto de encuentro «para que el funcionario sepa a dónde ir». No se
 * hace, y la razón es RN-51: el punto de encuentro de los demás operativos es lo que
 * permitía a los intervenidos anticiparse.
 *
 * Lo único que acompaña al dato es lo que **identifica al documento**: su código, cuándo
 * se emitió y a qué jornada corresponde. Nada de eso describe el operativo.
 * ═══════════════════════════════════════════════════════════════════════════════
 */

import type { DatoAislado } from '../../domain/dato-aislado';
import { esDatoAisladoValido } from '../../domain/dato-aislado';
import type { OrdenConOperativo } from '../../infrastructure/orden-servicio.repository';

export interface OrdenServicioResponseDto {
  codigo: string;
  emitidaEn: string;
  vigente: boolean;
  /** Fecha de la jornada, para ordenar «mis órdenes» sin abrir el documento. */
  fechaJornada: string;
  /** Los cuatro campos, y solo los cuatro. INV-24. */
  datoAislado: DatoAislado;
}

export function aOrdenServicioResponse(
  orden: OrdenConOperativo,
): OrdenServicioResponseDto {
  return {
    codigo: orden.codigo,
    emitidaEn: orden.emitidaEn.toISOString(),
    vigente: orden.vigente,
    fechaJornada: orden.operativo.cuadro.fecha.toISOString().slice(0, 10),
    datoAislado: exigirDatoAislado(orden),
  };
}

/**
 * Comprueba el contenido guardado antes de devolverlo.
 *
 * Si alguien hubiera escrito en la columna `JSONB` por fuera del sistema —una migración
 * a mano, una corrección directa en la base—, esto lo detiene aquí en lugar de entregar
 * un documento con un campo que nadie autorizó. Es barato y cierra el único camino por el
 * que INV-24 podría romperse después de la emisión.
 */
function exigirDatoAislado(orden: OrdenConOperativo): DatoAislado {
  const dato = orden.datoAislado as unknown;

  if (!esDatoAisladoValido(dato)) {
    throw new Error(
      `La orden ${orden.codigo} tiene un contenido que no corresponde a los cuatro campos autorizados.`,
    );
  }

  return dato;
}
