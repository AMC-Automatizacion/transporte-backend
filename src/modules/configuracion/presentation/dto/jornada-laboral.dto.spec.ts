/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Jornada laboral
 * Archivo: jornada-laboral.dto.spec.ts
 * Responsabilidad: Fijar la validación de entrada del catálogo de jornadas laborales.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-10-23
 */

import 'reflect-metadata';

import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';

import { GuardarJornadaLaboralDto } from './jornada-laboral.dto';

const errores = async (cuerpo: Record<string, unknown>): Promise<string[]> =>
  (await validate(plainToInstance(GuardarJornadaLaboralDto, cuerpo))).map(
    (fallo) => fallo.property,
  );

describe('GuardarJornadaLaboralDto', () => {
  it('la 24/7 (sin horas) es válida', async () => {
    expect(
      await errores({
        nombre: 'Lunes a Domingo 24/7',
        dias: [1, 2, 3, 4, 5, 6, 7],
      }),
    ).toEqual([]);
  });

  it('la L-V con su horario es válida', async () => {
    expect(
      await errores({
        nombre: 'Lunes a Viernes 8 horas',
        dias: [1, 2, 3, 4, 5],
        horaInicio: '08:00',
        horaFin: '16:00',
      }),
    ).toEqual([]);
  });

  it('rechaza días repetidos, fuera de 1–7 o ninguno, y horas que no son :00/:30', async () => {
    expect(await errores({ nombre: 'Prueba', dias: [1, 1] })).toContain('dias');
    expect(await errores({ nombre: 'Prueba', dias: [0] })).toContain('dias');
    expect(await errores({ nombre: 'Prueba', dias: [] })).toContain('dias');
    expect(
      await errores({
        nombre: 'Prueba',
        dias: [1],
        horaInicio: '08:15',
        horaFin: '16:00',
      }),
    ).toContain('horaInicio');
    expect(await errores({ nombre: 'AB', dias: [1] })).toContain('nombre');
  });
});
