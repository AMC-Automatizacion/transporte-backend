/**
 * Microservicio: transporte
 * Módulo: Transporte (DAF)
 * Feature: Flota y garajes
 * Archivo: eliminacion-flota.spec.ts
 * Responsabilidad: Verificar «Eliminar» de la flota: la regla pura (qué cuenta como historial y el
 *                  motivo) y el servicio (409 con historial, borrado y traza ELIMINAR sin él).
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-25
 */

import { AccionAuditoria } from '@prisma/client';

import type { AuditoriaService } from '../../../common/auditoria/auditoria.service';
import {
  RecursoNoEncontradoError,
  ReglaNegocioError,
} from '../../../common/errors/errores-dominio';
import type { FlotaRepository } from '../infrastructure/flota.repository';
import { FlotaService } from './flota.service';
import type { ParametrosTransporteService } from './parametros-transporte.service';
import {
  motivoNoEliminableConductor,
  motivoNoEliminableGaraje,
  motivoNoEliminableVehiculo,
  type HistorialConductor,
  type HistorialVehiculo,
} from './politicas/eliminacion-flota';

const SIN_CONDUCTOR: HistorialConductor = {
  operativos: 0,
  tramos: 0,
  turnosPublicados: 0,
  hojasRuta: 0,
  destinos: 0,
  checklists: 0,
  kilometrajes: 0,
  vales: 0,
  activaciones: 0,
};

const SIN_VEHICULO: HistorialVehiculo = {
  operativos: 0,
  tramos: 0,
  disponibilidades: 0,
  destinos: 0,
  jornadas: 0,
  checklists: 0,
  kilometrajes: 0,
  vales: 0,
  conductores: 0,
};

describe('eliminacion-flota · la regla', () => {
  it('sin historial se puede eliminar (null)', () => {
    expect(motivoNoEliminableConductor(SIN_CONDUCTOR)).toBeNull();
    expect(motivoNoEliminableVehiculo(SIN_VEHICULO)).toBeNull();
    expect(motivoNoEliminableGaraje({ destinos: 0 })).toBeNull();
  });

  it('el motivo nombra solo lo que tiene y cierra con «Use «Dar de baja».»', () => {
    expect(
      motivoNoEliminableConductor({
        ...SIN_CONDUCTOR,
        tramos: 12,
        turnosPublicados: 1,
      }),
    ).toBe('Tiene 12 traslados y 1 turno publicado. Use «Dar de baja».');
    expect(
      motivoNoEliminableVehiculo({
        ...SIN_VEHICULO,
        tramos: 12,
        disponibilidades: 3,
        destinos: 1,
      }),
    ).toBe(
      'Tiene 12 traslados, 3 paradas de taller y 1 uso de garaje. Use «Dar de baja».',
    );
    expect(motivoNoEliminableGaraje({ destinos: 4 })).toBe(
      'Tiene 4 usos registrados. Use «Dar de baja».',
    );
  });

  it('cada causa de historial del conductor impide eliminar', () => {
    for (const campo of Object.keys(
      SIN_CONDUCTOR,
    ) as (keyof HistorialConductor)[]) {
      expect(
        motivoNoEliminableConductor({ ...SIN_CONDUCTOR, [campo]: 1 }),
      ).not.toBeNull();
    }
  });

  it('cada causa del vehículo impide eliminar; ser habitual de un conductor también (D4)', () => {
    for (const campo of Object.keys(
      SIN_VEHICULO,
    ) as (keyof HistorialVehiculo)[]) {
      expect(
        motivoNoEliminableVehiculo({ ...SIN_VEHICULO, [campo]: 1 }),
      ).not.toBeNull();
    }
    expect(
      motivoNoEliminableVehiculo({ ...SIN_VEHICULO, conductores: 1 }),
    ).toBe(
      'Es el vehículo habitual de un conductor: quíteselo primero. Use «Dar de baja».',
    );
    expect(
      motivoNoEliminableVehiculo({ ...SIN_VEHICULO, conductores: 2 }),
    ).toBe(
      'Es el vehículo habitual de 2 conductores: quíteselo primero. Use «Dar de baja».',
    );
  });
});

const armar = (
  historial: {
    conductor?: Partial<HistorialConductor>;
    vehiculo?: Partial<HistorialVehiculo>;
    garaje?: number;
  } = {},
) => {
  const repositorio = {
    buscarConductor: jest.fn().mockResolvedValue({
      id: 3,
      cedula: '1720476900',
      nombreCompleto: 'ESCALERAS KEVIN ANDRES',
      telefono: '0989801469',
      licenciaTipo: 'C',
      activo: true,
    }),
    buscarVehiculo: jest.fn().mockResolvedValue({
      id: 7,
      placa: 'PBA-1235',
      descripcion: null,
      tipo: 'Camioneta',
      asientos: 4,
      kilometraje: 85000,
      activo: false,
    }),
    buscarUbicacion: jest.fn().mockResolvedValue({
      id: 2,
      nombre: 'Garaje Calderón',
      direccion: null,
      zonalId: 4,
      activo: true,
    }),
    historialDeConductores: jest
      .fn()
      .mockImplementation((ids: number[]) =>
        Promise.resolve(
          new Map(
            ids.map((id) => [id, { ...SIN_CONDUCTOR, ...historial.conductor }]),
          ),
        ),
      ),
    historialDeVehiculos: jest
      .fn()
      .mockImplementation((ids: number[]) =>
        Promise.resolve(
          new Map(
            ids.map((id) => [id, { ...SIN_VEHICULO, ...historial.vehiculo }]),
          ),
        ),
      ),
    historialDeUbicaciones: jest
      .fn()
      .mockImplementation((ids: number[]) =>
        Promise.resolve(
          new Map(ids.map((id) => [id, { destinos: historial.garaje ?? 0 }])),
        ),
      ),
    bloquearConductor: jest.fn().mockResolvedValue(undefined),
    bloquearVehiculo: jest.fn().mockResolvedValue(undefined),
    bloquearUbicacion: jest.fn().mockResolvedValue(undefined),
    eliminarConductor: jest.fn().mockResolvedValue(undefined),
    eliminarVehiculo: jest.fn().mockResolvedValue(undefined),
    eliminarUbicacion: jest.fn().mockResolvedValue(undefined),
    ejecutarEnTransaccion: jest
      .fn()
      .mockImplementation((op: (c: unknown) => Promise<unknown>) => op({})),
  };
  const auditoria = { registrar: jest.fn().mockResolvedValue(undefined) };
  const servicio = new FlotaService(
    repositorio as unknown as FlotaRepository,
    auditoria as unknown as AuditoriaService,
    {} as ParametrosTransporteService,
  );
  return { servicio, repositorio, auditoria };
};

describe('FlotaService · eliminar', () => {
  it('conductor sin historial: bloquea, borra y deja la traza ELIMINAR sin cédula ni teléfono', async () => {
    const { servicio, repositorio, auditoria } = armar();

    await expect(servicio.eliminarConductor(3, 9)).resolves.toEqual({
      id: 3,
      nombre: 'ESCALERAS KEVIN ANDRES',
    });
    expect(repositorio.bloquearConductor).toHaveBeenCalledWith(3, {});
    expect(repositorio.eliminarConductor).toHaveBeenCalledWith(3, {});
    const [traza] = auditoria.registrar.mock.calls[0] as [
      {
        accion: AccionAuditoria;
        entidad: string;
        usuario: number;
        cambios: { campo: string; valorAnterior: string }[];
      },
    ];
    expect(traza).toMatchObject({
      entidad: 't_conductor',
      accion: AccionAuditoria.ELIMINAR,
      usuario: 9,
    });
    expect(traza.cambios).toContainEqual({
      campo: 'cond_cedula',
      valorAnterior: '[dato personal]',
    });
    expect(traza.cambios).toContainEqual({
      campo: 'cond_nombre_completo',
      valorAnterior: 'ESCALERAS KEVIN ANDRES',
    });
  });

  it('con historial: 409 FLOTA_CON_HISTORIAL con el motivo y los conteos, sin borrar ni trazar', async () => {
    const { servicio, repositorio, auditoria } = armar({
      conductor: { tramos: 2 },
    });

    const fallo = await servicio
      .eliminarConductor(3, 9)
      .catch((e: unknown) => e);
    expect(fallo).toBeInstanceOf(ReglaNegocioError);
    expect(fallo).toMatchObject({
      code: 'FLOTA_CON_HISTORIAL',
      statusCode: 409,
      message: 'Tiene 2 traslados. Use «Dar de baja».',
      details: { conductorId: 3, tramos: 2 },
    });
    expect(repositorio.eliminarConductor).not.toHaveBeenCalled();
    expect(auditoria.registrar).not.toHaveBeenCalled();
  });

  it('vehículo: con uso de garaje 409; sin historial se borra con su traza', async () => {
    const conUso = armar({ vehiculo: { destinos: 1 } });
    await expect(conUso.servicio.eliminarVehiculo(7, 9)).rejects.toMatchObject({
      code: 'FLOTA_CON_HISTORIAL',
      statusCode: 409,
    });
    expect(conUso.repositorio.eliminarVehiculo).not.toHaveBeenCalled();

    const limpio = armar();
    await expect(limpio.servicio.eliminarVehiculo(7, 9)).resolves.toEqual({
      id: 7,
      nombre: 'PBA-1235',
    });
    expect(limpio.auditoria.registrar).toHaveBeenCalledWith(
      expect.objectContaining({
        entidad: 't_vehiculo',
        accion: AccionAuditoria.ELIMINAR,
      }),
      {},
    );
  });

  it('garaje: con usos 409; sin usos se borra', async () => {
    const conUso = armar({ garaje: 3 });
    await expect(conUso.servicio.eliminarUbicacion(2, 9)).rejects.toMatchObject(
      {
        code: 'FLOTA_CON_HISTORIAL',
        statusCode: 409,
        message: 'Tiene 3 usos registrados. Use «Dar de baja».',
      },
    );

    const limpio = armar();
    await expect(limpio.servicio.eliminarUbicacion(2, 9)).resolves.toEqual({
      id: 2,
      nombre: 'Garaje Calderón',
    });
    expect(limpio.repositorio.eliminarUbicacion).toHaveBeenCalledWith(2, {});
  });

  it('inexistente: 404', async () => {
    const { servicio, repositorio } = armar();
    repositorio.buscarConductor.mockResolvedValue(null);
    await expect(servicio.eliminarConductor(99, 9)).rejects.toBeInstanceOf(
      RecursoNoEncontradoError,
    );
  });

  it('el listado: el motivo de cada fila, de una sola consulta por lista', async () => {
    const { servicio, repositorio } = armar({ vehiculo: { tramos: 1 } });

    const motivos = await servicio.motivosParaEliminar('vehiculo', [7, 8]);
    expect(repositorio.historialDeVehiculos).toHaveBeenCalledTimes(1);
    expect(motivos.get(7)).toBe('Tiene 1 traslado. Use «Dar de baja».');

    const garajes = await servicio.motivosParaEliminar('garaje', [2]);
    expect(garajes.get(2)).toBeNull();
  });
});
