/**
 * App: Transporte
 * Módulo: Transporte (DAF)
 * Feature: Planificar el día · Vehículos de hoy
 * Archivo: conductor-del-dia.spec.ts
 * Responsabilidad: Fijar cuándo vale el conductor del día de un vehículo y el motivo cuando no.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-12-02
 */

import {
  motivoConductorDelDia,
  type DatosConductorDelDia,
} from './conductor-del-dia';

const datos = (
  cambios: Partial<DatosConductorDelDia> = {},
): DatosConductorDelDia => ({
  pares: [{ vehiculoId: 11, conductorId: 1 }],
  salen: new Set([11, 12]),
  placaDe: new Map([
    [11, 'PMA-0011'],
    [12, 'PMA-0012'],
  ]),
  conductores: new Map([
    [1, 'Kevin Escaleras'],
    [2, 'Marco Toapanta'],
  ]),
  turnos: new Map([
    [1, 'DIA'],
    [2, 'NOCHE'],
  ]),
  ausentes: new Set(),
  ...cambios,
});

describe('motivoConductorDelDia', () => {
  it('un conductor con turno en un vehículo que sale vale, aunque no sea su habitual', () => {
    expect(motivoConductorDelDia(datos())).toBeNull();
    expect(
      motivoConductorDelDia(
        datos({
          pares: [
            { vehiculoId: 11, conductorId: 2 },
            { vehiculoId: 12, conductorId: 1 },
          ],
        }),
      ),
    ).toBeNull();
  });

  it('el vehículo que no sale no lleva conductor', () => {
    expect(
      motivoConductorDelDia(datos({ salen: new Set([12]) }))?.mensaje,
    ).toBe('PMA-0011 no sale ese día: no se le asigna conductor.');
  });

  it('sin turno con servicio (libre o sin turno) o ausente, no conduce', () => {
    expect(
      motivoConductorDelDia(datos({ turnos: new Map([[1, 'LIBRE']]) }))
        ?.mensaje,
    ).toBe(
      'Kevin Escaleras no tiene turno publicado ese día: no puede conducir PMA-0011.',
    );
    expect(
      motivoConductorDelDia(datos({ turnos: new Map() }))?.mensaje,
    ).toContain('no tiene turno');
    expect(
      motivoConductorDelDia(datos({ ausentes: new Set([1]) }))?.mensaje,
    ).toBe('Kevin Escaleras está ausente ese día: no puede conducir PMA-0011.');
  });

  it('un conductor, un vehículo; un vehículo, un conductor', () => {
    expect(
      motivoConductorDelDia(
        datos({
          pares: [
            { vehiculoId: 11, conductorId: 1 },
            { vehiculoId: 12, conductorId: 1 },
          ],
        }),
      )?.mensaje,
    ).toBe(
      'Kevin Escaleras ya conduce PMA-0011 ese día: un conductor, un vehículo.',
    );
    expect(
      motivoConductorDelDia(
        datos({
          pares: [
            { vehiculoId: 11, conductorId: 1 },
            { vehiculoId: 11, conductorId: 2 },
          ],
        }),
      )?.mensaje,
    ).toBe('PMA-0011 tiene dos conductores: elija uno.');
  });

  it('un conductor dado de baja no conduce', () => {
    expect(
      motivoConductorDelDia(datos({ conductores: new Map() }))?.mensaje,
    ).toBe('El conductor de PMA-0011 no existe o está dado de baja.');
  });
});
