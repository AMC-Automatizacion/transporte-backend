/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Aprobación de la Jornada del Día
 * Archivo: personal-minimo.spec.ts
 * Responsabilidad: Probar qué operativos sin personal impiden aprobar la jornada.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-12-08
 */

import type { RolDepartamental } from '@prisma/client';

import {
  motivoNoAprobarSinPersonal,
  motivoNoEnviarSinPersonal,
  sinPersonalDe,
  type CandidatoPersonalMinimo,
} from './personal-minimo';

const operativo = (
  identificador: string,
  personas: number,
  parcial: Partial<CandidatoPersonalMinimo> & {
    rolDueno?: RolDepartamental;
  } = {},
): CandidatoPersonalMinimo => ({
  identificador,
  grupoRegistro: `g-${identificador}`,
  origenId: null,
  personas,
  ...parcial,
  formulario: {
    variosPorPersona: false,
    rolDueno: parcial.rolDueno ?? 'DMIP_OPERATIVOS',
    ...parcial.formulario,
  },
});

describe('Personal mínimo para aprobar (2026-12-08)', () => {
  it('con al menos una persona en cada operativo de la Unidad de Operativos, no hay aviso', () => {
    expect(
      sinPersonalDe(
        [operativo('OCF-001', 1), operativo('OCL-001', 2)],
        'DMIP_OPERATIVOS',
      ),
    ).toBeNull();
  });

  it('nombra los operativos de sus formularios que no tienen a nadie (1 a 4)', () => {
    const aviso = sinPersonalDe(
      [
        operativo('OCF-001', 0),
        operativo('OCL-001', 1),
        operativo('OCPMO-001', 0),
        operativo('OCECU-001', 0),
      ],
      'DMIP_OPERATIVOS',
    );
    expect(aviso).toEqual({
      texto:
        '3 operativos no tienen personal asignado: OCF-001, OCPMO-001, OCECU-001.',
      operativos: ['OCF-001', 'OCPMO-001', 'OCECU-001'],
    });
    expect(motivoNoAprobarSinPersonal(aviso!)).toContain(
      'cada operativo debe tener al menos una persona',
    );
    expect(motivoNoEnviarSinPersonal(aviso!)).toBe(
      '3 operativos no tienen personal asignado: OCF-001, OCPMO-001, OCECU-001. No se puede enviar a aprobación: asigne al menos una persona a cada operativo.',
    );
  });

  it('en el 4 basta una persona de cualquier área: la cuenta no mira el área', () => {
    expect(
      sinPersonalDe([operativo('OCECU-001', 1)], 'DMIP_OPERATIVOS'),
    ).toBeNull();
  });

  it('un solo operativo se dice en singular', () => {
    expect(
      sinPersonalDe([operativo('OCF-002', 0)], 'DMIP_OPERATIVOS')?.texto,
    ).toBe('El operativo OCF-002 no tiene personal asignado.');
  });

  it('solo los formularios del departamento: un operativo ajeno sin personal no cuenta', () => {
    expect(
      sinPersonalDe(
        [operativo('DMIT-OC-001', 0, { rolDueno: 'DMIT_INSTRUCTOR' })],
        'DMIP_OPERATIVOS',
      ),
    ).toBeNull();
  });

  it('por el momento solo la Unidad de Operativos: los demás departamentos no lo exigen', () => {
    expect(
      sinPersonalDe(
        [operativo('DMIT-OC-001', 0, { rolDueno: 'DMIT_INSTRUCTOR' })],
        'DMIT_INSTRUCTOR',
      ),
    ).toBeNull();
    expect(
      sinPersonalDe(
        [operativo('INSP-001', 0, { rolDueno: 'DMIP_INSPECCIONES' })],
        'DMIP_INSPECCIONES',
      ),
    ).toBeNull();
  });

  it('cuenta registros: un registro agrupado con personal en alguno de sus códigos está completo', () => {
    const lote = {
      grupoRegistro: 'lote-1',
      formulario: {
        variosPorPersona: true,
        rolDueno: 'DMIP_OPERATIVOS' as const,
      },
    };
    expect(
      sinPersonalDe(
        [operativo('A-001', 0, lote), operativo('A-002', 1, lote)],
        'DMIP_OPERATIVOS',
      ),
    ).toBeNull();
  });
});
