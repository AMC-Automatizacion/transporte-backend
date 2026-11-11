/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Reportes · generador
 * Archivo: exportador-reporte-csv.spec.ts
 * Responsabilidad: Fijar el formato del CSV (BOM, «;», CRLF, orden) y el escape de fórmulas.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-10
 */

import { PassThrough } from 'node:stream';

import { celdaCsv, exportarReporteCsv } from './exportador-reporte-csv';
import type { DocumentoReporte } from './politicas/documento-reporte';

const APOSTROFO = String.fromCharCode(39);

describe('CSV del reporte', () => {
  it('neutraliza lo que Excel ejecutaría como fórmula', () => {
    for (const peligro of ['=1+1', '+57', '-2', '@SUMA(A1)', '\tx']) {
      expect(celdaCsv(peligro).startsWith(APOSTROFO)).toBe(true);
    }
    expect(celdaCsv('Zonal Calderón')).toBe('Zonal Calderón');
  });

  it('entrecomilla el separador, las comillas y los saltos', () => {
    expect(celdaCsv('a;b')).toBe('"a;b"');
    expect(celdaCsv('dijo "sí"')).toBe('"dijo ""sí"""');
  });

  it('los números llevan coma decimal', () => {
    expect(celdaCsv(7.5)).toBe('7,5');
    expect(celdaCsv(12)).toBe('12');
  });

  it('escribe BOM, títulos en el orden elegido y una línea por fila', async () => {
    const documento = {
      tabla: {
        titulo: 'Zonas',
        columnas: [{ titulo: '% del total' }, { titulo: 'Zonal' }],
        filas: [
          [40, 'Norte'],
          [60, 'Sur'],
        ],
        vacia: '',
      },
    } as unknown as DocumentoReporte;
    const destino = new PassThrough();
    const partes: Buffer[] = [];
    destino.on('data', (p: Buffer) => partes.push(p));
    const avances: number[] = [];
    await exportarReporteCsv(documento, destino, (f) => avances.push(f));
    expect(Buffer.concat(partes).toString('utf8')).toBe(
      '﻿% del total;Zonal\r\n40;Norte\r\n60;Sur\r\n',
    );
    expect(avances).toEqual([0.5, 1]);
  });
});
