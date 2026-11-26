/**
 * Microservicio: transporte
 * Módulo: Transporte DAF
 * Feature: Flota y garajes
 * Archivo: uso-garajes.spec.ts
 * Responsabilidad: Verificar «Uso reciente» y la capacidad ocupada HOY de cada garaje.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-24
 */

import { usosRecientes } from './uso-garajes';

const dia = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const HOY = dia('2026-11-24');

describe('usosRecientes (2026-11-24)', () => {
  const destinos = [
    {
      ubicacionId: 1,
      vehiculoId: 10,
      placa: 'PMA-3370',
      fecha: dia('2026-11-23'),
    },
    {
      ubicacionId: 1,
      vehiculoId: 10,
      placa: 'PMA-3370',
      fecha: dia('2026-11-25'),
    },
    { ubicacionId: 1, vehiculoId: 11, placa: 'PMA-7895', fecha: HOY },
    {
      ubicacionId: 1,
      vehiculoId: 12,
      placa: 'PMA-7058',
      fecha: dia('2026-10-20'),
    },
    {
      ubicacionId: 2,
      vehiculoId: 11,
      placa: 'PMA-7895',
      fecha: dia('2026-11-23'),
    },
  ];

  it('la capacidad cuenta solo los destinos de hoy: ni ayer ni mañana', () => {
    const { ocupadosHoy } = usosRecientes(destinos, HOY);
    expect(ocupadosHoy.get(1)).toBe(1);
    expect(ocupadosHoy.get(2)).toBeUndefined();
  });

  it('el más reciente por vehículo, del más nuevo al más viejo (mañana primero)', () => {
    const { usos } = usosRecientes(destinos, HOY);
    expect(
      usos
        .get(1)
        ?.map((u) => [u.placa, u.ultimaFecha.toISOString().slice(0, 10)]),
    ).toEqual([
      ['PMA-3370', '2026-11-25'],
      ['PMA-7895', '2026-11-24'],
      ['PMA-7058', '2026-10-20'],
    ]);
  });

  it('el mismo vehículo dos veces hoy en un garaje ocupa un solo lugar', () => {
    const { ocupadosHoy } = usosRecientes(
      [
        { ubicacionId: 3, vehiculoId: 5, placa: 'X', fecha: HOY },
        { ubicacionId: 3, vehiculoId: 5, placa: 'X', fecha: HOY },
      ],
      HOY,
    );
    expect(ocupadosHoy.get(3)).toBe(1);
  });
});
