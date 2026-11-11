/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Reportes · generador
 * Archivo: ejecucion-reporte.spec.ts
 * Responsabilidad: Fijar qué se puede hacer en cada estado, el tope de 31 días, la caducidad y el progreso.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-10
 */

import {
  bytesEstimados,
  caducidadDe,
  exigirCancelable,
  exigirDescargaDirecta,
  exigirReintentable,
  progresoDeEscritura,
} from './ejecucion-reporte';

describe('reglas de una ejecución', () => {
  it('se reintenta solo un fallido o un caducado', () => {
    expect(() => exigirReintentable('FALLIDO')).not.toThrow();
    expect(() => exigirReintentable('CADUCADO')).not.toThrow();
    for (const estado of ['EN_COLA', 'GENERANDO', 'LISTO'] as const) {
      expect(() => exigirReintentable(estado)).toThrow();
    }
  });

  it('se cancela solo lo que está en cola o generándose', () => {
    expect(() => exigirCancelable('EN_COLA')).not.toThrow();
    expect(() => exigirCancelable('GENERANDO')).not.toThrow();
    for (const estado of ['LISTO', 'FALLIDO', 'CADUCADO'] as const) {
      expect(() => exigirCancelable(estado)).toThrow(
        'Este reporte ya terminó: no se puede cancelar.',
      );
    }
  });

  it('«Descargar ahora» hasta 31 días; más es 400', () => {
    expect(() => exigirDescargaDirecta(31, 31)).not.toThrow();
    expect(() => exigirDescargaDirecta(32, 31)).toThrow(
      'Para más de 31 días use «Generar en segundo plano».',
    );
  });

  it('caduca a los 7 días de terminado', () => {
    expect(
      caducidadDe(new Date('2026-11-10T15:00:00.000Z'), 7).toISOString(),
    ).toBe('2026-11-17T15:00:00.000Z');
  });

  it('el progreso de escritura va del 30 al 95 %', () => {
    expect(progresoDeEscritura(0)).toBe(30);
    expect(progresoDeEscritura(0.5)).toBe(63);
    expect(progresoDeEscritura(1)).toBe(95);
  });

  it('el tamaño estimado crece con las filas y las columnas', () => {
    expect(bytesEstimados('CSV', 100, 5)).toBeGreaterThan(
      bytesEstimados('CSV', 10, 5),
    );
    expect(bytesEstimados('PDF', 0, 5)).toBeGreaterThan(0);
  });
});
