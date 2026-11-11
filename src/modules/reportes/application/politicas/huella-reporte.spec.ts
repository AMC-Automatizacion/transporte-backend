/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Reportes · generador
 * Archivo: huella-reporte.spec.ts
 * Responsabilidad: Fijar qué cambia la huella de un reporte y cómo se titula en el centro.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-10
 */

import {
  huellaDe,
  tituloDeEjecucion,
  type ConfiguracionReporte,
} from './huella-reporte';

const BASE: ConfiguracionReporte = {
  tipo: 'operativos',
  formato: 'xlsx',
  columnas: ['fecha', 'identificador', 'zonal'],
  desde: '2026-11-03',
  hasta: '2026-11-09',
};

describe('huellaDe', () => {
  it('es estable y de 64 caracteres hexadecimales', () => {
    expect(huellaDe(BASE)).toMatch(/^[0-9a-f]{64}$/);
    expect(huellaDe({ ...BASE })).toBe(huellaDe(BASE));
  });

  it('sin filtros opcionales es lo mismo que con ellos en nulo', () => {
    expect(
      huellaDe({
        ...BASE,
        departamento: null,
        zonaId: null,
        formularioId: null,
      }),
    ).toBe(huellaDe(BASE));
  });

  it.each<[string, Partial<ConfiguracionReporte>]>([
    [
      'el orden de las columnas',
      { columnas: ['identificador', 'fecha', 'zonal'] },
    ],
    ['una columna de más', { columnas: [...BASE.columnas, 'punto'] }],
    ['el formato', { formato: 'csv' }],
    ['el tipo', { tipo: 'zonas' }],
    ['la fecha de inicio', { desde: '2026-11-02' }],
    ['la fecha de fin', { hasta: '2026-11-10' }],
    ['el departamento', { departamento: 'DMIP_OPERATIVOS' }],
    ['la zonal', { zonaId: 4 }],
    ['el formulario', { formularioId: 2 }],
  ])('cambia con %s', (_, cambio) => {
    expect(huellaDe({ ...BASE, ...cambio })).not.toBe(huellaDe(BASE));
  });
});

describe('tituloDeEjecucion', () => {
  it('con plantilla, su nombre', () => {
    expect(
      tituloDeEjecucion({
        tipo: 'operativos',
        plantilla: 'Semanal norte',
        zona: 'Zonal Norte',
      }),
    ).toBe('Semanal norte');
  });

  it('sin plantilla, el reporte y la zonal antes que el departamento', () => {
    expect(
      tituloDeEjecucion({
        tipo: 'operativos',
        zona: 'Zonal Norte',
        departamento: 'DMIP_OPERATIVOS',
      }),
    ).toBe('Operativos · Zonal Norte');
  });

  it('sin zonal, el departamento', () => {
    expect(
      tituloDeEjecucion({ tipo: 'personal', departamento: 'DMIT_INSTRUCTOR' }),
    ).toBe('Personal y carga · DMIT Instrucción');
  });

  it('sin filtros, «Todas las zonas»', () => {
    expect(tituloDeEjecucion({ tipo: 'transporte' })).toBe(
      'Transporte · Todas las zonas',
    );
  });

  it('una plantilla en blanco no cuenta', () => {
    expect(tituloDeEjecucion({ tipo: 'zonas', plantilla: '  ' })).toBe(
      'Zonas · Todas las zonas',
    );
  });
});
