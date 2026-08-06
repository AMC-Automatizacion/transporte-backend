/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Manejo de errores
 * Archivo: errores-dominio.spec.ts
 * Responsabilidad: Verificar que cada error lleva su estado HTTP y su código.
 * Desarrollador: Steven Matute
 * Fecha: 2026-08-05
 */

import { ApplicationError } from './application.error';
import { CODIGOS_ERROR } from './codigos-error';
import {
  AutorizacionError,
  ConflictoConcurrenciaError,
  RecursoNoEncontradoError,
  ReglaNegocioError,
  ValidacionError,
  VentanaCerradaError,
} from './errores-dominio';

describe('Jerarquía de errores', () => {
  it('todos heredan de ApplicationError, para que el filtro los reconozca', () => {
    const errores = [
      new ValidacionError('x'),
      new AutorizacionError(CODIGOS_ERROR.ROL_NO_AUTORIZADO, 'x'),
      new RecursoNoEncontradoError('x'),
      new ReglaNegocioError(CODIGOS_ERROR.PATRULLA_CONSECUTIVA, 'x'),
      new ConflictoConcurrenciaError('x'),
      new VentanaCerradaError('x'),
    ];
    for (const error of errores) {
      expect(error).toBeInstanceOf(ApplicationError);
    }
  });

  it('asigna el estado HTTP de FASE4 §13.1', () => {
    expect(new ValidacionError('x').statusCode).toBe(400);
    expect(
      new AutorizacionError(CODIGOS_ERROR.ROL_NO_AUTORIZADO, 'x').statusCode,
    ).toBe(403);
    expect(new RecursoNoEncontradoError('x').statusCode).toBe(404);
    expect(
      new ReglaNegocioError(CODIGOS_ERROR.PATRULLA_CONSECUTIVA, 'x').statusCode,
    ).toBe(409);
    expect(new ConflictoConcurrenciaError('x').statusCode).toBe(409);
    expect(new VentanaCerradaError('x').statusCode).toBe(423);
  });

  it('la ventana cerrada usa 423 y no 403: el rol tiene permiso, no tiene el momento', () => {
    const error = new VentanaCerradaError(
      'La ventana de carga de su departamento cerró a las 15H00.',
    );
    expect(error.statusCode).toBe(423);
    expect(error.code).toBe(CODIGOS_ERROR.VENTANA_CARGA_CERRADA);
  });

  it('conserva el código y los detalles que recibe', () => {
    const error = new ReglaNegocioError(
      CODIGOS_ERROR.PATRULLA_CONSECUTIVA,
      'BENAVIDES FERNANDO salió en patrulla ayer.',
      { funcionarioId: 118, fechaUltimaPatrulla: '2026-07-30' },
    );
    expect(error.code).toBe('PATRULLA_CONSECUTIVA');
    expect(error.message).toContain('BENAVIDES FERNANDO');
    expect(error.details).toEqual({
      funcionarioId: 118,
      fechaUltimaPatrulla: '2026-07-30',
    });
  });

  it('declara los quince códigos de la guía §11.3, más el que agregó M-15', () => {
    // La guía §11.3 enumera quince. `AREA_NO_ADMITIDA` es el decimosexto: el plan exige
    // responder 409 cuando la persona es de un área que el formulario no admite, y
    // ninguno de los quince describe ese rechazo. Ver M15_ASIGNACION_PERSONAL.md §4.
    expect(Object.keys(CODIGOS_ERROR)).toHaveLength(16);
    expect(CODIGOS_ERROR.AREA_NO_ADMITIDA).toBe('AREA_NO_ADMITIDA');
  });
});
