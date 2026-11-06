/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Transporte DAF · jornada laboral del conductor
 * Archivo: jornada-conductor.spec.ts
 * Responsabilidad: Fijar la jornada del conductor sobre la línea de tiempo, con su tolerancia.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-10-23
 */

import { jornadaDelConductor } from './jornada-conductor';

describe('jornadaDelConductor', () => {
  it('la L-V de 08H00 a 16H00 llega hasta las 16H30 con la tolerancia de 30 minutos', () => {
    const j = jornadaDelConductor(
      {
        nombre: 'Lunes a Viernes 8 horas',
        dias: [1, 2, 3, 4, 5],
        horaInicio: '08:00',
        horaFin: '16:00',
      },
      '05:00',
      30,
    );
    // En minutos desde las 00H00 del día del cuadro: 08:00 = 480, 16:30 = 990.
    expect(j?.ventana).toEqual({ inicio: 480, fin: 990 });
    expect(j?.finConTolerancia).toBe('16:30');
  });

  it('la 24/7 no tiene ventana', () => {
    expect(
      jornadaDelConductor(
        {
          nombre: 'Lunes a Domingo 24/7',
          dias: [1, 2, 3, 4, 5, 6, 7],
          horaInicio: null,
          horaFin: null,
        },
        '05:00',
        30,
      )?.ventana,
    ).toBeNull();
  });

  it('sin jornada, nada', () => {
    expect(jornadaDelConductor(null, '05:00', 30)).toBeNull();
  });
});
