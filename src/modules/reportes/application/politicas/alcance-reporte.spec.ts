/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Reportes
 * Archivo: alcance-reporte.spec.ts
 * Responsabilidad: Fijar quién ve qué en los reportes (RN-48) y el texto del chip.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-09
 */

import { RolDepartamental as R } from '@prisma/client';

import { AutorizacionError } from '../../../../common/errors/errores-dominio';
import {
  armarAlcance,
  formulariosDeLaConsulta,
  textoDeFormularios,
  veTodaLaAmc,
  type FormularioDelAlcance,
} from './alcance-reporte';

const formulario = (id: number, numero = id): FormularioDelAlcance => ({
  id,
  numero,
  codigo: `F${numero}`,
  nombre: `FORMULARIO ${numero}`,
  departamento: R.DMIP_INSPECCIONES,
});

describe('Alcance de los reportes', () => {
  it('la Dirección ve toda la AMC; la DAF, solo en transporte', () => {
    expect(veTodaLaAmc('operativos', [R.DIRECTOR])).toBe(true);
    expect(veTodaLaAmc('transporte', [R.DAF])).toBe(true);
    expect(veTodaLaAmc('operativos', [R.DAF])).toBe(false);
    expect(veTodaLaAmc('zonas', [R.DMIP_INSPECCIONES])).toBe(false);
  });

  it('el chip nombra los formularios del departamental, en orden', () => {
    expect(textoDeFormularios([8, 5, 6])).toBe('formularios 5, 6 y 8');
    expect(textoDeFormularios([5, 6])).toBe('formularios 5 y 6');
    expect(textoDeFormularios([7])).toBe('formulario 7');
    expect(armarAlcance(true, [formulario(1)]).texto).toBe('toda la AMC');
  });

  it('sin formularios propios, 403', () => {
    expect(() => armarAlcance(false, [])).toThrow(AutorizacionError);
  });

  describe('los filtros sobre el alcance', () => {
    const inspecciones = armarAlcance(false, [
      formulario(5),
      formulario(6),
      formulario(8),
    ]);

    it('sin filtros, todos los del alcance', () => {
      expect(formulariosDeLaConsulta(inspecciones, {})).toEqual([5, 6, 8]);
    });

    it('un formulario propio acota a ese', () => {
      expect(
        formulariosDeLaConsulta(inspecciones, { formularioId: 6 }),
      ).toEqual([6]);
    });

    it('un formulario ajeno es 403, no una lista vacía', () => {
      expect(() =>
        formulariosDeLaConsulta(inspecciones, { formularioId: 1 }),
      ).toThrow(
        new AutorizacionError(
          'FORMULARIO_NO_AUTORIZADO',
          'Ese formulario no está en su alcance (formularios 5, 6 y 8).',
        ),
      );
    });

    it('filtrar por departamento es solo de quien ve toda la AMC', () => {
      expect(() =>
        formulariosDeLaConsulta(inspecciones, {
          departamento: R.DMIP_OPERATIVOS,
        }),
      ).toThrow(AutorizacionError);
      const direccion = armarAlcance(true, [formulario(1), formulario(5)]);
      expect(
        formulariosDeLaConsulta(direccion, { departamento: R.DMIP_OPERATIVOS }),
      ).toEqual([1, 5]);
    });
  });
});
