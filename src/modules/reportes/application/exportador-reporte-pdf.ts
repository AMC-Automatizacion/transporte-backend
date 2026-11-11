/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Reportes · exportaciones
 * Archivo: exportador-reporte-pdf.ts
 * Responsabilidad: Imprimir un reporte en PDF con el membrete de la Matriz.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-09
 *
 * PDFKIT Y EL MEMBRETE DE LA MATRIZ (`documentos/application/identidad-institucional.ts`), no
 * pdfmake: pdfmake exige empaquetar fuentes en la imagen, y el reporte debe verse del mismo
 * organismo que la Matriz. Apaisado, A4.
 *
 * Solo dibuja: qué columnas y qué textos lleva cada reporte lo decide `documento-reporte.ts`.
 * Las tablas largas siguen en la página siguiente y repiten su fila de títulos.
 */

import { finished } from 'node:stream/promises';
import type { Writable } from 'node:stream';
import PDFDocument from 'pdfkit';

import {
  TINTA,
  imprimirFilete,
  imprimirMembrete,
} from '../../documentos/application/identidad-institucional';
import type {
  DocumentoReporte,
  TablaDocumento,
} from './politicas/documento-reporte';

const MARGEN = 36;
const ANCHO_LOGO = 170;
const ALTO_FILA = 16;
const RELLENO = 8;

/** Avance de la escritura: filas escritas sobre el total (0 a 1). */
export type AlAvanzar = (fraccion: number) => void;

/**
 * Compone el documento y lo escribe en `destino`. Las páginas quedan en memoria hasta el final
 * (`bufferPages`) porque el pie dice «Página N de M»; con el tope de 92 días son pocas.
 */
export async function exportarReportePdf(
  documento: DocumentoReporte,
  destino: Writable,
  alAvanzar: AlAvanzar = () => undefined,
): Promise<void> {
  const pdf = new PDFDocument({
    size: 'A4',
    layout: 'landscape',
    margin: MARGEN,
    bufferPages: true,
    info: {
      Title: documento.titulo,
      Author: 'Agencia Metropolitana de Control',
      Subject: documento.encabezado
        .map((e) => `${e.rotulo}: ${e.valor}`)
        .join(' · '),
    },
  });
  pdf.pipe(destino);

  imprimirCabecera(pdf, documento);
  imprimirIndicadores(pdf, documento);
  imprimirTabla(pdf, documento.tabla, alAvanzar);
  imprimirPies(pdf, documento.titulo);

  pdf.end();
  await finished(destino);
}

const anchoUtil = (pdf: PDFKit.PDFDocument): number =>
  pdf.page.width - MARGEN * 2;

const limiteInferior = (pdf: PDFKit.PDFDocument): number =>
  pdf.page.height - MARGEN - 18;

function imprimirCabecera(
  pdf: PDFKit.PDFDocument,
  documento: DocumentoReporte,
): void {
  const finLogo = imprimirMembrete(pdf, {
    ancho: ANCHO_LOGO,
    x: MARGEN,
    y: MARGEN,
    respaldo: 'AGENCIA METROPOLITANA DE CONTROL',
  });
  const izquierda = MARGEN + ANCHO_LOGO + 24;
  pdf
    .font('Helvetica-Bold')
    .fontSize(12)
    .fillColor(TINTA.institucional)
    .text(documento.titulo.toUpperCase(), izquierda, MARGEN + 2, {
      characterSpacing: 1.4,
    });
  pdf
    .font('Helvetica')
    .fontSize(8.5)
    .fillColor(TINTA.apoyo)
    .text('Cuadro de Colores Operativo · Reportes', izquierda, pdf.y + 2);
  for (const { rotulo, valor } of documento.encabezado) {
    pdf
      .font('Helvetica-Bold')
      .fontSize(8.5)
      .fillColor(TINTA.cuerpo)
      .text(`${rotulo}: `, izquierda, pdf.y + 2, { continued: true })
      .font('Helvetica')
      .text(valor);
  }
  const y = Math.max(pdf.y, finLogo) + 8;
  imprimirFilete(pdf, MARGEN, y, anchoUtil(pdf));
  pdf.y = y + 12;
}

function imprimirIndicadores(
  pdf: PDFKit.PDFDocument,
  documento: DocumentoReporte,
): void {
  const cantidad = documento.indicadores.length;
  const separacion = 10;
  const ancho = (anchoUtil(pdf) - separacion * (cantidad - 1)) / cantidad;
  const alto = 52;
  const y = pdf.y;
  documento.indicadores.forEach((indicador, indice) => {
    const x = MARGEN + indice * (ancho + separacion);
    pdf.rect(x, y, ancho, alto).fill(TINTA.reposo);
    pdf
      .font('Helvetica')
      .fontSize(7.5)
      .fillColor(TINTA.apoyo)
      .text(indicador.titulo.toUpperCase(), x + 8, y + 7, {
        width: ancho - 16,
        characterSpacing: 0.6,
      });
    pdf
      .font('Helvetica-Bold')
      .fontSize(15)
      .fillColor(TINTA.institucional)
      .text(indicador.valor, x + 8, y + 18, { width: ancho - 16 });
    if (indicador.detalle) {
      pdf
        .font('Helvetica')
        .fontSize(7)
        .fillColor(TINTA.apoyo)
        .text(indicador.detalle, x + 8, y + 37, {
          width: ancho - 16,
          lineBreak: false,
          ellipsis: true,
        });
    }
  });
  pdf.y = y + alto + 16;
}

function anchosDe(pdf: PDFKit.PDFDocument, tabla: TablaDocumento): number[] {
  const pesos = tabla.columnas.map((c) => c.peso ?? 1);
  const total = pesos.reduce((a, b) => a + b, 0);
  return pesos.map((p) => (anchoUtil(pdf) * p) / total);
}

function imprimirTitulos(
  pdf: PDFKit.PDFDocument,
  tabla: TablaDocumento,
  anchos: number[],
): void {
  const y = pdf.y;
  pdf.rect(MARGEN, y, anchoUtil(pdf), ALTO_FILA + 2).fill(TINTA.institucional);
  let x = MARGEN;
  tabla.columnas.forEach((columna, i) => {
    pdf
      .font('Helvetica-Bold')
      .fontSize(7.5)
      .fillColor('#ffffff')
      .text(columna.titulo.toUpperCase(), x + 4, y + 5, {
        width: anchos[i] - 8,
        align: columna.numerica ? 'right' : 'left',
        lineBreak: false,
        ellipsis: true,
      });
    x += anchos[i];
  });
  pdf.y = y + ALTO_FILA + 2;
}

function imprimirTabla(
  pdf: PDFKit.PDFDocument,
  tabla: TablaDocumento,
  alAvanzar: AlAvanzar,
): void {
  const anchos = anchosDe(pdf, tabla);
  // El título no queda huérfano al pie: con él caben al menos los títulos y dos filas.
  if (pdf.y + 18 + ALTO_FILA * 3 > limiteInferior(pdf)) {
    pdf.addPage();
    pdf.y = MARGEN;
  }
  pdf
    .font('Helvetica-Bold')
    .fontSize(10)
    .fillColor(TINTA.institucional)
    .text(tabla.titulo, MARGEN, pdf.y);
  pdf.y += 4;
  imprimirTitulos(pdf, tabla, anchos);

  if (tabla.filas.length === 0) {
    pdf
      .font('Helvetica-Oblique')
      .fontSize(8.5)
      .fillColor(TINTA.apoyo)
      .text(tabla.vacia, MARGEN + 4, pdf.y + 5);
    pdf.y += 14;
    return;
  }

  tabla.filas.forEach((fila, indiceFila) => {
    pdf.font('Helvetica').fontSize(8);
    const alto = Math.max(
      ALTO_FILA,
      ...fila.map(
        (celda, i) =>
          pdf.heightOfString(String(celda), { width: anchos[i] - 8 }) + RELLENO,
      ),
    );
    if (pdf.y + alto > limiteInferior(pdf)) {
      pdf.addPage();
      pdf.y = MARGEN;
      imprimirTitulos(pdf, tabla, anchos);
    }
    const y = pdf.y;
    if (indiceFila % 2 === 1) {
      pdf.rect(MARGEN, y, anchoUtil(pdf), alto).fill(TINTA.cebra);
    }
    let x = MARGEN;
    fila.forEach((celda, i) => {
      pdf
        .font('Helvetica')
        .fontSize(8)
        .fillColor(TINTA.cuerpo)
        .text(String(celda), x + 4, y + 4, {
          width: anchos[i] - 8,
          align: tabla.columnas[i].numerica ? 'right' : 'left',
        });
      x += anchos[i];
    });
    pdf
      .moveTo(MARGEN, y + alto)
      .lineTo(MARGEN + anchoUtil(pdf), y + alto)
      .strokeColor(TINTA.filete)
      .lineWidth(0.5)
      .stroke();
    pdf.y = y + alto;
    alAvanzar((indiceFila + 1) / tabla.filas.length);
  });
  pdf.y += 16;
}

/** «Página N de M» y el título, al pie de cada página. */
function imprimirPies(pdf: PDFKit.PDFDocument, titulo: string): void {
  const { start, count } = pdf.bufferedPageRange();
  for (let i = start; i < start + count; i += 1) {
    pdf.switchToPage(i);
    // Sin margen inferior mientras se escribe el pie: si no, pdfkit abriría una página nueva.
    pdf.page.margins.bottom = 0;
    const y = pdf.page.height - MARGEN + 6;
    pdf
      .font('Helvetica')
      .fontSize(7)
      .fillColor(TINTA.apoyo)
      .text(`${titulo} · Página ${i - start + 1} de ${count}`, MARGEN, y, {
        width: anchoUtil(pdf),
        align: 'right',
        lineBreak: false,
      });
  }
}
