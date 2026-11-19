/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Cierre del cuadro diario
 * Archivo: aporte-compartido.spec.ts
 * Responsabilidad: Fijar que el aporte compartido se mide por registro al cerrar el cuadro.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-10-27
 */
import { faltantesDeAporte, type CandidatoAporte } from './aporte-compartido';

type Rol = 'DMIP_INSPECCIONES' | 'DMIP_OPERATIVOS' | 'DMIT_INSTRUCTOR';

const PATRULLA = {
  nombre: 'PATRULLA ECU NOCTURNA',
  variosPorPersona: true,
  roles: [{ rol: 'DMIT_INSTRUCTOR' as Rol }],
};
const ECU_DIURNA = {
  nombre: 'PATRULLA ECU DIURNA',
  variosPorPersona: false,
  roles: [{ rol: 'DMIT_INSTRUCTOR' as Rol }],
};

const operativo = (
  identificador: string,
  grupoRegistro: string,
  formulario: CandidatoAporte<Rol>['formulario'],
  roles: Rol[],
  origenId: number | null = null,
): CandidatoAporte<Rol> => ({
  identificador,
  grupoRegistro,
  origenId,
  creadoPorRol: roles[0] ?? 'DMIP_INSPECCIONES',
  formulario,
  personal: roles.map((asignadoPorRol) => ({ asignadoPorRol })),
});

describe('faltantesDeAporte · el aporte se mide por registro (2026-10-27)', () => {
  it('la patrulla del 28-OCT con sus INECU del DMIT no deja pendiente a ningún código', () => {
    expect(
      faltantesDeAporte([
        operativo('IGNECU-001-28-OCT-2026', 'p1', PATRULLA, [
          'DMIP_INSPECCIONES',
        ]),
        operativo('ITNECU-001-28-OCT-2026', 'p1', PATRULLA, [
          'DMIP_INSPECCIONES',
        ]),
        operativo('INECU-001-28-OCT-2026', 'p1', PATRULLA, ['DMIT_INSTRUCTOR']),
        operativo('INECU-002-28-OCT-2026', 'p1', PATRULLA, ['DMIT_INSTRUCTOR']),
      ]),
    ).toEqual([]);
  });

  it('una patrulla sin aporte del DMIT nombra a todos sus códigos', () => {
    expect(
      faltantesDeAporte([
        operativo('IGNECU-001', 'p1', PATRULLA, ['DMIP_INSPECCIONES']),
        operativo('ITNECU-001', 'p1', PATRULLA, ['DMIP_INSPECCIONES']),
      ]),
    ).toEqual([
      {
        identificador: 'IGNECU-001',
        formularioNombre: 'PATRULLA ECU NOCTURNA',
        rolCompartido: 'DMIT_INSTRUCTOR',
        creadoPorRol: 'DMIP_INSPECCIONES',
        registro: 'p1',
      },
      {
        identificador: 'ITNECU-001',
        formularioNombre: 'PATRULLA ECU NOCTURNA',
        rolCompartido: 'DMIT_INSTRUCTOR',
        creadoPorRol: 'DMIP_INSPECCIONES',
        registro: 'p1',
      },
    ]);
  });

  it('el aporte de OTRA patrulla no completa esta', () => {
    expect(
      faltantesDeAporte([
        operativo('IGNECU-001', 'p1', PATRULLA, ['DMIP_INSPECCIONES']),
        operativo('INECU-001', 'p2', PATRULLA, ['DMIT_INSTRUCTOR']),
      ]).map((falta) => falta.identificador),
    ).toEqual(['IGNECU-001']);
  });

  it('un formulario de un operativo se sigue midiendo por operativo, aunque compartan id', () => {
    expect(
      faltantesDeAporte([
        operativo('OCECU-001', 'mismo-id', ECU_DIURNA, [
          'DMIP_OPERATIVOS',
          'DMIT_INSTRUCTOR',
        ]),
        operativo('OCECU-002', 'mismo-id', ECU_DIURNA, ['DMIP_OPERATIVOS']),
      ]).map((falta) => falta.identificador),
    ).toEqual(['OCECU-002']);
  });

  it('a quien pone el departamento dueño no cuenta como aporte: se mira el rol que asignó', () => {
    expect(
      faltantesDeAporte([
        operativo('IGNECU-001', 'p1', PATRULLA, [
          'DMIP_INSPECCIONES',
          'DMIP_INSPECCIONES',
        ]),
      ]),
    ).toHaveLength(1);
  });
});
