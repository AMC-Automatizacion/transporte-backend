/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Identidad y acceso
 * Archivo: ventana-jornada.spec.ts
 * Responsabilidad: Verificar el cierre del registro por jornada (RN-56, 2026-12-01).
 * Desarrollador: Jose Sosa
 * Fecha: 2026-12-01
 *
 * Hora fija, cierre 13:46 en America/Guayaquil (UTC−5): las 10H00 de Quito son las 15H00 UTC.
 */

import {
  comoHora12,
  estadoDeJornada,
  instanteEnZona,
  proximaJornadaAbierta,
  type VentanaDeCierre,
} from './ventana-jornada';

const ventana = (parcial: Partial<VentanaDeCierre> = {}): VentanaDeCierre => ({
  activo: true,
  tipo: 'DIARIO',
  horaCierre: '13:46',
  zonaHoraria: 'America/Guayaquil',
  ...parcial,
});

/** Un instante dicho en hora de Quito. */
const quito = (fecha: string, hora: string): Date =>
  new Date(`${fecha}T${hora}:00-05:00`);

describe('cierre del registro por jornada', () => {
  it('el cierre de la jornada D es el día D − 1 a la hora del departamento', () => {
    const estado = estadoDeJornada(
      ventana(),
      '2026-12-02',
      quito('2026-12-01', '10:00'),
    );

    expect(estado.cierre).toEqual(quito('2026-12-01', '13:46'));
    expect(estado.fechaCierre).toBe('2026-12-01');
    expect(estado.horaCierre).toBe('13:46');
  });

  it('1 dic 10:00 · el 2 dic está abierto y cierra hoy; el 3 dic, abierto', () => {
    const ahora = quito('2026-12-01', '10:00');

    expect(estadoDeJornada(ventana(), '2026-12-02', ahora)).toMatchObject({
      abierta: true,
      fechaCierre: '2026-12-01',
      mensaje:
        'El registro para la jornada del 2 de diciembre cierra el 1 de diciembre a la 1:46 PM.',
    });
    expect(estadoDeJornada(ventana(), '2026-12-03', ahora).abierta).toBe(true);
    expect(proximaJornadaAbierta(ventana(), ahora).fecha).toBe('2026-12-02');
  });

  it('1 dic 14:00 · el 2 dic está CERRADO; el 3 y el 4 dic siguen abiertos', () => {
    const ahora = quito('2026-12-01', '14:00');

    expect(estadoDeJornada(ventana(), '2026-12-02', ahora)).toMatchObject({
      abierta: false,
      mensaje:
        'La jornada del 2 de diciembre cerró el 1 de diciembre a la 1:46 PM.',
    });
    expect(estadoDeJornada(ventana(), '2026-12-03', ahora)).toMatchObject({
      abierta: true,
      fechaCierre: '2026-12-02',
    });
    expect(estadoDeJornada(ventana(), '2026-12-04', ahora).abierta).toBe(true);
    expect(proximaJornadaAbierta(ventana(), ahora).fecha).toBe('2026-12-03');
  });

  it('2 dic 14:00 · el 3 dic está CERRADO y el 4 dic abierto', () => {
    const ahora = quito('2026-12-02', '14:00');

    expect(estadoDeJornada(ventana(), '2026-12-03', ahora).abierta).toBe(false);
    expect(estadoDeJornada(ventana(), '2026-12-04', ahora).abierta).toBe(true);
    expect(proximaJornadaAbierta(ventana(), ahora).fecha).toBe('2026-12-04');
  });

  it('a la hora exacta ya está cerrada; un minuto antes, abierta', () => {
    expect(
      estadoDeJornada(ventana(), '2026-12-02', quito('2026-12-01', '13:45'))
        .abierta,
    ).toBe(true);
    expect(
      estadoDeJornada(ventana(), '2026-12-02', quito('2026-12-01', '13:46'))
        .abierta,
    ).toBe(false);
  });

  it('la jornada de hoy y las pasadas están cerradas', () => {
    const ahora = quito('2026-12-01', '08:00');

    expect(estadoDeJornada(ventana(), '2026-12-01', ahora).abierta).toBe(false);
    expect(estadoDeJornada(ventana(), '2026-11-28', ahora).abierta).toBe(false);
  });

  it('la hora sale del parámetro: moverla mueve el cierre', () => {
    const ahora = quito('2026-12-01', '14:00');

    expect(
      estadoDeJornada(ventana({ horaCierre: '15:00' }), '2026-12-02', ahora),
    ).toMatchObject({ abierta: true, horaCierre: '15:00' });
  });

  it('es D − 1 de calendario: la jornada del lunes cierra el domingo', () => {
    // El 7 de diciembre de 2026 es lunes.
    const estado = estadoDeJornada(
      ventana(),
      '2026-12-07',
      quito('2026-12-05', '10:00'),
    );

    expect(estado.fechaCierre).toBe('2026-12-06');
    expect(estado.abierta).toBe(true);
  });

  it('cruza el fin de mes y de año', () => {
    expect(
      estadoDeJornada(ventana(), '2027-01-01', quito('2026-12-31', '14:00')),
    ).toMatchObject({ abierta: false, fechaCierre: '2026-12-31' });
  });

  it.each([
    ['sin ventana', null],
    ['inactiva', ventana({ activo: false })],
    ['sin restricción', ventana({ tipo: 'SIN_RESTRICCION' })],
    ['sin hora de cierre', ventana({ horaCierre: null })],
  ])('%s · la jornada no cierra por hora', (_caso, configurada) => {
    const estado = estadoDeJornada(
      configurada,
      '2026-12-01',
      quito('2026-12-01', '23:00'),
    );

    expect(estado).toMatchObject({
      abierta: true,
      cierre: null,
      horaCierre: null,
    });
  });

  it('el instante se calcula en la zona de la ventana, no en la del proceso', () => {
    expect(
      instanteEnZona('2026-12-01', '13:46', 'America/Guayaquil').toISOString(),
    ).toBe('2026-12-01T18:46:00.000Z');
    expect(instanteEnZona('2026-12-01', '00:00', 'UTC').toISOString()).toBe(
      '2026-12-01T00:00:00.000Z',
    );
  });

  it('dice la hora en 12 h', () => {
    expect(comoHora12('13:46')).toBe('1:46 PM');
    expect(comoHora12('00:05')).toBe('12:05 AM');
    expect(comoHora12('12:00')).toBe('12:00 PM');
    expect(comoHora12('09:30')).toBe('9:30 AM');
  });
});
