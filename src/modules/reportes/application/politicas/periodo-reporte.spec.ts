/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Reportes
 * Archivo: periodo-reporte.spec.ts
 * Responsabilidad: Fijar la validación del periodo y el periodo anterior de igual largo.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-09
 */

import { ValidacionError } from '../../../../common/errors/errores-dominio';
import {
  exigirPeriodo,
  fechasDelPeriodo,
  periodoAnterior,
} from './periodo-reporte';

describe('Periodo de un reporte', () => {
  it('acepta un periodo dentro del tope y cuenta los dos extremos', () => {
    expect(exigirPeriodo('2026-11-01', '2026-11-30', 92)).toEqual({
      desde: '2026-11-01',
      hasta: '2026-11-30',
      dias: 30,
    });
  });

  it('92 días pasan; 93 se rechazan con 400', () => {
    expect(exigirPeriodo('2026-08-10', '2026-11-09', 92).dias).toBe(92);
    expect(() => exigirPeriodo('2026-08-09', '2026-11-09', 92)).toThrow(
      new ValidacionError(
        'El periodo no puede pasar de 92 días (pidió 93). Acórtelo o consulte por partes.',
      ),
    );
  });

  it('rechaza «hasta» antes de «desde» y una fecha que no existe', () => {
    expect(() => exigirPeriodo('2026-11-09', '2026-11-08', 92)).toThrow(
      ValidacionError,
    );
    expect(() => exigirPeriodo('2026-02-30', '2026-03-01', 92)).toThrow(
      '«2026-02-30» no es una fecha válida. Se escribe como AAAA-MM-DD.',
    );
  });

  it('el periodo anterior tiene el mismo largo y termina el día antes', () => {
    expect(
      periodoAnterior({ desde: '2026-11-01', hasta: '2026-11-07' }),
    ).toEqual({ desde: '2026-10-25', hasta: '2026-10-31' });
  });

  it('lista todas las fechas, también al cruzar de mes', () => {
    expect(
      fechasDelPeriodo({ desde: '2026-10-30', hasta: '2026-11-02' }),
    ).toEqual(['2026-10-30', '2026-10-31', '2026-11-01', '2026-11-02']);
  });
});
