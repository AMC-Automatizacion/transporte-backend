/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Manejo de errores
 * Archivo: errores-dominio.spec.ts
 * Responsabilidad: Verificar que cada error lleva su estado HTTP y su código.
 * Desarrollador: Jose Sosa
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

  it('declara los quince códigos de la guía §11.3, más los seis que se agregaron después', () => {
    // La guía §11.3 enumera quince. `AREA_NO_ADMITIDA` es el decimosexto: el plan exige
    // responder 409 cuando la persona es de un área que el formulario no admite, y
    // ninguno de los quince describe ese rechazo. Ver M15_ASIGNACION_PERSONAL.md §4.
    //
    // El diecisiete y el dieciocho llegaron con el adicional del día, el 2026-08-20, y van
    // separados aunque nazcan del mismo vínculo: la pantalla reacciona distinto a cada uno.
    //
    // El diecinueve, `AUTH_NO_DISPONIBLE`, es del 2026-08-21 y **no habla del negocio sino
    // de una dependencia**. Existe porque sin él el fallo de Auth caía en el genérico y la
    // pantalla mostraba «No se pudo completar la operación» en lugar del motivo redactado.
    // El veinte, `APORTE_COMPARTIDO_PENDIENTE`, es del 2026-08-25: la patrulla compartida
    // que se cierra sin el personal que aporta el otro departamento. Es el ESPEJO de
    // `CUPO_COMPARTIDO_SUPERADO` —aquél sobra, éste falta— y por eso no se reutiliza:
    // uno se corrige quitando a alguien y el otro añadiéndolo.
    // El veintiuno, `VEHICULO_OCUPADO`, es del 2026-08-28 y cierra RN-DAF-01: hasta esa
    // fecha la misma placa podía servir a varios operativos cruzados sin ningún aviso.
    // Es el ESPEJO de `SOLAPAMIENTO_HORARIO` sobre un activo en lugar de una persona, y
    // se separa por lo mismo que los dos anteriores: uno se corrige cambiando de
    // conductor y el otro cambiando de vehículo, que son dos desplegables distintos.
    expect(Object.keys(CODIGOS_ERROR)).toHaveLength(21);
    expect(CODIGOS_ERROR.VEHICULO_OCUPADO).toBe('VEHICULO_OCUPADO');
    expect(CODIGOS_ERROR.APORTE_COMPARTIDO_PENDIENTE).toBe(
      'APORTE_COMPARTIDO_PENDIENTE',
    );
    expect(CODIGOS_ERROR.AREA_NO_ADMITIDA).toBe('AREA_NO_ADMITIDA');
    expect(CODIGOS_ERROR.ADICIONAL_NO_ENCADENABLE).toBe(
      'ADICIONAL_NO_ENCADENABLE',
    );
    expect(CODIGOS_ERROR.OPERATIVO_CON_ADICIONALES).toBe(
      'OPERATIVO_CON_ADICIONALES',
    );
    expect(CODIGOS_ERROR.AUTH_NO_DISPONIBLE).toBe('AUTH_NO_DISPONIBLE');
  });
});
