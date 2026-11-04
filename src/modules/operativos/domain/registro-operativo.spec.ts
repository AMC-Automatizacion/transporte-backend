/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Objetos de valor del dominio
 * Archivo: registro-operativo.spec.ts
 * Responsabilidad: Fijar qué operativos se agrupan con su registro, ahora que todos tienen id.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-10-27
 */
import { esLoteDeRegistro, representanteDeLote } from './registro-operativo';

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

describe('representanteDeLote (2026-11-04, patrulla 5/6 y 8)', () => {
  const codigo = (
    id: number,
    secuencial: number,
    creadoPorRol: string,
    zonalId: number | null = 2,
  ) => ({ id, secuencial, creadoPorRol, zonalId });

  it('en la patrulla, el primer código del dueño', () => {
    expect(
      representanteDeLote(
        [
          codigo(11, 1, 'DMIP_INSPECCIONES'),
          codigo(10, 1, 'DMIP_INSPECCIONES'),
          codigo(20, 1, 'DMIT_INSTRUCTOR'),
        ],
        2,
      )?.id,
    ).toBe(10);
  });

  it('el aporte del DMIT no representa aunque su secuencial sea menor', () => {
    expect(
      representanteDeLote(
        [codigo(12, 2, 'DMIP_INSPECCIONES'), codigo(20, 1, 'DMIT_INSTRUCTOR')],
        2,
      )?.id,
    ).toBe(12);
  });

  it('en el 8, el primero de la zona principal, como siempre', () => {
    expect(
      representanteDeLote(
        [
          codigo(100, 30, 'DMIP_INSPECCIONES', 4),
          codigo(200, 43, 'DMIP_INSPECCIONES', 7),
        ],
        7,
      )?.id,
    ).toBe(200);
  });

  it('sin códigos, nadie', () => {
    expect(representanteDeLote([], null)).toBeUndefined();
  });
});
