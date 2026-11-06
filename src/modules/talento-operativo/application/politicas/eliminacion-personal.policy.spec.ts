/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Maestro de personal
 * Archivo: eliminacion-personal.policy.spec.ts
 * Responsabilidad: Fijar cuándo una ficha se puede eliminar y cómo se redacta el motivo.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-06
 */

import {
  SIN_RELACIONES,
  motivoNoEliminable,
} from './eliminacion-personal.policy';

describe('motivoNoEliminable', () => {
  it('sin ninguna relación, se puede eliminar', () => {
    expect(motivoNoEliminable(SIN_RELACIONES)).toBeNull();
  });

  it('un solo operativo, en singular', () => {
    expect(motivoNoEliminable({ ...SIN_RELACIONES, operativos: 1 })).toBe(
      'Tiene 1 operativo. Desactívelo en su lugar.',
    );
  });

  it('nombra solo lo que tiene, con comas y «y»', () => {
    expect(
      motivoNoEliminable({
        ...SIN_RELACIONES,
        operativos: 12,
        ordenes: 3,
        historial: 5,
      }),
    ).toBe(
      'Tiene 12 operativos, 3 órdenes de servicio y 5 jornadas en el historial. Desactívelo en su lugar.',
    );
  });

  it('la cuenta de usuario sola también impide', () => {
    expect(motivoNoEliminable({ ...SIN_RELACIONES, cuenta: true })).toBe(
      'Tiene una cuenta de usuario vinculada. Desactívelo en su lugar.',
    );
  });

  it('los turnos de cobertura impiden, en singular y en plural', () => {
    expect(motivoNoEliminable({ ...SIN_RELACIONES, coberturas: 1 })).toBe(
      'Tiene 1 turno de cobertura. Desactívelo en su lugar.',
    );
    expect(
      motivoNoEliminable({ ...SIN_RELACIONES, coberturas: 20, cuenta: true }),
    ).toBe(
      'Tiene 20 turnos de cobertura y una cuenta de usuario vinculada. Desactívelo en su lugar.',
    );
  });

  it('una orden y una jornada, en singular', () => {
    expect(
      motivoNoEliminable({ ...SIN_RELACIONES, ordenes: 1, historial: 1 }),
    ).toBe(
      'Tiene 1 orden de servicio y 1 jornada en el historial. Desactívelo en su lugar.',
    );
  });
});
