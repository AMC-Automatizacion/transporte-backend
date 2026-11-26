/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Personal y disponibilidad
 * Archivo: personal.dto.spec.ts
 * Responsabilidad: Fijar que el cargo de una ficha sea un cargo de verdad o quede vacío (B8).
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-24
 *
 * Plan: `docs/PLAN-registro-formulario-configurable.md` (B8). La migración `20261124090000` limpió
 * con la misma regla los cargos que ya había, como «ok».
 */

import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';

import { ActualizarFuncionarioDto } from './personal.dto';

const erroresDeCargo = (cargo: unknown): string[] =>
  validateSync(plainToInstance(ActualizarFuncionarioDto, { cargo }))
    .filter((error) => error.property === 'cargo')
    .flatMap((error) => Object.values(error.constraints ?? {}));

describe('Cargo de la ficha de personal (2026-11-24, B8)', () => {
  it.each(['Agente de control', 'Líder zonal', 'Inspector CCF / ITCC'])(
    'acepta «%s»',
    (cargo) => {
      expect(erroresDeCargo(cargo)).toEqual([]);
    },
  );

  it('acepta vacío o nulo: la pantalla dice «Sin cargo»', () => {
    expect(erroresDeCargo('')).toEqual([]);
    expect(erroresDeCargo(null)).toEqual([]);
  });

  it.each(['ok', '12', 'A1', '...'])('rechaza «%s»', (cargo) => {
    expect(erroresDeCargo(cargo)).toEqual([
      'Escriba el cargo completo (por ejemplo, Agente de control) o déjelo vacío.',
    ]);
  });
});
