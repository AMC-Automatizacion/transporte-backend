/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Ventanas de carga
 * Archivo: ventana.dto.spec.ts
 * Responsabilidad: Fijar las validaciones del contrato de administración de ventanas.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-10-07
 */

import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';

import { ActualizarVentanaDto, ConsultarJornadaDto } from './ventana.dto';

const errores = async (cuerpo: Record<string, unknown>): Promise<string[]> => {
  const resultado = await validate(
    plainToInstance(ActualizarVentanaDto, cuerpo),
  );
  return resultado.flatMap((error) => Object.values(error.constraints ?? {}));
};

describe('ActualizarVentanaDto', () => {
  it.each([
    ['16:30', '16:30'],
    ['17:00', '16:30'],
  ])('rechaza apertura %s con cierre %s', async (horaApertura, horaCierre) => {
    expect(await errores({ horaApertura, horaCierre })).toContain(
      'La hora de cierre debe ser posterior a la de apertura.',
    );
  });

  it('admite un cierre posterior a la apertura', async () => {
    expect(
      await errores({ horaApertura: '07:00', horaCierre: '16:30' }),
    ).toEqual([]);
  });

  it('admite el cierre sin apertura', async () => {
    expect(await errores({ horaApertura: null, horaCierre: '16:30' })).toEqual(
      [],
    );
  });

  it.each(['DIARIO', 'LABORABLE', 'SIN_RESTRICCION'])(
    'admite el tipo %s',
    async (tipo) => {
      expect(await errores({ tipo })).toEqual([]);
    },
  );

  it.each(['SEMANAL', 'INTERVALO', 'OTRO'])(
    'rechaza el tipo %s',
    async (tipo) => {
      expect(await errores({ tipo })).toContain(
        'El tipo de ventana admite estos valores: DIARIO, LABORABLE, SIN_RESTRICCION.',
      );
    },
  );
});

/*
  `GET /ventanas/jornada?fecha=` (2026-12-01). La fecha de la jornada es de calendario y obligatoria.
  Se prueba el patrón de verdad: una barra invertida perdida lo convertía en «d{4}» y el endpoint
  rechazaba toda fecha con 400.
*/
describe('ConsultarJornadaDto', () => {
  const erroresDe = async (consulta: object): Promise<string[]> =>
    (await validate(plainToInstance(ConsultarJornadaDto, consulta))).flatMap(
      (error) => Object.values(error.constraints ?? {}),
    );

  it.each(['2026-12-02', '2027-01-31', '2026-02-09'])(
    'admite la fecha de calendario %s',
    async (fecha) => {
      expect(await erroresDe({ fecha })).toEqual([]);
      expect(await erroresDe({ fecha, rol: 'DMIT_INSTRUCTOR' })).toEqual([]);
    },
  );

  it.each([
    undefined,
    '',
    '2026-13-01',
    '2026-12-32',
    '02/12/2026',
    'dddd-01-01',
  ])('rechaza %s con un mensaje que dice el formato', async (fecha) => {
    expect(await erroresDe({ fecha })).toContain(
      'La fecha de la jornada se escribe como AAAA-MM-DD.',
    );
  });

  it('un rol que no es del cuadro se rechaza', async () => {
    expect(await erroresDe({ fecha: '2026-12-02', rol: 'OTRO' })).toContain(
      'El rol indicado no es un rol del Cuadro de Colores.',
    );
  });
});
