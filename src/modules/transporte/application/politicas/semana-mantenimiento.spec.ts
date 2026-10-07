/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Flota · mantenimiento
 * Archivo: semana-mantenimiento.spec.ts
 * Responsabilidad: Verificar la vista semanal de vehículos parados.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-10-06
 */

import { componerSemana, diasDeSemana } from './semana-mantenimiento';

const d = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

describe('componerSemana', () => {
  it('siete días desde la fecha indicada', () => {
    expect(diasDeSemana(d('2026-10-05'))).toEqual([
      '2026-10-05',
      '2026-10-06',
      '2026-10-07',
      '2026-10-08',
      '2026-10-09',
      '2026-10-10',
      '2026-10-11',
    ]);
  });

  it('marca los días cubiertos por la cita con su estado y motivo; los demás en null', () => {
    const semana = componerSemana(
      d('2026-10-05'),
      [
        { id: 1, placa: 'PMA1' },
        { id: 2, placa: 'PMA2' },
      ],
      [
        {
          vehiculoId: 1,
          desde: d('2026-10-06'),
          hasta: d('2026-10-07'),
          estadoMantenimiento: 'EN_TALLER',
          motivo: 'Frenos',
        },
        {
          vehiculoId: 1,
          desde: d('2026-10-10'),
          hasta: d('2026-10-10'),
          // Cita anterior a la Fase 5, sin estado: cuenta como PROGRAMADO.
          estadoMantenimiento: null,
          motivo: null,
        },
      ],
    );

    expect(semana[0].dias.map((x) => x.estado)).toEqual([
      null,
      'EN_TALLER',
      'EN_TALLER',
      null,
      null,
      'PROGRAMADO',
      null,
    ]);
    expect(semana[0].dias[1]).toEqual({
      fecha: '2026-10-06',
      estado: 'EN_TALLER',
      motivo: 'Frenos',
    });
    expect(semana[0].dias[5]).toEqual({
      fecha: '2026-10-10',
      estado: 'PROGRAMADO',
    });
    expect(semana[1].dias.every((x) => x.estado === null)).toBe(true);
  });
});
