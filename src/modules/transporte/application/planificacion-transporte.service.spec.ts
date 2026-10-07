/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Transporte DAF · línea de tiempo por conductor
 * Archivo: planificacion-transporte.service.spec.ts
 * Responsabilidad: Verificar la generación de tramos, la asignación y la sincronización con el operativo.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-10-06
 *
 * LO QUE ESTAS PRUEBAS PROTEGEN: que los tramos nazcan del tipo de transporte pedido, que un ✕ de
 * la política RECHACE la asignación sin escribir nada, y que `operativo.conductorId/vehiculoId` siga
 * al PRIMER tramo asignado (regla 10: la orden de servicio y la matriz leen de ahí).
 */

import { EstadoTransporte } from '@prisma/client';

import type { AuditoriaService } from '../../../common/auditoria/auditoria.service';
import {
  ReglaNegocioError,
  ValidacionError,
} from '../../../common/errors/errores-dominio';
import type { OperativosService } from '../../operativos/application/operativos.service';
import type { PlanificacionTransporteRepository } from '../infrastructure/planificacion-transporte.repository';
import type {
  ParametrosPlanificacion,
  ParametrosTransporteService,
} from './parametros-transporte.service';
import { PlanificacionTransporteService } from './planificacion-transporte.service';
import { franjaDe } from './politicas/linea-de-tiempo';

/** Miércoles: sin reglas de fin de semana. */
const FECHA = new Date(Date.UTC(2026, 9, 7));
const AUTOR = { usuarioId: 4, rol: 'DAF' as const };
const ZONAL = { id: 1, nombre: 'ELOY ALFARO', sector: 'SUR' };

const PARAMETROS: ParametrosPlanificacion = {
  inicioJornada: '05:00',
  duracionTramoPmoMin: 30,
  ventanaNombramiento: franjaDe('08:00', '16:30', '05:00'),
  ventanasTurno: {
    DIA: franjaDe('06:00', '18:00', '05:00'),
    NOCHE: franjaDe('18:00', '06:00', '05:00'),
    ECU_NOCHE: franjaDe('20:00', '05:00', '05:00'),
  },
  asignacion: {
    maxJornadaHoras: 14,
    jornadaAvisoHoras: 12,
    descansoMinHoras: 9,
    traslado: { mismaZona: 15, mismoSector: 30, otroSector: 60 },
    costoAviso: 30,
    costoActivarLibre: 120,
    costoArranqueLejos: 20,
  },
};

interface TramoFalso {
  id: number;
  operativoId: number | null;
  fecha: Date;
  tipo: string;
  horaInicio: string;
  horaFin: string;
  cruzaMedianoche: boolean;
  conductorId: number | null;
  vehiculoId: number | null;
  zonalOrigenId: number | null;
  zonalDestinoId: number | null;
  compartidoConTramoId: number | null;
  descripcion: string | null;
  operativo: { id: number; identificador: string; formularioId: number } | null;
  conductor: { id: number; nombreCompleto: string } | null;
  vehiculo: { id: number; placa: string } | null;
  zonalOrigen: typeof ZONAL | null;
  zonalDestino: typeof ZONAL | null;
}

const operativo = (
  id: number,
  horaInicio: string,
  horaFin: string,
  extra: Record<string, unknown> = {},
) => ({
  id,
  identificador: `OPE-00${id}`,
  horaInicio,
  horaFin,
  cruzaMedianoche: false,
  tipoTransporte: 'COMPLETO',
  esMacrooperativo: false,
  estadoTransporte: EstadoTransporte.PENDIENTE,
  conductorId: null as number | null,
  vehiculoId: null as number | null,
  creadoPorRol: 'DMIP_OPERATIVOS',
  formulario: { numero: 1, nombre: 'Operativos' },
  zonales: [{ orden: 1, zonal: ZONAL }],
  personal: [
    { funcionarioId: 100 + id, funcionario: { apellidos: 'A', nombres: 'B' } },
  ],
  cuadro: { fecha: FECHA },
  ...extra,
});

const tramo = (
  id: number,
  operativoId: number,
  horaInicio: string,
  horaFin: string,
  extra: Partial<TramoFalso> = {},
): TramoFalso => ({
  id,
  operativoId,
  fecha: FECHA,
  tipo: 'COMPLETO',
  horaInicio,
  horaFin,
  cruzaMedianoche: false,
  conductorId: null,
  vehiculoId: null,
  zonalOrigenId: ZONAL.id,
  zonalDestinoId: ZONAL.id,
  compartidoConTramoId: null,
  descripcion: null,
  operativo: {
    id: operativoId,
    identificador: `OPE-00${operativoId}`,
    formularioId: 1,
  },
  conductor: null,
  vehiculo: null,
  zonalOrigen: ZONAL,
  zonalDestino: ZONAL,
  ...extra,
});

const CONDUCTOR = {
  id: 7,
  nombreCompleto: 'PÉREZ JUAN',
  sector: 'SUR',
  tipoContrato: null,
  parqueaderoAutorizado: false,
  actaParqueaderoNumero: null,
  actaParqueaderoDesde: null,
  actaParqueaderoHasta: null,
  vehiculoHabitualId: 80,
};

const armar = (
  opciones: {
    operativos?: ReturnType<typeof operativo>[];
    tramos?: TramoFalso[];
    turnos?: { conductorId: number; fecha: Date; turno: string }[];
    activaciones?: { conductorId: number }[];
    asignadosDelConductor?: number;
  } = {},
) => {
  const operativos = opciones.operativos ?? [operativo(1, '08:00', '12:00')];
  const tramos = [...(opciones.tramos ?? [])];
  let siguiente = 500;

  const repositorio = {
    operativosDeFecha: jest.fn().mockResolvedValue(operativos),
    operativosPorId: jest
      .fn()
      .mockImplementation((ids: number[]) =>
        Promise.resolve(operativos.filter((o) => ids.includes(o.id))),
      ),
    tramosDeOperativos: jest
      .fn()
      .mockImplementation((ids: number[]) =>
        Promise.resolve(
          tramos.filter(
            (t) => t.operativoId !== null && ids.includes(t.operativoId),
          ),
        ),
      ),
    tramosDeFecha: jest
      .fn()
      .mockImplementation(() => Promise.resolve([...tramos])),
    tramosAsignadosEnFechas: jest.fn().mockResolvedValue([]),
    buscarTramo: jest
      .fn()
      .mockImplementation((id: number) =>
        Promise.resolve(tramos.find((t) => t.id === id) ?? null),
      ),
    crearTramos: jest
      .fn()
      .mockImplementation((nuevos: Omit<TramoFalso, 'id'>[]) => {
        for (const n of nuevos) {
          tramos.push(
            tramo(
              siguiente++,
              n.operativoId as number,
              n.horaInicio,
              n.horaFin,
              { tipo: n.tipo },
            ),
          );
        }
        return Promise.resolve();
      }),
    asignarTramos: jest
      .fn()
      .mockImplementation(
        (
          ids: number[],
          conductorId: number | null,
          vehiculoId: number | null,
        ) => {
          for (const t of tramos) {
            if (ids.includes(t.id))
              Object.assign(t, { conductorId, vehiculoId });
          }
          return Promise.resolve();
        },
      ),
    traslados: jest.fn().mockResolvedValue([]),
    conductoresActivos: jest.fn().mockResolvedValue([
      CONDUCTOR,
      {
        ...CONDUCTOR,
        id: 8,
        nombreCompleto: 'ZAMORA ANA',
        vehiculoHabitualId: 81,
      },
    ]),
    vehiculosActivos: jest.fn().mockResolvedValue([
      { id: 80, placa: 'PMA7056', asientos: 10 },
      { id: 81, placa: 'PMA7057', asientos: 10 },
    ]),
    turnosPublicadosEnRango: jest.fn().mockResolvedValue(opciones.turnos ?? []),
    activacionesDe: jest.fn().mockResolvedValue(opciones.activaciones ?? []),
    conductoresAusentes: jest.fn().mockResolvedValue(new Set<number>()),
    vehiculosEnTaller: jest.fn().mockResolvedValue(new Set<number>()),
    destinosDe: jest.fn().mockResolvedValue([]),
    activar: jest.fn().mockResolvedValue({ id: 9 }),
    desactivar: jest.fn().mockResolvedValue(1),
    tramosAsignadosDelConductor: jest
      .fn()
      .mockResolvedValue(opciones.asignadosDelConductor ?? 0),
    ejecutarEnTransaccion: jest
      .fn()
      .mockImplementation((operacion: (cliente: unknown) => Promise<unknown>) =>
        operacion({}),
      ),
  };

  const operativosServicio = {
    asignarTransporte: jest.fn().mockResolvedValue(undefined),
    desasignarTransporte: jest.fn().mockResolvedValue(undefined),
  };
  const registrar = jest.fn().mockResolvedValue(undefined);

  const servicio = new PlanificacionTransporteService(
    repositorio as unknown as PlanificacionTransporteRepository,
    {
      leer: jest.fn().mockResolvedValue(PARAMETROS),
    } as unknown as ParametrosTransporteService,
    operativosServicio as unknown as OperativosService,
    { registrar } as unknown as AuditoriaService,
  );

  return { servicio, repositorio, operativosServicio, registrar, tramos };
};

const capturar = async (promesa: Promise<unknown>): Promise<unknown> =>
  promesa.catch((error: unknown) => error);

describe('Generar los tramos del día', () => {
  it('un PMO de inicio y fin pide dejar y retirar, no el operativo entero', async () => {
    const { servicio, tramos } = armar({
      operativos: [
        operativo(1, '08:00', '16:00', { tipoTransporte: 'INICIO_Y_FIN' }),
      ],
    });

    const { generados } = await servicio.generarTramosDelDia(FECHA, AUTOR);

    expect(generados).toBe(2);
    expect(tramos.map((t) => [t.tipo, t.horaInicio, t.horaFin])).toEqual([
      ['DEJAR', '08:00', '08:30'],
      ['RETIRAR', '15:30', '16:00'],
    ]);
  });

  it('es idempotente: un operativo con tramos no se vuelve a generar', async () => {
    const { servicio, repositorio } = armar({
      tramos: [tramo(1, 1, '08:00', '12:00')],
    });

    const { generados } = await servicio.generarTramosDelDia(FECHA, AUTOR);

    expect(generados).toBe(0);
    expect(repositorio.crearTramos).not.toHaveBeenCalled();
  });

  it('propios medios no pide transporte', async () => {
    const { servicio } = armar({
      operativos: [
        operativo(1, '08:00', '12:00', { tipoTransporte: 'PROPIOS_MEDIOS' }),
      ],
    });

    expect((await servicio.generarTramosDelDia(FECHA, AUTOR)).generados).toBe(
      0,
    );
  });
});

describe('Asignar un bloque y sincronizar el operativo (regla 10)', () => {
  it('asigna los tramos y el operativo toma el conductor y vehículo del primero', async () => {
    const { servicio, repositorio, operativosServicio } = armar({
      tramos: [tramo(10, 1, '08:00', '12:00')],
    });

    const { evaluacion, tramosAsignados } = await servicio.asignarBloque(
      { fecha: FECHA, operativoIds: [1], conductorId: 7, vehiculoId: 80 },
      AUTOR,
    );

    expect(evaluacion.estado).toBe('OK');
    expect(tramosAsignados).toBe(1);
    expect(repositorio.asignarTramos).toHaveBeenCalledWith(
      [10],
      7,
      80,
      expect.anything(),
    );
    expect(operativosServicio.asignarTransporte).toHaveBeenCalledWith(
      1,
      { conductorId: 7, vehiculoId: 80 },
      AUTOR,
    );
  });

  it('genera los tramos que falten antes de asignar', async () => {
    const { servicio, repositorio } = armar();

    await servicio.asignarBloque(
      { fecha: FECHA, operativoIds: [1], conductorId: 7, vehiculoId: 80 },
      AUTOR,
    );

    expect(repositorio.crearTramos).toHaveBeenCalled();
    expect(repositorio.asignarTramos).toHaveBeenCalledWith(
      [500],
      7,
      80,
      expect.anything(),
    );
  });

  it('un ✕ de la política (se pisa) rechaza con ASIGNACION_NO_VIABLE y no escribe', async () => {
    const { servicio, repositorio, operativosServicio } = armar({
      operativos: [
        operativo(1, '08:00', '12:00'),
        operativo(2, '10:00', '14:00'),
      ],
      tramos: [
        tramo(10, 1, '08:00', '12:00', { conductorId: 7, vehiculoId: 80 }),
        tramo(11, 2, '10:00', '14:00'),
      ],
    });

    const fallo = await capturar(
      servicio.asignarBloque(
        { fecha: FECHA, operativoIds: [2], conductorId: 7, vehiculoId: 80 },
        AUTOR,
      ),
    );

    expect(fallo).toBeInstanceOf(ReglaNegocioError);
    expect((fallo as ReglaNegocioError).code).toBe('ASIGNACION_NO_VIABLE');
    expect(repositorio.asignarTramos).not.toHaveBeenCalled();
    expect(operativosServicio.asignarTransporte).not.toHaveBeenCalled();
  });

  it('la misma placa con otro conductor en horario cruzado es VEHICULO_OCUPADO', async () => {
    const { servicio, repositorio } = armar({
      operativos: [
        operativo(1, '08:00', '12:00'),
        operativo(2, '10:00', '14:00'),
      ],
      tramos: [
        tramo(10, 1, '08:00', '12:00', { conductorId: 8, vehiculoId: 80 }),
        tramo(11, 2, '10:00', '14:00'),
      ],
    });

    const fallo = await capturar(
      servicio.asignarBloque(
        { fecha: FECHA, operativoIds: [2], conductorId: 7, vehiculoId: 80 },
        AUTOR,
      ),
    );

    expect((fallo as ReglaNegocioError).code).toBe('VEHICULO_OCUPADO');
    expect(repositorio.asignarTramos).not.toHaveBeenCalled();
  });

  it('un conductor LIBRE sin activar no se asigna; activado sí', async () => {
    const turnos = [{ conductorId: 7, fecha: FECHA, turno: 'LIBRE' }];
    const sinActivar = armar({
      tramos: [tramo(10, 1, '08:00', '12:00')],
      turnos,
    });
    const fallo = await capturar(
      sinActivar.servicio.asignarBloque(
        { fecha: FECHA, operativoIds: [1], conductorId: 7, vehiculoId: 80 },
        AUTOR,
      ),
    );
    expect((fallo as ReglaNegocioError).code).toBe('ASIGNACION_NO_VIABLE');

    const activado = armar({
      tramos: [tramo(10, 1, '08:00', '12:00')],
      turnos,
      activaciones: [{ conductorId: 7 }],
    });
    const { evaluacion } = await activado.servicio.asignarBloque(
      { fecha: FECHA, operativoIds: [1], conductorId: 7, vehiculoId: 80 },
      AUTOR,
    );
    expect(evaluacion.estado).toBe('AVISO');
  });

  it('quitar el único tramo asignado devuelve el operativo a PENDIENTE', async () => {
    const { servicio, repositorio, operativosServicio } = armar({
      operativos: [
        operativo(1, '08:00', '12:00', {
          estadoTransporte: EstadoTransporte.ASIGNADO,
          conductorId: 7,
          vehiculoId: 80,
        }),
      ],
      tramos: [
        tramo(10, 1, '08:00', '12:00', { conductorId: 7, vehiculoId: 80 }),
      ],
    });

    await servicio.quitarTramo(10, AUTOR);

    expect(repositorio.asignarTramos).toHaveBeenCalledWith(
      [10],
      null,
      null,
      expect.anything(),
    );
    expect(operativosServicio.desasignarTransporte).toHaveBeenCalledWith(
      1,
      AUTOR,
    );
  });

  it('un operativo de propios medios no se toca al sincronizar', async () => {
    const { servicio, operativosServicio } = armar({
      operativos: [
        operativo(1, '08:00', '12:00', {
          estadoTransporte: EstadoTransporte.PROPIOS_MEDIOS,
        }),
      ],
      tramos: [
        tramo(10, 1, '08:00', '12:00', { conductorId: 7, vehiculoId: 80 }),
      ],
    });

    await servicio.sincronizarOperativos([1], AUTOR);

    expect(operativosServicio.asignarTransporte).not.toHaveBeenCalled();
    expect(operativosServicio.desasignarTransporte).not.toHaveBeenCalled();
  });
});

describe('Evaluar un bloque', () => {
  it('ordena ✓ antes que ✕', async () => {
    const { servicio } = armar({
      operativos: [
        operativo(1, '08:00', '12:00'),
        operativo(2, '10:00', '14:00'),
      ],
      tramos: [
        tramo(10, 1, '08:00', '12:00', { conductorId: 7, vehiculoId: 80 }),
        tramo(11, 2, '10:00', '14:00'),
      ],
    });

    const resultado = await servicio.evaluarBloque(FECHA, [2]);

    expect(resultado.map((r) => [r.conductorId, r.estado])).toEqual([
      [8, 'OK'],
      [7, 'DURO'],
    ]);
  });
});

describe('Activación de libres', () => {
  it('exige un motivo', async () => {
    const { servicio, repositorio } = armar();

    const fallo = await capturar(servicio.activarLibre(7, FECHA, '  ', AUTOR));

    expect(fallo).toBeInstanceOf(ValidacionError);
    expect(repositorio.activar).not.toHaveBeenCalled();
  });

  it('activa y deja traza', async () => {
    const { servicio, repositorio, registrar } = armar();

    await servicio.activarLibre(7, FECHA, 'Macrooperativo del sábado', AUTOR);

    expect(repositorio.activar).toHaveBeenCalledWith(
      7,
      FECHA,
      'Macrooperativo del sábado',
      4,
      expect.anything(),
    );
    expect(registrar).toHaveBeenCalledWith(
      expect.objectContaining({ entidad: 't_activacion_conductor' }),
      expect.anything(),
    );
  });

  it('no se retira la activación de quien ya tiene tramos ese día', async () => {
    const { servicio, repositorio } = armar({ asignadosDelConductor: 2 });

    const fallo = await capturar(servicio.desactivarLibre(7, FECHA, AUTOR));

    expect(fallo).toBeInstanceOf(ReglaNegocioError);
    expect(repositorio.desactivar).not.toHaveBeenCalled();
  });
});

describe('Plan del día · escala de la línea y nombres de unidad (2026-10-07)', () => {
  it('las ventanas viajan en minutos DESDE el inicio de la jornada, no desde las 00H00', async () => {
    const { servicio } = armar();
    const plan = await servicio.planDelDia(FECHA);
    // DIA 06:00–18:00 con inicio 05:00 → {60, 780}; nombramiento 08:00–16:30 → {180, 690}.
    expect(plan.ventanasTurno.DIA).toEqual({ inicio: 60, fin: 780 });
    expect(plan.ventanasTurno.NOCHE).toEqual({ inicio: 780, fin: 1500 });
    expect(plan.ventanaNombramiento).toEqual({ inicio: 180, fin: 690 });
  });

  it('el departamento se nombra en palabras y conserva su código', async () => {
    const { servicio } = armar();
    const plan = await servicio.planDelDia(FECHA);
    expect(plan.operativos[0]).toMatchObject({
      departamento: 'DMIP · Unidad de Operativos',
      departamentoCodigo: 'DMIP_OPERATIVOS',
    });
  });
});
