/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Objetos de valor del dominio
 * Archivo: registro-operativo.spec.ts
 * Responsabilidad: Fijar qué operativos se agrupan con su registro, ahora que todos tienen id.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-10-27
 */
import { esLoteDeRegistro } from './registro-operativo';

describe('esLoteDeRegistro (2026-10-27)', () => {
  const operativo = (variosPorPersona: boolean, origenId: number | null) => ({
    origenId,
    formulario: { variosPorPersona },
  });

  it('un formulario de varios por persona (patrulla 5/6 u 8) es lote', () => {
    expect(esLoteDeRegistro(operativo(true, null))).toBe(true);
  });

  it('un formulario de un operativo (1, 2…) va suelto, aunque tenga id de registro', () => {
    expect(esLoteDeRegistro(operativo(false, null))).toBe(false);
  });

  it('el adicional va siempre suelto', () => {
    expect(esLoteDeRegistro(operativo(true, 500))).toBe(false);
    expect(esLoteDeRegistro(operativo(false, 500))).toBe(false);
  });
});
