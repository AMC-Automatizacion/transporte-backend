/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Políticas de descanso
 * Archivo: descanso-conductor.policy.spec.ts
 * Responsabilidad: Verificar las dos reglas que protegen a quien conduce.
 * Desarrollador: Steven Matute
 * Fecha: 2026-08-06
 */

import { CODIGOS_ERROR } from '../../../../common/errors/codigos-error';
import { verificarDescansoConductor } from './descanso-conductor.policy';

const dia = (texto: string): Date => new Date(`${texto}T00:00:00.000Z`);
const MIERCOLES = dia('2026-08-05');

const contexto = (esPatrulla = true) => ({
  fecha: MIERCOLES,
  esPatrulla,
  diasDescansoPatrulla: 1,
});

describe('verificarDescansoConductor', () => {
  it('un conductor sin antecedentes es elegible', () => {
    expect(
      verificarDescansoConductor({ nombre: 'VIVANCO JORGE' }, contexto()),
    ).toEqual({ elegible: true });
  });

  it('el conductor ausente no es elegible, con la fecha de retorno', () => {
    const veredicto = verificarDescansoConductor(
      {
        nombre: 'VIVANCO JORGE',
        ausencia: { estado: 'VACACIONES', hasta: dia('2026-08-15') },
      },
      contexto(),
    );

    expect(veredicto.codigo).toBe(CODIGOS_ERROR.PERSONA_NO_DISPONIBLE);
    expect(veredicto.motivo).toContain('VIVANCO JORGE');
    expect(veredicto.motivo).toContain('2026-08-15');
  });

  it('RN-44 · quien condujo en patrulla el día anterior no repite', () => {
    const veredicto = verificarDescansoConductor(
      { nombre: 'VIVANCO JORGE', ultimaPatrulla: dia('2026-08-04') },
      contexto(),
    );

    expect(veredicto.codigo).toBe(CODIGOS_ERROR.CONDUCTOR_PATRULLA_CONSECUTIVA);
    expect(veredicto.motivo).toContain('el día anterior');
  });

  it('la regla solo aplica si el operativo es de patrulla', () => {
    const veredicto = verificarDescansoConductor(
      { nombre: 'VIVANCO JORGE', ultimaPatrulla: dia('2026-08-04') },
      contexto(false),
    );

    expect(veredicto.elegible).toBe(true);
  });

  it('con dos días de por medio ya puede conducir en patrulla', () => {
    const veredicto = verificarDescansoConductor(
      { nombre: 'VIVANCO JORGE', ultimaPatrulla: dia('2026-08-03') },
      contexto(),
    );

    expect(veredicto.elegible).toBe(true);
  });

  it('la ausencia pesa más que la patrulla consecutiva', () => {
    const veredicto = verificarDescansoConductor(
      {
        nombre: 'VIVANCO JORGE',
        ausencia: { estado: 'PERMISO', hasta: dia('2026-08-06') },
        ultimaPatrulla: dia('2026-08-04'),
      },
      contexto(),
    );

    expect(veredicto.codigo).toBe(CODIGOS_ERROR.PERSONA_NO_DISPONIBLE);
  });
});
