/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Órdenes de servicio
 * Archivo: exportador-orden.ts
 * Responsabilidad: Imprimir la orden de servicio de una persona.
 * Desarrollador: Steven Matute
 * Fecha: 2026-08-06
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 * VERTICAL, UNA HOJA POR PERSONA, CON EL AVISO DE AISLAMIENTO.
 *
 * Es el caso 9 del plan y el reverso de la matriz: aquella es horizontal y muestra la
 * jornada entera a la Dirección; esta es vertical, cabe en un teléfono y muestra
 * **cuatro datos**.
 *
 * El aviso —«Este documento contiene únicamente su asignación»— no es cortesía: es lo
 * que le dice al funcionario que no le falta información, para que no busque el resto
 * por otro canal. RN-51 explica por qué importa.
 * ═══════════════════════════════════════════════════════════════════════════════
 *
 * ESTA FUNCIÓN RECIBE EL DATO AISLADO, NO EL OPERATIVO. Igual que POL-09, y por el mismo
 * motivo: aquí tampoco hay nada más que se pueda imprimir por descuido. Lo único que
 * acompaña al dato es el código de la orden y la fecha, que identifican al documento.
 */

import PDFDocument from 'pdfkit';

import type { DatoAislado } from '../domain/dato-aislado';

const MARGEN = 48;
/** A4 vertical: 595 puntos de ancho. */
const ANCHO_UTIL = 595 - MARGEN * 2;

/** Lo que identifica al documento, además de su contenido. */
export interface EncabezadoOrden {
  codigo: string;
  fechaNatural: string;
  emitidaEn: Date;
}

/** Compone la orden y la devuelve completa. Una sola página por persona. */
export async function exportarOrden(
  encabezado: EncabezadoOrden,
  dato: DatoAislado,
): Promise<Buffer> {
  const documento = new PDFDocument({
    size: 'A4',
    layout: 'portrait',
    margin: MARGEN,
    info: {
      Title: `Orden de servicio ${encabezado.codigo}`,
      Author: 'Agencia Metropolitana de Control',
      Subject: 'Orden de servicio individual',
    },
  });

  const partes: Buffer[] = [];
  documento.on('data', (parte: Buffer) => partes.push(parte));

  const terminado = new Promise<Buffer>((resolver) => {
    documento.on('end', () => resolver(Buffer.concat(partes)));
  });

  imprimirCabecera(documento, encabezado);
  imprimirCampos(documento, dato);
  imprimirAviso(documento, encabezado);

  documento.end();
  return terminado;
}

function imprimirCabecera(
  documento: PDFKit.PDFDocument,
  encabezado: EncabezadoOrden,
): void {
  documento
    .font('Helvetica-Bold')
    .fontSize(14)
    .fillColor('#000000')
    .text('AGENCIA METROPOLITANA DE CONTROL', MARGEN, MARGEN, {
      width: ANCHO_UTIL,
      align: 'center',
    });

  documento
    .font('Helvetica')
    .fontSize(11)
    .text('ORDEN DE SERVICIO', { width: ANCHO_UTIL, align: 'center' });

  documento.moveDown(0.6);

  documento
    .font('Helvetica-Bold')
    .fontSize(10)
    .text(encabezado.codigo, { width: ANCHO_UTIL, align: 'center' });

  documento
    .font('Helvetica')
    .fontSize(9)
    .fillColor('#444444')
    .text(encabezado.fechaNatural, { width: ANCHO_UTIL, align: 'center' });

  documento
    .moveTo(MARGEN, documento.y + 12)
    .lineTo(MARGEN + ANCHO_UTIL, documento.y + 12)
    .strokeColor('#999999')
    .lineWidth(0.8)
    .stroke();

  documento.y += 26;
  documento.fillColor('#000000');
}

/**
 * Los cuatro campos, y **solo los cuatro**.
 *
 * El recorrido se construye desde el dato aislado: no hay una lista de campos que
 * alguien pueda ampliar sin querer, porque no hay de dónde sacar un quinto.
 */
function imprimirCampos(
  documento: PDFKit.PDFDocument,
  dato: DatoAislado,
): void {
  imprimirCampo(documento, 'FUNCIONARIO', dato.funcionario);
  imprimirCampo(documento, 'HORARIO', dato.horario);
  imprimirCampo(
    documento,
    'CONDUCTOR',
    dato.conductor
      ? `${dato.conductor.nombre}${dato.conductor.telefono ? `\n${dato.conductor.telefono}` : ''}`
      : 'Sin conductor asignado',
  );
  imprimirCampo(documento, 'PLACA', dato.placa ?? 'Sin vehículo asignado');
}

function imprimirCampo(
  documento: PDFKit.PDFDocument,
  titulo: string,
  valor: string,
): void {
  documento
    .font('Helvetica')
    .fontSize(8)
    .fillColor('#666666')
    .text(titulo, MARGEN, documento.y, { width: ANCHO_UTIL });

  documento
    .font('Helvetica-Bold')
    .fontSize(13)
    .fillColor('#000000')
    .text(valor, MARGEN, documento.y + 2, { width: ANCHO_UTIL });

  documento.moveDown(1.2);
}

/** FASE5 §9.6. El aviso que evita que el funcionario busque el resto por otro canal. */
function imprimirAviso(
  documento: PDFKit.PDFDocument,
  encabezado: EncabezadoOrden,
): void {
  const y = documento.page.height - MARGEN - 78;

  documento.rect(MARGEN, y, ANCHO_UTIL, 44).fill('#f2f6fa');

  documento
    .font('Helvetica')
    .fontSize(9)
    .fillColor('#26365f')
    .text(
      'Este documento contiene únicamente su asignación. No incluye al resto del personal del operativo ni los demás operativos de la jornada.',
      MARGEN + 12,
      y + 12,
      { width: ANCHO_UTIL - 24, align: 'center' },
    );

  documento
    .font('Helvetica')
    .fontSize(7.5)
    .fillColor('#666666')
    .text(
      `Emitida el ${encabezado.emitidaEn.toISOString().slice(0, 10)} por la Dirección.`,
      MARGEN,
      y + 52,
      { width: ANCHO_UTIL, align: 'center' },
    );
}
