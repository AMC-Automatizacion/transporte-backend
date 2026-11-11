/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Reportes · generador
 * Archivo: caducidad-reportes.service.spec.ts
 * Responsabilidad: Fijar que la tarea diaria corre a las 02:00 de Quito.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-10
 */

import { hastaLaProximaCorrida } from './caducidad-reportes.service';

const HORA = 60 * 60 * 1000;

describe('tarea diaria de caducidad', () => {
  it('antes de las 02:00 de Quito corre ese mismo día', () => {
    // 01:00 en Quito = 06:00 UTC.
    expect(hastaLaProximaCorrida(new Date('2026-11-10T06:00:00.000Z'))).toBe(
      HORA,
    );
  });

  it('después de las 02:00 corre al día siguiente', () => {
    // 10:00 en Quito = 15:00 UTC → faltan 16 h.
    expect(hastaLaProximaCorrida(new Date('2026-11-10T15:00:00.000Z'))).toBe(
      16 * HORA,
    );
  });
});
