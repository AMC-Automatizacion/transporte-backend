/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Documentos
 * Archivo: transporte-otra-institucion.spec.ts
 * Responsabilidad: Fijar cómo se nombra el transporte de otra institución en Matriz, Jornada y PDF.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-10-23
 */

import { celdasDeOtraInstitucion } from './transporte-otra-institucion';

describe('Celdas del vehículo de otra institución', () => {
  it('el conductor dice «Otra institución» y la placa «No se activa», como propios medios', () => {
    expect(
      celdasDeOtraInstitucion({ tipoTransporte: 'OTRA_INSTITUCION' }),
    ).toEqual({ conductor: 'Otra institución', placa: 'No se activa' });
  });

  it('con cualquier otro tipo no dice nada: manda lo de siempre', () => {
    expect(
      celdasDeOtraInstitucion({ tipoTransporte: 'PROPIOS_MEDIOS' }),
    ).toBeNull();
  });
});
