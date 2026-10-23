/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Parámetros de política
 * Archivo: parametro-response.dto.ts
 * Responsabilidad: Componer la respuesta de un parámetro para la pantalla P-09.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-08-05
 *
 * La pantalla muestra el rango admisible junto al valor, para que el administrador
 * sepa qué puede poner antes de intentarlo. Ver docs/FASE5-diseno-interfaz.md.
 *
 * Desde el 2026-10-24 también lleva el valor de siembra («Modificado» y «Restaurar»), el nombre de
 * quien lo cambió (antes la pantalla decía «Usuario 14») y las opciones de los parámetros de lista.
 */

import type { ParametroPolitica, TipoParametro } from '@prisma/client';

import type { MapaDeAutores } from '../../../../common/notas/notas-operativo';
import { opcionesDe } from '../../application/reglas-parametro';

export interface ParametroResponseDto {
  clave: string;
  valor: string;
  tipo: TipoParametro;
  descripcion: string;
  unidad: string | null;
  minimo: string | null;
  maximo: string | null;
  /** Valor con que se sembró; `null` si la clave no tiene siembra conocida. */
  valorSiembra: string | null;
  /** Valores admitidos de un parámetro de lista; `null` si el valor es libre. */
  opciones: string[] | null;
  modificadoPor: number | null;
  /** Nombre de esa cuenta; `null` si nunca se modificó o la cuenta ya no existe. */
  modificadoPorNombre: string | null;
  modificadoEn: string;
}

export function aParametroResponse(
  parametro: ParametroPolitica,
  nombres: MapaDeAutores = {},
): ParametroResponseDto {
  return {
    clave: parametro.clave,
    valor: parametro.valor,
    tipo: parametro.tipo,
    descripcion: parametro.descripcion,
    unidad: parametro.unidad,
    minimo: parametro.minimo,
    maximo: parametro.maximo,
    valorSiembra: parametro.valorSiembra,
    opciones: opcionesDe(parametro.clave),
    modificadoPor: parametro.modificadoPor,
    modificadoPorNombre:
      parametro.modificadoPor === null
        ? null
        : (nombres[parametro.modificadoPor] ?? null),
    modificadoEn: parametro.modificadoEn.toISOString(),
  };
}
