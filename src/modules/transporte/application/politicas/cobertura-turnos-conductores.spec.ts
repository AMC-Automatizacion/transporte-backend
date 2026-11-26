/**
 * Microservicio: transporte
 * Módulo: Transporte DAF
 * Feature: Turnos de conductores
 * Archivo: cobertura-turnos-conductores.spec.ts
 * Responsabilidad: Verificar los «requeridos» por día de la fila de cobertura.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-24
 */

import { solicitudesPorDia } from './cobertura-turnos-conductores';

const op = (id: number, extra: Record<string, unknown> = {}) => ({
  id,
  fecha: '2026-11-25',
  esLote: false,
  grupoRegistro: null as string | null,
  tipoTransporte: 'DEJAR_Y_RETIRAR',
  estadoTransporte: 'PENDIENTE',
  formulario: { politicaVehiculo: 'OPCIONAL' },
  ...extra,
});

describe('solicitudesPorDia (2026-11-24)', () => {
  it('un registro agrupado cuenta una vez; sueltos, cada uno', () => {
    expect(
      solicitudesPorDia([
        op(1),
        op(2),
        op(3, { esLote: true, grupoRegistro: 'g' }),
        op(4, { esLote: true, grupoRegistro: 'g' }),
      ]),
    ).toEqual({ '2026-11-25': 3 });
  });

  it('propios medios, otra institución y formularios NO_APLICA no piden conductor', () => {
    expect(
      solicitudesPorDia([
        op(1, { tipoTransporte: 'PROPIOS_MEDIOS' }),
        op(2, { tipoTransporte: 'OTRA_INSTITUCION' }),
        op(3, { estadoTransporte: 'PROPIOS_MEDIOS' }),
        op(4, { formulario: { politicaVehiculo: 'NO_APLICA' } }),
      ]),
    ).toEqual({});
  });
});
