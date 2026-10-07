/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Flota · garajes y ubicaciones
 * Archivo: flota-ubicaciones.service.spec.ts
 * Responsabilidad: Verificar que el nombre de una ubicación de flota no se repita.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-10-06
 */

import type { AuditoriaService } from '../../../common/auditoria/auditoria.service';
import { CODIGOS_ERROR } from '../../../common/errors/codigos-error';
import { ReglaNegocioError } from '../../../common/errors/errores-dominio';
import type { FlotaRepository } from '../infrastructure/flota.repository';
import { FlotaService } from './flota.service';

const EXISTENTES = [
  { id: 1, nombre: 'MATRIZ' },
  { id: 3, nombre: 'CALDERÓN' },
];

const armar = () => {
  const crearUbicacion = jest.fn().mockImplementation((nombre: string) =>
    Promise.resolve({
      id: 9,
      nombre,
      activo: true,
      garajeAutorizado: false,
      zonalId: null,
      zonal: null,
    }),
  );
  const actualizarUbicacion = jest
    .fn()
    .mockImplementation((id: number, cambios: { nombre?: string }) =>
      Promise.resolve({
        id,
        nombre: cambios.nombre,
        activo: true,
        garajeAutorizado: true,
        zonalId: null,
        zonal: null,
      }),
    );
  const repositorio = {
    nombresDeUbicaciones: jest.fn().mockResolvedValue(EXISTENTES),
    crearUbicacion,
    actualizarUbicacion,
    buscarUbicacion: jest.fn().mockResolvedValue({
      id: 3,
      nombre: 'CALDERÓN',
      activo: true,
      garajeAutorizado: true,
      zonalId: 3,
      zonal: { id: 3, nombre: 'Zonal Calderón' },
    }),
    ejecutarEnTransaccion: jest
      .fn()
      .mockImplementation((op: (c: unknown) => Promise<unknown>) => op({})),
  };
  const auditoria = {
    registrar: jest.fn().mockResolvedValue(undefined),
    compararCambios: jest.fn().mockReturnValue([{ campo: 'ubic_nombre' }]),
  };
  const servicio = new FlotaService(
    repositorio as unknown as FlotaRepository,
    auditoria as unknown as AuditoriaService,
  );
  return { servicio, crearUbicacion, actualizarUbicacion };
};

describe('FlotaService · nombre único de ubicación (2026-10-06)', () => {
  it('rechaza con 409 un nombre que ya existe sin distinguir tildes ni mayúsculas', async () => {
    const { servicio, crearUbicacion } = armar();

    const intento = servicio.crearUbicacion('  calderon ', 1);

    await expect(intento).rejects.toBeInstanceOf(ReglaNegocioError);
    await expect(intento).rejects.toMatchObject({
      statusCode: 409,
      code: CODIGOS_ERROR.NOMBRE_DUPLICADO,
      message: 'Ya existe una ubicación con ese nombre.',
    });
    expect(crearUbicacion).not.toHaveBeenCalled();
  });

  it('acepta un nombre nuevo', async () => {
    const { servicio, crearUbicacion } = armar();

    await servicio.crearUbicacion('Eloy Alfaro', 1);

    // Desde el 2026-10-07 un garaje dado de alta es AUTORIZADO salvo que se diga lo contrario.
    expect(crearUbicacion).toHaveBeenCalledWith(
      'ELOY ALFARO',
      expect.anything(),
      { garajeAutorizado: true },
    );
  });

  it('respeta garajeAutorizado = false si se indica, y un garaje sin zonal es válido', async () => {
    const { servicio, crearUbicacion } = armar();

    await servicio.crearUbicacion('Bodega', 1, {
      garajeAutorizado: false,
      zonalId: null,
    });

    expect(crearUbicacion).toHaveBeenCalledWith('BODEGA', expect.anything(), {
      garajeAutorizado: false,
      zonalId: null,
    });
  });

  it('al editar, renombrar a otro existente da 409; conservar el propio nombre no', async () => {
    const { servicio, actualizarUbicacion } = armar();

    await expect(
      servicio.actualizarUbicacion(3, { nombre: 'Matriz' }, 1),
    ).rejects.toMatchObject({ code: CODIGOS_ERROR.NOMBRE_DUPLICADO });

    await servicio.actualizarUbicacion(3, { nombre: 'Calderon' }, 1);
    expect(actualizarUbicacion).toHaveBeenCalled();
  });
});
