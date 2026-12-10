/**
 * App: Transporte
 * Módulo: Transporte (DAF)
 * Feature: Flota y Planificar el día · estado del vehículo en una fecha
 * Archivo: estado-vehiculo.spec.ts
 * Responsabilidad: Probar la regla única de «en taller» y el uso de la semana.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-12-03
 */

import {
  estadoVehiculo,
  paradaQueCubre,
  periodosEnTaller,
  usoSemanal,
  type ParadaDeTaller,
} from './estado-vehiculo';

const dia = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

const parada = (
  extra: Partial<ParadaDeTaller> & { desde: string; hasta: string },
): ParadaDeTaller => ({
  id: 73,
  vehiculoId: 1,
  motivo: 'Mantenimiento preventivo',
  estadoMantenimiento: 'PROGRAMADO',
  ...extra,
  desde: dia(extra.desde),
  hasta: dia(extra.hasta),
});

describe('estadoVehiculo', () => {
  const pma3370 = { id: 1, activo: true };
  const hasta03 = [parada({ desde: '2026-12-03', hasta: '2026-12-03' })];

  it('PMA-3370 en taller hasta el 03/12: EN_TALLER el 03/12 y DISPONIBLE el 04/12', () => {
    expect(estadoVehiculo(pma3370, hasta03, dia('2026-12-03'))).toEqual({
      estado: 'EN_TALLER',
      taller: {
        id: 73,
        desde: '2026-12-03',
        hasta: '2026-12-03',
        motivo: 'Mantenimiento preventivo',
      },
    });
    expect(estadoVehiculo(pma3370, hasta03, dia('2026-12-04'))).toEqual({
      estado: 'DISPONIBLE',
    });
    expect(estadoVehiculo(pma3370, hasta03, dia('2026-12-02'))).toEqual({
      estado: 'DISPONIBLE',
    });
  });

  it('una cita LISTO lo devuelve a circulación', () => {
    const lista = [
      parada({
        desde: '2026-12-01',
        hasta: '2026-12-05',
        estadoMantenimiento: 'LISTO',
      }),
    ];
    expect(estadoVehiculo(pma3370, lista, dia('2026-12-03')).estado).toBe(
      'DISPONIBLE',
    );
  });

  it('dado de baja es DE_BAJA aunque tenga paradas', () => {
    expect(
      estadoVehiculo({ id: 1, activo: false }, hasta03, dia('2026-12-03')),
    ).toEqual({ estado: 'DE_BAJA' });
  });

  it('con dos paradas que cubren el día manda la que termina más tarde', () => {
    const dos = [
      parada({ id: 1, desde: '2026-12-01', hasta: '2026-12-03' }),
      parada({ id: 2, desde: '2026-12-02', hasta: '2026-12-09' }),
    ];
    expect(paradaQueCubre(1, dos, dia('2026-12-03'))?.id).toBe(2);
  });

  it('periodosEnTaller lista solo los vehículos en taller ese día', () => {
    const varias = [
      ...hasta03,
      parada({
        id: 80,
        vehiculoId: 2,
        desde: '2026-12-04',
        hasta: '2026-12-09',
      }),
    ];
    expect([...periodosEnTaller(varias, dia('2026-12-03')).keys()]).toEqual([
      1,
    ]);
    expect([...periodosEnTaller(varias, dia('2026-12-04')).keys()]).toEqual([
      2,
    ]);
  });
});

describe('usoSemanal', () => {
  it('cuenta días distintos de los 7 anteriores, sin la jornada', () => {
    const uso = usoSemanal(dia('2026-12-08'), [
      { vehiculoId: 1, fecha: dia('2026-12-07') },
      { vehiculoId: 1, fecha: dia('2026-12-07') },
      { vehiculoId: 1, fecha: dia('2026-12-01') },
      { vehiculoId: 1, fecha: dia('2026-11-30') },
      { vehiculoId: 1, fecha: dia('2026-12-08') },
      { vehiculoId: 2, fecha: dia('2026-12-05') },
      { vehiculoId: null, fecha: dia('2026-12-05') },
    ]);
    expect(uso.get(1)).toBe(2);
    expect(uso.get(2)).toBe(1);
    expect(uso.get(3)).toBeUndefined();
  });
});
