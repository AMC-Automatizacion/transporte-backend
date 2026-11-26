/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Documentos
 * Archivo: estado-transporte-visible.spec.ts
 * Responsabilidad: Fijar qué estado de transporte se lee según lo guardado, el tipo y el formulario.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-18
 */

import {
  estadoTransporteVisible,
  NOMBRE_ESTADO_VISIBLE,
} from './estado-transporte-visible';

const base = {
  estadoTransporte: 'PENDIENTE' as const,
  tipoTransporte: 'COMPLETO' as const,
  politicaVehiculo: 'OBLIGATORIO',
};

describe('estadoTransporteVisible', () => {
  it('un formulario sin vehículo (NO_APLICA) no queda «Pendiente»: OCF-001-18-NOV-2026', () => {
    expect(
      estadoTransporteVisible({ ...base, politicaVehiculo: 'NO_APLICA' }),
    ).toBe('PROPIOS_MEDIOS');
  });

  it('el tipo «Propios medios» tampoco, en cualquier formulario', () => {
    expect(
      estadoTransporteVisible({ ...base, tipoTransporte: 'PROPIOS_MEDIOS' }),
    ).toBe('PROPIOS_MEDIOS');
  });

  it('el tipo «Otra institución» se dice con su nombre', () => {
    expect(
      estadoTransporteVisible({ ...base, tipoTransporte: 'OTRA_INSTITUCION' }),
    ).toBe('OTRA_INSTITUCION');
    expect(NOMBRE_ESTADO_VISIBLE.OTRA_INSTITUCION).toBe('Otra institución');
  });

  it('lo que declaró la DAF se respeta', () => {
    expect(
      estadoTransporteVisible({ ...base, estadoTransporte: 'PROPIOS_MEDIOS' }),
    ).toBe('PROPIOS_MEDIOS');
    expect(
      estadoTransporteVisible({ ...base, estadoTransporte: 'ASIGNADO' }),
    ).toBe('ASIGNADO');
  });

  it('una asignación real manda aunque el formulario no pida vehículo', () => {
    expect(
      estadoTransporteVisible({
        ...base,
        estadoTransporte: 'ASIGNADO',
        politicaVehiculo: 'NO_APLICA',
      }),
    ).toBe('ASIGNADO');
  });

  it('con vehículo pedido y sin asignar, sigue «Pendiente»', () => {
    expect(estadoTransporteVisible(base)).toBe('PENDIENTE');
    expect(
      estadoTransporteVisible({ ...base, politicaVehiculo: 'CONDICIONAL' }),
    ).toBe('PENDIENTE');
  });
});
