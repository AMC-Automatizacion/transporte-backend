/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Aprobación de la Jornada del Día
 * Archivo: aporte-faltante.spec.ts
 * Responsabilidad: Fijar qué aporte pendiente ve cada Aprobador y con qué detalle (RN-48).
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-16
 */
import { RolDepartamental } from '@prisma/client';

import type { FaltaDeAporte } from '../../cuadro-diario/domain/aporte-compartido';
import { aporteFaltanteDe, motivoNoAprobarPorAporte } from './aporte-faltante';

const { DMIP_INSPECCIONES, DMIP_OPERATIVOS, DMIT_INSTRUCTOR } =
  RolDepartamental;

const falta = (
  identificador: string,
  registro: string,
  formularioNombre: string,
  creadoPorRol: RolDepartamental,
): FaltaDeAporte<RolDepartamental> => ({
  identificador,
  registro,
  formularioNombre,
  creadoPorRol,
  rolCompartido: DMIT_INSTRUCTOR,
});

/** El cierre del 17-NOV antes de la corrección: la patrulla y el OCECU sin aporte del DMIT. */
const DEL_17_NOV = [
  falta(
    'IGNECU-001-17-NOV-2026',
    'p1',
    'PATRULLA ECU NOCTURNA',
    DMIP_INSPECCIONES,
  ),
  falta(
    'INECU-001-17-NOV-2026',
    'p1',
    'PATRULLA ECU NOCTURNA',
    DMIP_INSPECCIONES,
  ),
  falta(
    'ITNECU-001-17-NOV-2026',
    'p1',
    'PATRULLA ECU NOCTURNA',
    DMIP_INSPECCIONES,
  ),
  falta('OCECU-001-17-NOV-2026', 'o1', 'PATRULLA ECU DIURNA', DMIP_OPERATIVOS),
];

describe('aporteFaltanteDe · cada Aprobador ve lo suyo', () => {
  it('Inspecciones: su patrulla, con sus códigos, como UN operativo', () => {
    expect(aporteFaltanteDe(DEL_17_NOV, DMIP_INSPECCIONES)).toEqual({
      texto:
        'Falta el personal que aporta DMIT · Instrucción en 1 operativo de formulario compartido: IGNECU-001-17-NOV-2026, INECU-001-17-NOV-2026, ITNECU-001-17-NOV-2026 (PATRULLA ECU NOCTURNA).',
      operativos: 1,
      detalle: [
        {
          departamento: 'DMIT · Instrucción',
          formulario: 'PATRULLA ECU NOCTURNA',
          identificadores: [
            'IGNECU-001-17-NOV-2026',
            'INECU-001-17-NOV-2026',
            'ITNECU-001-17-NOV-2026',
          ],
          operativos: 1,
        },
      ],
    });
  });

  it('Operativos: solo su OCECU, nada de la patrulla de Inspecciones', () => {
    const aviso = aporteFaltanteDe(DEL_17_NOV, DMIP_OPERATIVOS);

    expect(aviso?.texto).toContain('OCECU-001-17-NOV-2026');
    expect(aviso?.texto).not.toContain('IGNECU');
    expect(aviso?.operativos).toBe(1);
  });

  it('el DMIT: los formularios y cuántos operativos esperan, sin códigos ajenos', () => {
    const aviso = aporteFaltanteDe(DEL_17_NOV, DMIT_INSTRUCTOR);

    expect(aviso).toEqual({
      texto:
        '2 operativos de formulario compartido esperan el personal que aporta DMIT · Instrucción: PATRULLA ECU NOCTURNA (1), PATRULLA ECU DIURNA (1).',
      operativos: 2,
      // Al que aporta, sin los códigos ajenos (RN-48).
      detalle: [
        {
          departamento: 'DMIT · Instrucción',
          formulario: 'PATRULLA ECU NOCTURNA',
          identificadores: [],
          operativos: 1,
        },
        {
          departamento: 'DMIT · Instrucción',
          formulario: 'PATRULLA ECU DIURNA',
          identificadores: [],
          operativos: 1,
        },
      ],
    });
    expect(aviso?.texto).not.toMatch(/ECU-0/);
  });

  it('sin faltantes, o de otros departamentos, no hay aviso', () => {
    expect(aporteFaltanteDe([], DMIP_OPERATIVOS)).toBeNull();
    expect(
      aporteFaltanteDe(
        [falta('IGNECU-001', 'p1', 'PATRULLA ECU NOCTURNA', DMIP_INSPECCIONES)],
        DMIP_OPERATIVOS,
      ),
    ).toBeNull();
  });

  it('el 409 repite la observación y dice que se devuelva', () => {
    const aviso = aporteFaltanteDe(DEL_17_NOV, DMIP_OPERATIVOS);

    expect(motivoNoAprobarPorAporte(aviso!)).toMatch(
      /^Falta el personal .* No se puede aprobar: devuelva la jornada con esta observación para que se complete\.$/,
    );
  });
});
