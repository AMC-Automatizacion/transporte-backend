/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Objetos de valor del dominio
 * Archivo: tipo-transporte.spec.ts
 * Responsabilidad: Fijar qué tipos de transporte piden vehículo a la DAF.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-10-23
 */

import { pideVehiculoDaf, type TipoTransporteValor } from './tipo-transporte';

describe('Tipo de transporte', () => {
  it.each<TipoTransporteValor>([
    'COMPLETO',
    'SOLO_INICIO',
    'SOLO_FIN',
    'INICIO_Y_FIN',
  ])('%s pide vehículo a la DAF', (tipo) => {
    expect(pideVehiculoDaf(tipo)).toBe(true);
  });

  it.each<TipoTransporteValor>(['PROPIOS_MEDIOS', 'OTRA_INSTITUCION'])(
    '%s no pide vehículo a la DAF',
    (tipo) => {
      expect(pideVehiculoDaf(tipo)).toBe(false);
    },
  );
});
