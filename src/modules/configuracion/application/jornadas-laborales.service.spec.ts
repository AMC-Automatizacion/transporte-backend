/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Jornada laboral
 * Archivo: jornadas-laborales.service.spec.ts
 * Responsabilidad: Fijar las reglas del catálogo de jornadas laborales.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-10-23
 */

import { RolDepartamental } from '@prisma/client';

import { ValidacionError } from '../../../common/errors/errores-dominio';
import { JornadasLaboralesService } from './jornadas-laborales.service';

const AUTOR = { usuarioId: 5, rol: RolDepartamental.ADMINISTRADOR };

const jornada = (cambios: Record<string, unknown> = {}) => ({
  id: 1,
  nombre: 'Lunes a Viernes 8 horas',
  dias: [1, 2, 3, 4, 5],
  horaInicio: '08:00',
  horaFin: '16:00',
  activo: true,
  _count: { funcionarios: 3, conductores: 1 },
  ...cambios,
});

const armar = (opciones: { repetida?: boolean } = {}) => {
  const repositorio = {
    listar: jest.fn().mockResolvedValue([jornada()]),
    buscar: jest.fn().mockResolvedValue(jornada()),
    buscarPorNombre: jest
      .fn()
      .mockResolvedValue(opciones.repetida ? jornada() : null),
    crear: jest.fn().mockResolvedValue(jornada({ id: 9 })),
    actualizar: jest.fn().mockResolvedValue(jornada({ activo: false })),
    ejecutarEnTransaccion: jest.fn((trabajo: (c: unknown) => unknown) =>
      trabajo({}),
    ),
  };
  const auditoria = {
    registrar: jest.fn().mockResolvedValue(undefined),
    compararCambios: jest
      .fn()
      .mockReturnValue([{ campo: 'jorl_activo', valorNuevo: 'false' }]),
  };
  const servicio = new JornadasLaboralesService(
    repositorio as never,
    auditoria as never,
  );
  return { servicio, repositorio, auditoria };
};

describe('JornadasLaboralesService', () => {
  it('crea una jornada con los días ordenados y sin repetir, y la audita', async () => {
    const { servicio, repositorio, auditoria } = armar();

    await servicio.crear(
      {
        nombre: '  Fin de  semana ',
        dias: [7, 6, 6],
        horaInicio: null,
        horaFin: null,
      },
      AUTOR,
    );

    expect(repositorio.crear).toHaveBeenCalledWith(
      {
        nombre: 'Fin de semana',
        dias: [6, 7],
        horaInicio: null,
        horaFin: null,
      },
      5,
      expect.anything(),
    );
    expect(auditoria.registrar).toHaveBeenCalledWith(
      expect.objectContaining({
        entidad: 't_jornada_laboral',
        accion: 'CREAR',
      }),
      expect.anything(),
    );
  });

  it('rechaza un nombre que ya existe', async () => {
    const { servicio, repositorio } = armar({ repetida: true });

    await expect(
      servicio.crear(
        {
          nombre: 'lunes a viernes 8 horas',
          dias: [1],
          horaInicio: null,
          horaFin: null,
        },
        AUTOR,
      ),
    ).rejects.toThrow('Ya existe una jornada laboral llamada');
    expect(repositorio.crear).not.toHaveBeenCalled();
  });

  it.each([
    [{ dias: [] }, 'al menos un día'],
    [{ dias: [8] }, 'al menos un día'],
    [{ horaInicio: '08:00', horaFin: null }, 'las dos horas'],
    [{ horaInicio: '08:15', horaFin: '16:00' }, 'en punto o y media'],
    [{ horaInicio: '08:00', horaFin: '08:00' }, 'no pueden ser la misma'],
  ])('rechaza %o', async (cambios, mensaje) => {
    const { servicio } = armar();

    const fallo = servicio.crear(
      {
        nombre: 'Prueba',
        dias: [1],
        horaInicio: null,
        horaFin: null,
        ...cambios,
      } as never,
      AUTOR,
    );

    await expect(fallo).rejects.toBeInstanceOf(ValidacionError);
    await expect(fallo).rejects.toThrow(mensaje);
  });

  it('desactivar conserva la jornada a quien ya la tiene: solo cambia el estado', async () => {
    const { servicio, repositorio } = armar();

    await servicio.cambiarActivo(1, false, AUTOR);

    expect(repositorio.actualizar).toHaveBeenCalledWith(
      1,
      { activo: false },
      5,
      expect.anything(),
    );
  });

  it('activar una jornada ya activa no escribe nada', async () => {
    const { servicio, repositorio } = armar();

    await servicio.cambiarActivo(1, true, AUTOR);

    expect(repositorio.actualizar).not.toHaveBeenCalled();
  });
});
