/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Reportes · exportaciones
 * Archivo: documento-reporte.spec.ts
 * Responsabilidad: Fijar que el documento exportado lleva periodo, alcance y filtros en el encabezado.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-09
 */

import type { ContextoReporte } from '../reportes.service';
import { columnasElegidas } from './catalogo-reporte';
import { documentoDe, nombreDeArchivo, variacion } from './documento-reporte';
import type { ReporteOperativos } from './reporte-operativos';

const CONTEXTO: ContextoReporte = {
  alcance: {
    todaLaAmc: false,
    texto: 'formularios 5, 6 y 8',
    formularios: [
      {
        id: 5,
        numero: 5,
        codigo: 'REACD',
        nombre: 'PATRULLA',
        departamento: 'DMIP_INSPECCIONES',
      },
    ],
  },
  periodo: { desde: '2026-11-01', hasta: '2026-11-30', dias: 30 },
  filtros: {
    desde: '2026-11-01',
    hasta: '2026-11-30',
    formularioId: 5,
    zonaId: 3,
  },
};

const REPORTE: ReporteOperativos = {
  indicadores: {
    operativos: { valor: 3, anterior: 2 },
    codigos: { valor: 7, anterior: 4 },
    personas: { valor: 4, anterior: 4 },
    adicionales: { valor: 1, anterior: 0 },
    conTransportePct: { valor: null, anterior: null },
  },
  porDia: [],
  porFormulario: [
    {
      formularioId: 5,
      numero: 5,
      codigo: 'REACD',
      nombre: 'PATRULLA',
      departamento: 'DMIP_INSPECCIONES',
      operativos: 3,
      personas: 4,
      adicionales: 1,
      conTransportePct: null,
    },
  ],
};

describe('documento de un reporte', () => {
  it('el encabezado dice periodo, alcance y filtros', () => {
    const columnas = columnasElegidas('operativos', ['fecha', 'identificador']);
    const documento = documentoDe(
      'operativos',
      { ...CONTEXTO, reporte: REPORTE },
      { columnas, filas: [['01/11/2026', 'AMC-0001']] },
      { zona: 'Zona Sur', generadoEn: '09/11/2026 16:40' },
    );
    expect(documento.titulo).toBe('Reporte de operativos');
    expect(documento.encabezado).toEqual([
      { rotulo: 'Periodo', valor: '01/11/2026 al 30/11/2026 (30 días)' },
      { rotulo: 'Alcance', valor: 'formularios 5, 6 y 8' },
      { rotulo: 'Filtros', valor: 'Formulario: 5 · REACD · Zonal: Zona Sur' },
      { rotulo: 'Generado', valor: '09/11/2026 16:40' },
    ]);
    expect(documento.indicadores[0]).toEqual({
      titulo: 'Operativos',
      valor: '3',
      detalle: '+50 % frente al periodo anterior',
    });
    expect(documento.indicadores[3].detalle).toBe(
      'Ninguno pidió vehículo a la DAF',
    );
    // UNA tabla, con las columnas elegidas y en su orden (generador, 2026-11-10).
    expect(documento.tabla.titulo).toBe('Operativos del periodo');
    expect(documento.tabla.columnas.map((c) => c.titulo)).toEqual([
      'Fecha',
      'Identificador',
    ]);
    expect(documento.tabla.filas[0]).toEqual(['01/11/2026', 'AMC-0001']);
  });

  it('la variación sin base no inventa un porcentaje', () => {
    expect(variacion({ valor: 3, anterior: 0 })).toBeNull();
    expect(variacion({ valor: 0, anterior: 0 })).toBe(
      'Igual que el periodo anterior',
    );
    expect(variacion({ valor: 40, anterior: 50 }, true)).toBe(
      '−10 puntos frente al periodo anterior',
    );
  });

  it('el nombre del archivo lleva el reporte y el periodo', () => {
    expect(
      nombreDeArchivo(
        'zonas',
        { desde: '2026-11-09', hasta: '2026-11-09' },
        'xlsx',
      ),
    ).toBe('reporte-zonas-2026-11-09.xlsx');
    expect(
      nombreDeArchivo(
        'personal',
        { desde: '2026-11-01', hasta: '2026-11-30' },
        'pdf',
      ),
    ).toBe('reporte-personal-2026-11-01-al-2026-11-30.pdf');
    expect(
      nombreDeArchivo(
        'operativos',
        { desde: '2026-11-01', hasta: '2026-11-07' },
        'csv',
      ),
    ).toBe('reporte-operativos-2026-11-01-al-2026-11-07.csv');
  });
});
