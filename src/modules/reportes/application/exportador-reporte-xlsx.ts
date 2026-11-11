/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Reportes · exportaciones
 * Archivo: exportador-reporte-xlsx.ts
 * Responsabilidad: Escribir las tablas de un reporte en un libro de Excel (.xlsx).
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-09
 *
 * `exceljs` está AUTORIZADO desde el 2026-11-09 para ESCRIBIR las tablas de los reportes (CLAUDE.md
 * §2). Solo escribe: una hoja «Resumen» con el encabezado (periodo, alcance, filtros) y los
 * indicadores, y una hoja por tabla con sus títulos en mayúsculas y los números como números, para
 * que se puedan sumar y filtrar. Es un archivo para Excel, no la interfaz: el azul institucional va
 * como constante ARGB de `TINTA`.
 */

import type { Writable } from 'node:stream';
import { finished } from 'node:stream/promises';
import * as ExcelJS from 'exceljs';

import { TINTA } from '../../documentos/application/identidad-institucional';
import type {
  DocumentoReporte,
  TablaDocumento,
} from './politicas/documento-reporte';
import type { AlAvanzar } from './exportador-reporte-pdf';

const argb = (hex: string): string => `FF${hex.replace('#', '').toUpperCase()}`;

const TITULOS: Partial<ExcelJS.Style> = {
  font: { bold: true, color: { argb: 'FFFFFFFF' } },
  fill: {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: argb(TINTA.institucional) },
  },
  alignment: { vertical: 'middle' },
};

/** Nombre de hoja válido para Excel: sin `[]:*?/\` y hasta 31 caracteres, sin repetir. */
export function nombreDeHoja(titulo: string, usados: Set<string>): string {
  const base =
    titulo
      .replace(/[[\]:*?/\\]/g, ' ')
      .trim()
      .slice(0, 28) || 'Tabla';
  let nombre = base;
  for (let n = 2; usados.has(nombre.toLowerCase()); n += 1)
    nombre = `${base} ${n}`;
  usados.add(nombre.toLowerCase());
  return nombre;
}

/**
 * La hoja de la tabla, fila a fila: cada fila se confirma (`commit`) y sale al stream, así un
 * reporte largo no se arma entero en memoria.
 */
function escribirTabla(
  libro: ExcelJS.stream.xlsx.WorkbookWriter,
  tabla: TablaDocumento,
  nombre: string,
  alAvanzar: AlAvanzar,
): void {
  const hoja = libro.addWorksheet(nombre, {
    views: [{ state: 'frozen', ySplit: 1 }],
  });
  hoja.columns = tabla.columnas.map((columna) => ({
    header: columna.titulo.toUpperCase(),
    width: Math.round(14 * (columna.peso ?? 1)),
    style: columna.numerica ? { alignment: { horizontal: 'right' } } : {},
  }));
  const titulos = hoja.getRow(1);
  titulos.eachCell((celda) => {
    celda.style = { ...TITULOS };
  });
  if (tabla.filas.length === 0) {
    titulos.commit();
    hoja.addRow([tabla.vacia]).commit();
    hoja.commit();
    return;
  }
  hoja.autoFilter = {
    from: { row: 1, column: 1 },
    to: { row: 1, column: tabla.columnas.length },
  };
  titulos.commit();
  tabla.filas.forEach((fila, indice) => {
    hoja.addRow(fila).commit();
    alAvanzar((indice + 1) / tabla.filas.length);
  });
  hoja.commit();
}

/** El libro: hoja «Resumen» (encabezado e indicadores) y la hoja de la tabla. */
export async function exportarReporteXlsx(
  documento: DocumentoReporte,
  destino: Writable,
  alAvanzar: AlAvanzar = () => undefined,
): Promise<void> {
  const libro = new ExcelJS.stream.xlsx.WorkbookWriter({
    stream: destino,
    useStyles: true,
  });
  libro.creator = 'Agencia Metropolitana de Control';
  libro.title = documento.titulo;

  const resumen = libro.addWorksheet('Resumen');
  resumen.columns = [{ width: 26 }, { width: 22 }, { width: 60 }];
  resumen.addRow(['AGENCIA METROPOLITANA DE CONTROL']).font = {
    bold: true,
    color: { argb: argb(TINTA.institucional) },
  };
  resumen.addRow([documento.titulo.toUpperCase()]).font = {
    bold: true,
    size: 13,
  };
  resumen.addRow([]);
  for (const { rotulo, valor } of documento.encabezado) {
    const fila = resumen.addRow([rotulo, valor]);
    fila.getCell(1).font = { bold: true };
  }
  resumen.addRow([]);
  const titulos = resumen.addRow(['INDICADOR', 'VALOR', 'DETALLE']);
  titulos.eachCell((celda) => {
    celda.style = { ...TITULOS };
  });
  for (const indicador of documento.indicadores) {
    resumen.addRow([
      indicador.titulo,
      indicador.valor,
      indicador.detalle ?? '',
    ]);
  }
  resumen.commit();

  escribirTabla(
    libro,
    documento.tabla,
    nombreDeHoja(documento.tabla.titulo, new Set(['resumen'])),
    alAvanzar,
  );
  await libro.commit();
  await finished(destino);
}
