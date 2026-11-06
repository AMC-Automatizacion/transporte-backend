/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Parámetros de política
 * Archivo: actualizar-parametros.dto.spec.ts
 * Responsabilidad: Fijar el contrato del guardado de varios parámetros y su respuesta.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-10-24
 */

import 'reflect-metadata';

import { TipoParametro, type ParametroPolitica } from '@prisma/client';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';

import { ActualizarParametrosDto } from './actualizar-parametros.dto';
import { aParametroResponse } from './parametro-response.dto';

const errores = (cuerpo: unknown): string[] =>
  validateSync(plainToInstance(ActualizarParametrosDto, cuerpo), {
    whitelist: true,
    forbidNonWhitelisted: true,
  }).flatMap((error) => [
    ...Object.values(error.constraints ?? {}),
    ...(error.children ?? []).flatMap((hijo) =>
      (hijo.children ?? []).flatMap((nieto) =>
        Object.values(nieto.constraints ?? {}),
      ),
    ),
  ]);

describe('ActualizarParametrosDto', () => {
  it('admite una lista de clave y valor', () => {
    expect(
      errores({ cambios: [{ clave: 'JORNADA_MAXIMA_HORAS', valor: '10' }] }),
    ).toEqual([]);
  });

  it('exige al menos un cambio', () => {
    expect(errores({ cambios: [] })).toContain(
      'Indique al menos un parámetro por guardar.',
    );
  });

  it('cada cambio exige su valor y no admite campos de más', () => {
    expect(errores({ cambios: [{ clave: 'X', valor: '' }] })).toContain(
      'Indique el nuevo valor del parámetro.',
    );
    expect(
      errores({ cambios: [{ clave: 'X', valor: '1', minimo: '0' }] }),
    ).not.toEqual([]);
  });
});

describe('aParametroResponse (2026-10-24)', () => {
  const fila = {
    id: 1,
    clave: 'PERIODO_EQUIDAD',
    valor: 'MENSUAL',
    tipo: TipoParametro.TEXTO,
    descripcion: 'Equidad',
    unidad: null,
    minimo: null,
    maximo: null,
    valorSiembra: 'SEMANAL',
    modificadoPor: 14,
    modificadoEn: new Date('2026-10-21T13:47:00Z'),
  } as ParametroPolitica;

  it('lleva la siembra, las opciones y el nombre de quien lo modificó', () => {
    expect(aParametroResponse(fila, { 14: 'Ana Pérez' })).toEqual(
      expect.objectContaining({
        valorSiembra: 'SEMANAL',
        opciones: ['SEMANAL', 'QUINCENAL', 'MENSUAL'],
        modificadoPor: 14,
        modificadoPorNombre: 'Ana Pérez',
      }),
    );
  });

  it('sin nombre conocido o sin modificación, null', () => {
    expect(aParametroResponse(fila).modificadoPorNombre).toBeNull();
    expect(
      aParametroResponse({ ...fila, modificadoPor: null }, { 14: 'Ana' })
        .modificadoPorNombre,
    ).toBeNull();
  });
});
