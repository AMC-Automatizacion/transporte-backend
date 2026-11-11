/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Reportes
 * Archivo: reporte-zonas.spec.ts
 * Responsabilidad: Fijar que un registro cuenta en cada zona que atiende, y las zonas sin operativos.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-09
 */

import type { RegistroDelReporte } from './reporte-operativos';
import { componerReporteZonas } from './reporte-zonas';

const registro = (
  operativoIds: number[],
  personas: number[],
): RegistroDelReporte => ({
  fecha: '2026-11-10',
  formularioId: 8,
  departamento: 'DMIP_INSPECCIONES',
  codigos: operativoIds.length,
  adicional: false,
  pideVehiculo: true,
  propiosMedios: false,
  tipoTransporte: 'COMPLETO',
  asignado: false,
  personas: new Set(personas),
  operativoIds,
});

const ZONAS = [
  { id: 1, nombre: 'Zona Norte', orden: 1 },
  { id: 2, nombre: 'Zona Centro', orden: 2 },
  { id: 3, nombre: 'Zona Sur', orden: 3 },
  { id: 4, nombre: 'Zona Valle', orden: 4 },
];

describe('reporte de zonas', () => {
  it('el registro por zonas cuenta en cada zona que atiende, y una sola vez en el total', () => {
    const reporte = componerReporteZonas({
      registros: [
        registro([10, 11, 12], [1]),
        registro([20], [2]),
        registro([30], [3]),
      ],
      cobertura: [
        { operativoId: 10, zonaId: 1 },
        { operativoId: 11, zonaId: 2 },
        { operativoId: 12, zonaId: 3 },
        { operativoId: 20, zonaId: 1 },
      ],
      zonas: ZONAS,
    });
    expect(reporte.indicadores.operativos.valor).toBe(3);
    expect(reporte.porZonal).toEqual([
      { zonaId: 1, zona: 'Zona Norte', operativos: 2, personas: 2, pct: 67 },
      { zonaId: 2, zona: 'Zona Centro', operativos: 1, personas: 1, pct: 33 },
      { zonaId: 3, zona: 'Zona Sur', operativos: 1, personas: 1, pct: 33 },
    ]);
    expect(reporte.zonasSinOperativos).toEqual([
      { zonaId: 4, zona: 'Zona Valle' },
    ]);
    expect(reporte.indicadores.variasZonas.valor).toBe(1);
    expect(reporte.sinZonal).toBe(1);
  });
});
