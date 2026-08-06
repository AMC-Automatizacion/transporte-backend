/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Asignación de transporte
 * Archivo: transporte.service.spec.ts
 * Responsabilidad: Verificar la asignación, los propios medios y el desplegable.
 * Desarrollador: Steven Matute
 * Fecha: 2026-08-06
 */

import {
  EstadoDisponibilidad,
  EstadoTransporte,
  PoliticaVehiculo,
  RolDepartamental,
} from '@prisma/client';

import {
  RecursoNoEncontradoError,
  ReglaNegocioError,
} from '../../../common/errors/errores-dominio';
import type { LoggerService } from '../../../common/logger/logger.service';
import type { CuadroDiarioService } from '../../cuadro-diario/application/cuadro-diario.service';
import type { OperativosService } from '../../operativos/application/operativos.service';
import type { OperativoCompleto } from '../../operativos/infrastructure/operativos.repository';
import type { ElegibilidadService } from '../../talento-operativo/application/elegibilidad.service';
import type { FlotaRepository } from '../infrastructure/flota.repository';
import { TransporteService } from './transporte.service';

const JORNADA = new Date(Date.UTC(2026, 11, 2));
const DAF = { usuarioId: 4, rol: RolDepartamental.DAF };

const CONDUCTOR = {
  id: 70,
  cedula: '1700000001',
  nombreCompleto: 'VIVANCO JORGE',
  telefono: null,
  licenciaTipo: 'E',
  vehiculoHabitualId: 80,
  activo: true,
  vehiculoHabitual: {
    id: 80,
    placa: 'PBA1234',
    descripcion: null,
    activo: true,
  },
};

const VEHICULO = {
  id: 80,
  placa: 'PBA1234',
  descripcion: null,
  activo: true,
};

const operativo = (parcial: Record<string, unknown> = {}): OperativoCompleto =>
  ({
    id: 500,
    identificador: 'PMO-001-02-DIC-2026',
    horaInicio: '08:00',
    horaFin: '12:00',
    esNocturno: false,
    estadoTransporte: EstadoTransporte.PENDIENTE,
    conductorId: null,
    vehiculoId: null,
    alertaActiva: true,
    cuadro: { id: 9, fecha: JORNADA },
    formulario: {
      id: 2,
      nombre: 'PMO',
      esPatrulla: false,
      condicionanteNoct: false,
      politicaVehiculo: PoliticaVehiculo.REQUERIDO,
    },
    personal: [],
    ...parcial,
  }) as unknown as OperativoCompleto;

const armar = (
  opciones: {
    operativoActual?: OperativoCompleto;
    conductor?: Record<string, unknown> | null;
    vehiculo?: Record<string, unknown> | null;
    ausenciaVehiculo?: { estado: EstadoDisponibilidad; hasta: Date } | null;
    ausentes?: number[];
    veredicto?: { elegible: boolean; codigo?: string; motivo?: string };
    escrituraBloqueada?: Error;
  } = {},
) => {
  const {
    operativoActual = operativo(),
    conductor = CONDUCTOR,
    vehiculo = VEHICULO,
    ausenciaVehiculo = null,
    ausentes = [],
    veredicto = { elegible: true },
    escrituraBloqueada,
  } = opciones;

  /** Lo que el servicio pidió escribir, con tipo, para poder afirmar sobre ello. */
  const escrituras: ({ conductorId: number; vehiculoId: number } | null)[] = [];

  const asignarTransporte = jest
    .fn()
    .mockImplementation(
      (
        _id: number,
        datos: { conductorId: number; vehiculoId: number } | null,
      ) => {
        escrituras.push(datos);

        return Promise.resolve(
          operativo({
            estadoTransporte: datos
              ? EstadoTransporte.ASIGNADO
              : EstadoTransporte.PROPIOS_MEDIOS,
            alertaActiva: false,
          }),
        );
      },
    );
  const obtener = jest.fn().mockResolvedValue(operativoActual);
  const consultarPendientesDeTransporte = jest.fn().mockResolvedValue([]);
  const verificarConductor = jest.fn().mockResolvedValue(veredicto);
  const exigirEscritura = jest
    .fn()
    .mockImplementation(() =>
      escrituraBloqueada
        ? Promise.reject(escrituraBloqueada)
        : Promise.resolve({ id: 9, fecha: JORNADA }),
    );
  const log = jest.fn();

  const servicio = new TransporteService(
    {
      buscarConductor: jest.fn().mockResolvedValue(conductor),
      buscarVehiculo: jest.fn().mockResolvedValue(vehiculo),
      ausenciaDeVehiculo: jest.fn().mockResolvedValue(ausenciaVehiculo),
      listarConductores: jest.fn().mockResolvedValue([CONDUCTOR]),
      conductoresAusentes: jest.fn().mockResolvedValue(new Set(ausentes)),
    } as unknown as FlotaRepository,
    {
      obtener,
      asignarTransporte,
      consultarPendientesDeTransporte,
    } as unknown as OperativosService,
    { verificarConductor } as unknown as ElegibilidadService,
    { exigirEscritura } as unknown as CuadroDiarioService,
    { log } as unknown as LoggerService,
  );

  return {
    servicio,
    asignarTransporte,
    escrituras,
    obtener,
    verificarConductor,
    exigirEscritura,
    consultarPendientesDeTransporte,
    log,
  };
};

const capturar = async (promesa: Promise<unknown>): Promise<unknown> =>
  promesa.catch((error: unknown) => error);

describe('TransporteService · asignación', () => {
  it('caso 1 del plan · asigna conductor y vehículo, y la alerta se retira', async () => {
    const { servicio, asignarTransporte } = armar();

    const resultado = await servicio.asignar(
      500,
      { conductorId: 70, vehiculoId: 80 },
      DAF,
    );

    expect(asignarTransporte).toHaveBeenCalledWith(
      500,
      { conductorId: 70, vehiculoId: 80 },
      DAF,
    );
    expect(resultado.operativo.estadoTransporte).toBe(
      EstadoTransporte.ASIGNADO,
    );
    expect(resultado.operativo.alertaActiva).toBe(false);
    expect(resultado.conductor?.nombreCompleto).toBe('VIVANCO JORGE');
    expect(resultado.vehiculo?.placa).toBe('PBA1234');
  });

  it('caso 11 del plan · el servicio solo pide escribir conductor, vehículo y estado', async () => {
    const { servicio, escrituras } = armar();

    await servicio.asignar(500, { conductorId: 70, vehiculoId: 80 }, DAF);

    // La firma de `asignarTransporte` no admite otra columna: lo que se envía tiene
    // exactamente dos claves, y el estado lo deriva el propio método.
    expect(Object.keys(escrituras[0] ?? {}).sort()).toEqual([
      'conductorId',
      'vehiculoId',
    ]);
  });

  it('consulta el descanso del conductor con el horario del operativo', async () => {
    const { servicio, verificarConductor } = armar();

    await servicio.asignar(500, { conductorId: 70, vehiculoId: 80 }, DAF);

    expect(verificarConductor).toHaveBeenCalledWith(70, {
      fecha: JORNADA,
      horaInicio: '08:00',
      horaFin: '12:00',
      esPatrulla: false,
      operativoId: 500,
    });
  });

  it('casos 5, 6 y 7 · el veredicto de descanso se traslada tal cual', async () => {
    for (const veredicto of [
      {
        elegible: false,
        codigo: 'PERSONA_NO_DISPONIBLE',
        motivo: 'de vacaciones',
      },
      {
        elegible: false,
        codigo: 'CONDUCTOR_PATRULLA_CONSECUTIVA',
        motivo: 'condujo en patrulla',
      },
      {
        elegible: false,
        codigo: 'SOLAPAMIENTO_HORARIO',
        motivo: 'ya conduce en el operativo PMO-002',
      },
    ]) {
      const { servicio, asignarTransporte } = armar({ veredicto });

      const fallo = await capturar(
        servicio.asignar(500, { conductorId: 70, vehiculoId: 80 }, DAF),
      );

      expect((fallo as ReglaNegocioError).code).toBe(veredicto.codigo);
      expect((fallo as ReglaNegocioError).message).toContain(veredicto.motivo);
      expect(asignarTransporte).not.toHaveBeenCalled();
    }
  });

  it('INV-13 · un formulario que opera por propios medios no admite conductor', async () => {
    const { servicio, asignarTransporte } = armar({
      operativoActual: operativo({
        formulario: {
          id: 1,
          nombre: 'REACCION',
          esPatrulla: false,
          condicionanteNoct: false,
          politicaVehiculo: PoliticaVehiculo.NO_APLICA,
        },
      }),
    });

    const fallo = await capturar(
      servicio.asignar(500, { conductorId: 70, vehiculoId: 80 }, DAF),
    );

    expect(fallo).toBeInstanceOf(ReglaNegocioError);
    expect((fallo as ReglaNegocioError).message).toContain('propios medios');
    expect(asignarTransporte).not.toHaveBeenCalled();
  });

  it('un conductor inexistente produce 404', async () => {
    const { servicio } = armar({ conductor: null });

    await expect(
      servicio.asignar(500, { conductorId: 70, vehiculoId: 80 }, DAF),
    ).rejects.toBeInstanceOf(RecursoNoEncontradoError);
  });

  it('un conductor dado de baja se rechaza nombrándolo', async () => {
    const { servicio } = armar({
      conductor: { ...CONDUCTOR, activo: false },
    });

    const fallo = await capturar(
      servicio.asignar(500, { conductorId: 70, vehiculoId: 80 }, DAF),
    );

    expect((fallo as ReglaNegocioError).message).toContain('VIVANCO JORGE');
  });

  it('un vehículo inexistente produce 404 y uno de baja, 409', async () => {
    const sinVehiculo = armar({ vehiculo: null });
    await expect(
      sinVehiculo.servicio.asignar(
        500,
        { conductorId: 70, vehiculoId: 80 },
        DAF,
      ),
    ).rejects.toBeInstanceOf(RecursoNoEncontradoError);

    const deBaja = armar({ vehiculo: { ...VEHICULO, activo: false } });
    const fallo = await capturar(
      deBaja.servicio.asignar(500, { conductorId: 70, vehiculoId: 80 }, DAF),
    );
    expect((fallo as ReglaNegocioError).message).toContain('PBA1234');
  });

  it('un vehículo en mantenimiento no se asigna', async () => {
    const { servicio } = armar({
      ausenciaVehiculo: {
        estado: EstadoDisponibilidad.MANTENIMIENTO,
        hasta: new Date(Date.UTC(2026, 11, 10)),
      },
    });

    const fallo = await capturar(
      servicio.asignar(500, { conductorId: 70, vehiculoId: 80 }, DAF),
    );

    expect((fallo as ReglaNegocioError).message).toContain('mantenimiento');
    expect((fallo as ReglaNegocioError).message).toContain('2026-12-10');
  });

  it('un cuadro cerrado no admite asignación', async () => {
    const cerrado = new Error('cuadro cerrado');
    const { servicio, asignarTransporte } = armar({
      escrituraBloqueada: cerrado,
    });

    await expect(
      servicio.asignar(500, { conductorId: 70, vehiculoId: 80 }, DAF),
    ).rejects.toBe(cerrado);
    expect(asignarTransporte).not.toHaveBeenCalled();
  });
});

describe('TransporteService · propios medios', () => {
  it('caso 8 del plan · queda en PROPIOS_MEDIOS, sin conductor ni vehículo', async () => {
    const { servicio, asignarTransporte } = armar();

    const resultado = await servicio.declararPropiosMedios(500, DAF);

    expect(asignarTransporte).toHaveBeenCalledWith(500, null, DAF);
    expect(resultado.operativo.estadoTransporte).toBe(
      EstadoTransporte.PROPIOS_MEDIOS,
    );
    expect(resultado.conductor).toBeNull();
    expect(resultado.vehiculo).toBeNull();
    expect(resultado.operativo.alertaActiva).toBe(false);
  });

  it('RN-43 · el nocturno con condicionante NO puede declararse por propios medios', async () => {
    const { servicio, asignarTransporte } = armar({
      operativoActual: operativo({
        esNocturno: true,
        formulario: {
          id: 6,
          nombre: 'PATRULLA NOCTURNA',
          esPatrulla: true,
          condicionanteNoct: true,
          politicaVehiculo: PoliticaVehiculo.REQUERIDO,
        },
      }),
    });

    const fallo = await capturar(servicio.declararPropiosMedios(500, DAF));

    expect((fallo as ReglaNegocioError).code).toBe('CONDICIONANTE_NOCTURNO');
    expect(asignarTransporte).not.toHaveBeenCalled();
  });

  it('el mismo formulario en horario diurno sí puede', async () => {
    const { servicio, asignarTransporte } = armar({
      operativoActual: operativo({
        esNocturno: false,
        formulario: {
          id: 6,
          nombre: 'PATRULLA',
          esPatrulla: true,
          condicionanteNoct: true,
          politicaVehiculo: PoliticaVehiculo.REQUERIDO,
        },
      }),
    });

    await servicio.declararPropiosMedios(500, DAF);

    expect(asignarTransporte).toHaveBeenCalled();
  });

  it('declararlo dos veces no es un error', async () => {
    const { servicio, asignarTransporte } = armar({
      operativoActual: operativo({
        estadoTransporte: EstadoTransporte.PROPIOS_MEDIOS,
      }),
    });

    await servicio.declararPropiosMedios(500, DAF);

    expect(asignarTransporte).toHaveBeenCalled();
  });
});

describe('TransporteService · el desplegable (RN-45)', () => {
  it('caso 9 del plan · cada conductor viaja con su vehículo habitual', async () => {
    const { servicio } = armar();

    const conductores = await servicio.conductoresDisponibles(JORNADA);

    expect(conductores).toHaveLength(1);
    expect(conductores[0].vehiculoHabitual).toEqual({
      id: 80,
      placa: 'PBA1234',
    });
  });

  it('excluye a los ausentes, y la exclusión ocurre en el servidor', async () => {
    const { servicio } = armar({ ausentes: [70] });

    expect(await servicio.conductoresDisponibles(JORNADA)).toHaveLength(0);
  });

  it('el conductor sin vehículo habitual se ofrece igual, sin placa propuesta', async () => {
    const { servicio } = armar();
    const sinVehiculo = new TransporteService(
      {
        listarConductores: jest
          .fn()
          .mockResolvedValue([{ ...CONDUCTOR, vehiculoHabitual: null }]),
        conductoresAusentes: jest.fn().mockResolvedValue(new Set()),
      } as unknown as FlotaRepository,
      {} as unknown as OperativosService,
      {} as unknown as ElegibilidadService,
      {} as unknown as CuadroDiarioService,
      {} as unknown as LoggerService,
    );

    expect(await servicio.conductoresDisponibles(JORNADA)).toHaveLength(1);
    const conductores = await sinVehiculo.conductoresDisponibles(JORNADA);
    expect(conductores[0].vehiculoHabitual).toBeNull();
  });
});
