/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Órdenes de servicio
 * Archivo: exportador-orden-memorando.spec.ts
 * Responsabilidad: Comprobar que el memorando se genera como un PDF válido con y sin operativos.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-09-15
 */

import { PDFDocument } from 'pdf-lib';

import {
  APARTADOS_POR_DEFECTO,
  exportarOrdenMemorando,
  HUECO,
  type DatosOrdenMemorando,
} from './exportador-orden-memorando';

const DATOS: DatosOrdenMemorando = {
  numeroMemorando: HUECO,
  ciudadFecha: 'Quito, D.M., 25 de junio de 2026',
  para: {
    nombre: 'DE LA GUERRA PORTUGAL LIDER FRANKLIN',
    cargo: 'Funcionario Directivo 9',
    dependencia: HUECO,
  },
  numeroOrden: HUECO,
  fechaEmision: '25/06/2026',
  direccionResponsable: 'Dirección Metropolitana de Inspección',
  operativos: [
    {
      identificador: 'IT-023-29-JUN-2026',
      horario: '08H00 A 16H30',
      zonal: 'Quitumbe',
    },
    {
      identificador: 'IT-024-29-JUN-2026',
      horario: '08H00 A 16H30',
      zonal: 'Quitumbe',
    },
  ],
  firmante: { nombre: HUECO, cargo: HUECO, dependencia: HUECO },
  nut: HUECO,
  elaboradoPor: HUECO,
  siglasUnidad: HUECO,
  apartados: APARTADOS_POR_DEFECTO,
};

describe('exportarOrdenMemorando', () => {
  it('genera un PDF válido', async () => {
    const buffer = await exportarOrdenMemorando(DATOS);

    expect(buffer.length).toBeGreaterThan(1000);
    expect(buffer.subarray(0, 5).toString('latin1')).toBe('%PDF-');

    const pdf = await PDFDocument.load(buffer);
    expect(pdf.getPageCount()).toBeGreaterThanOrEqual(1);
  });

  it('sin operativos no lanza y sigue produciendo el documento', async () => {
    const buffer = await exportarOrdenMemorando({ ...DATOS, operativos: [] });
    expect(buffer.subarray(0, 5).toString('latin1')).toBe('%PDF-');
  });
});
