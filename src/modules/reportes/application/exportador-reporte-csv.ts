/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Reportes · generador
 * Archivo: exportador-reporte-csv.ts
 * Responsabilidad: Escribir la tabla del reporte como CSV, solo los datos, en el orden de columnas elegido.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-10
 *
 * LO QUE EXCEL ABRE BIEN EN ES-EC: UTF-8 con BOM (si no, las tildes salen rotas), «;» como separador
 * (la coma es el separador decimal) y saltos CRLF. Sin librería: es texto.
 *
 * INYECCIÓN DE FÓRMULAS. Un texto que empieza con «=», «+», «-», «@», tabulador o retorno lo ejecuta
 * Excel como fórmula al abrir el archivo. Se antepone un apóstrofo (recomendación de OWASP), aunque
 * los textos salgan de nuestra base: un nombre de punto o un tipo libre lo escribe una persona.
 */

import type { Writable } from 'node:stream';
import { finished } from 'node:stream/promises';

import type { AlAvanzar } from './exportador-reporte-pdf';
import type { DocumentoReporte } from './politicas/documento-reporte';

const SEPARADOR = ';';
const FIN_DE_LINEA = '\r\n';
const BOM = '﻿';

/** Una celda lista para el CSV: neutralizada si parece fórmula y entre comillas si hace falta. */
export function celdaCsv(valor: string | number): string {
  if (typeof valor === 'number') return String(valor).replace('.', ',');
  const seguro = /^[=+\-@\t\r]/.test(valor) ? `'${valor}` : valor;
  return /[";\r\n]/.test(seguro) ? `"${seguro.replace(/"/g, '""')}"` : seguro;
}

/** Escribe respetando la contrapresión del destino. */
async function escribir(destino: Writable, texto: string): Promise<void> {
  if (!destino.write(texto)) {
    await new Promise<void>((resolver) => destino.once('drain', resolver));
  }
}

export async function exportarReporteCsv(
  documento: DocumentoReporte,
  destino: Writable,
  alAvanzar: AlAvanzar = () => undefined,
): Promise<void> {
  const { columnas, filas } = documento.tabla;
  await escribir(
    destino,
    BOM +
      columnas.map((c) => celdaCsv(c.titulo)).join(SEPARADOR) +
      FIN_DE_LINEA,
  );
  for (const [indice, fila] of filas.entries()) {
    await escribir(destino, fila.map(celdaCsv).join(SEPARADOR) + FIN_DE_LINEA);
    alAvanzar((indice + 1) / filas.length);
  }
  destino.end();
  await finished(destino);
}
