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
  RecursoNoEncontradoError,
  ReglaNegocioError,
  ValidacionError,
} from '../../../common/errors/errores-dominio';
import type { OperativosService } from '../../operativos/application/operativos.service';
import type {
  ElegibilidadService,
  EvaluadorConduccion,
} from '../../talento-operativo/application/elegibilidad.service';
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
  duracionTramo: { dejar: 30, retirar: 30 },
  huecoMinimoMin: 60,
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
    /** RN-44/RN-25 (2026-10-14): lo que decide talento-operativo por conductor y bloque. */
    restriccion?: EvaluadorConduccion;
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
    crearTramosDevolviendo: jest
      .fn()
      .mockImplementation((nuevos: Partial<TramoFalso>[]) =>
        Promise.resolve(
          nuevos.map((n) => {
            const creado = tramo(
              siguiente++,
              n.operativoId as number,
              n.horaInicio as string,
              n.horaFin as string,
              {
                tipo: n.tipo,
                conductorId: n.conductorId ?? null,
                vehiculoId: n.vehiculoId ?? null,
              },
            );
            tramos.push(creado);
            return {
              id: creado.id,
              tipo: creado.tipo,
              conductorId: creado.conductorId,
              vehiculoId: creado.vehiculoId,
            };
          }),
        ),
      ),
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
  const registrarVarios = jest.fn().mockResolvedValue(undefined);

  const servicio = new PlanificacionTransporteService(
    repositorio as unknown as PlanificacionTransporteRepository,
    {
      leer: jest.fn().mockResolvedValue(PARAMETROS),
    } as unknown as ParametrosTransporteService,
    operativosServicio as unknown as OperativosService,
    { registrar, registrarVarios } as unknown as AuditoriaService,
    {
      evaluadorDeConduccion: jest
        .fn()
        .mockResolvedValue(opciones.restriccion ?? (() => [])),
    } as unknown as ElegibilidadService,
  );

  return {
    servicio,
    repositorio,
    operativosServicio,
    registrar,
    registrarVarios,
    tramos,
  };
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

describe('Una sola fuente de ocupación: los tramos (2026-10-14)', () => {
  it('el conductor de un «dejar y retirar» queda libre en el intervalo medio', async () => {
    const { servicio, repositorio } = armar({
      operativos: [
        operativo(1, '08:00', '16:00', { tipoTransporte: 'INICIO_Y_FIN' }),
        operativo(2, '10:00', '12:00'),
      ],
      tramos: [
        tramo(10, 1, '08:00', '08:30', {
          tipo: 'DEJAR',
          conductorId: 7,
          vehiculoId: 80,
        }),
        tramo(11, 1, '15:30', '16:00', {
          tipo: 'RETIRAR',
          conductorId: 7,
          vehiculoId: 80,
        }),
        tramo(12, 2, '10:00', '12:00'),
      ],
    });

    const { evaluacion } = await servicio.asignarBloque(
      { fecha: FECHA, operativoIds: [2], conductorId: 7, vehiculoId: 80 },
      AUTOR,
    );

    // Entre el «dejar» (08H30) y el «retirar» (15H30) el conductor y su placa están libres.
    expect(evaluacion.estado).not.toBe('DURO');
    expect(repositorio.asignarTramos).toHaveBeenCalledWith(
      [12],
      7,
      80,
      expect.anything(),
    );
  });

  it('RN-44 · la patrulla consecutiva que decide talento-operativo es un ✕ y no escribe', async () => {
    const restriccion = jest.fn().mockReturnValue([
      {
        elegible: false,
        codigo: 'CONDUCTOR_PATRULLA_CONSECUTIVA',
        motivo:
          'PÉREZ JUAN condujo en patrulla el día anterior y no puede repetir.',
      },
    ]);
    const { servicio, repositorio } = armar({
      operativos: [
        operativo(1, '08:00', '12:00', {
          formulario: { numero: 5, nombre: 'Patrulla', esPatrulla: true },
        }),
      ],
      tramos: [tramo(10, 1, '08:00', '12:00')],
      restriccion,
    });

    const fallo = (await capturar(
      servicio.asignarBloque(
        { fecha: FECHA, operativoIds: [1], conductorId: 7, vehiculoId: 80 },
        AUTOR,
      ),
    )) as ReglaNegocioError;

    expect(fallo).toBeInstanceOf(ReglaNegocioError);
    expect(fallo.message).toContain('condujo en patrulla');
    expect(restriccion).toHaveBeenCalledWith(7, {
      esPatrulla: true,
      esNocturno: false,
      operativoIds: [1],
    });
    expect(repositorio.asignarTramos).not.toHaveBeenCalled();
  });

  it('RN-25 · el tope de salidas pesadas aparece como ✕ en la evaluación', async () => {
    const { servicio } = armar({
      tramos: [tramo(10, 1, '08:00', '12:00')],
      restriccion: (conductorId) =>
        conductorId === 7
          ? [
              {
                elegible: false,
                codigo: 'TOPE_SALIDAS_PESADAS',
                motivo: 'PÉREZ JUAN alcanzó el tope de 3 salidas nocturnas.',
              },
            ]
          : [],
    });

    const evaluaciones = await servicio.evaluarBloque(FECHA, [1]);
    const perez = evaluaciones.find((e) => e.conductorId === 7);

    expect(perez?.estado).toBe('DURO');
    expect(perez?.motivos.map((m) => m.codigo)).toContain(
      'TOPE_SALIDAS_PESADAS',
    );
    expect(evaluaciones.find((e) => e.conductorId === 8)?.estado).toBe('OK');
  });

  it('liberar un operativo vacía TODOS sus tramos, con traza por tramo, y lo devuelve a PENDIENTE', async () => {
    const { servicio, repositorio, operativosServicio, registrar } = armar({
      operativos: [
        operativo(1, '08:00', '16:00', {
          tipoTransporte: 'INICIO_Y_FIN',
          estadoTransporte: EstadoTransporte.ASIGNADO,
          conductorId: 7,
          vehiculoId: 80,
        }),
      ],
      tramos: [
        tramo(10, 1, '08:00', '08:30', { conductorId: 7, vehiculoId: 80 }),
        tramo(11, 1, '15:30', '16:00', { conductorId: 7, vehiculoId: 80 }),
      ],
    });

    expect(await servicio.liberarOperativo(1, AUTOR)).toBe(2);
    expect(repositorio.asignarTramos).toHaveBeenCalledWith(
      [10, 11],
      null,
      null,
      expect.anything(),
    );
    expect(registrar).toHaveBeenCalledTimes(2);
    expect(operativosServicio.desasignarTransporte).toHaveBeenCalledWith(
      1,
      AUTOR,
    );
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

describe('El adicional hereda el transporte de su original, por tramos (2026-10-14)', () => {
  /** Los asientos que dejó la herencia: el de cada tramo y el `transporte` del adicional. */
  const asientos = (registrarVarios: jest.Mock) =>
    (
      registrarVarios.mock.calls[0] as [
        {
          entidad: string;
          entidadId: number;
          cambios: { campo: string; valorNuevo: string }[];
        }[],
      ]
    )[0];
  const textoTransporte = (registrarVarios: jest.Mock) =>
    asientos(registrarVarios)
      .find((a) => a.entidad === 't_operativo')
      ?.cambios.find((c) => c.campo === 'transporte')?.valorNuevo;

  it('crea los tramos del adicional ya asignados al conductor y vehículo del original', async () => {
    const { servicio, repositorio, registrarVarios, operativosServicio } =
      armar({
        operativos: [
          operativo(1, '08:00', '12:00', { conductorId: 7, vehiculoId: 80 }),
          operativo(2, '13:00', '15:00', { origenId: 1 }),
        ],
        tramos: [
          tramo(10, 1, '08:00', '12:00', { conductorId: 7, vehiculoId: 80 }),
        ],
      });

    const resultado = await servicio.heredarDeOriginal(
      { padreId: 1, adicionalId: 2 },
      AUTOR,
    );

    expect(resultado).toEqual({ heredado: true, motivo: null });
    expect(repositorio.crearTramosDevolviendo).toHaveBeenCalledWith(
      [
        expect.objectContaining({
          operativoId: 2,
          tipo: 'COMPLETO',
          conductorId: 7,
          vehiculoId: 80,
        }),
      ],
      expect.anything(),
    );
    // Una traza por tramo heredado, que dice de dónde salió, y el asiento del adicional.
    const tramoHeredado = asientos(registrarVarios).find(
      (a) => a.entidad === 't_tramo_transporte',
    );
    expect(tramoHeredado?.cambios).toEqual(
      expect.arrayContaining([
        { campo: 'cond_id', valorNuevo: '7' },
        {
          campo: 'herencia',
          valorNuevo: 'heredado de OPE-001, donde lo asignó la DAF',
        },
      ]),
    );
    expect(textoTransporte(registrarVarios)).toBe(
      'heredado de OPE-001, donde lo asignó la DAF',
    );
    // El reflejo del operativo se sincroniza con el primer tramo (regla 10).
    expect(operativosServicio.asignarTransporte).toHaveBeenCalledWith(
      2,
      { conductorId: 7, vehiculoId: 80 },
      AUTOR,
    );
  });

  it('si el conductor no puede, el adicional nace PENDIENTE y la traza dice por qué', async () => {
    const { servicio, repositorio, registrarVarios, operativosServicio } =
      armar({
        operativos: [
          operativo(1, '08:00', '12:00', { conductorId: 7, vehiculoId: 80 }),
          // Se cruza con el original: el mismo conductor no puede estar en los dos (RN-28).
          operativo(2, '11:00', '13:00', { origenId: 1 }),
        ],
        tramos: [
          tramo(10, 1, '08:00', '12:00', { conductorId: 7, vehiculoId: 80 }),
        ],
      });

    const resultado = await servicio.heredarDeOriginal(
      { padreId: 1, adicionalId: 2 },
      AUTOR,
    );

    expect(resultado.heredado).toBe(false);
    expect(resultado.motivo).toContain('Se pisa con OPE-001');
    // Los tramos nacen igual, LIBRES: la DAF los asigna como cualquier otro.
    expect(repositorio.crearTramosDevolviendo).toHaveBeenCalledWith(
      [expect.objectContaining({ conductorId: null, vehiculoId: null })],
      expect.anything(),
    );
    expect(textoTransporte(registrarVarios)).toContain(
      'sin heredar · No se puede asignar a PÉREZ JUAN',
    );
    expect(operativosServicio.asignarTransporte).not.toHaveBeenCalled();
  });

  it('si el original no tenía transporte, no hereda y lo deja asentado', async () => {
    const { servicio, repositorio, registrar } = armar({
      operativos: [
        operativo(1, '08:00', '12:00'),
        operativo(2, '13:00', '15:00', { origenId: 1 }),
      ],
    });

    const resultado = await servicio.heredarDeOriginal(
      { padreId: 1, adicionalId: 2 },
      AUTOR,
    );

    expect(resultado).toEqual({ heredado: false, motivo: null });
    expect(repositorio.crearTramosDevolviendo).not.toHaveBeenCalled();
    expect(registrar).toHaveBeenCalledWith(
      expect.objectContaining({
        entidad: 't_operativo',
        entidadId: 2,
        cambios: [
          {
            campo: 'transporte',
            valorNuevo:
              'sin heredar · el operativo original no tenía transporte asignado',
          },
        ],
      }),
    );
  });

  it('«dejar y retirar» con dos conductores: cada tramo recibe el del tramo del mismo tipo', async () => {
    const { servicio, repositorio } = armar({
      operativos: [
        operativo(1, '08:00', '16:00', {
          tipoTransporte: 'INICIO_Y_FIN',
          conductorId: 7,
          vehiculoId: 80,
        }),
        operativo(2, '17:00', '21:00', {
          tipoTransporte: 'INICIO_Y_FIN',
          origenId: 1,
        }),
      ],
      tramos: [
        tramo(10, 1, '08:00', '08:30', {
          tipo: 'DEJAR',
          conductorId: 7,
          vehiculoId: 80,
        }),
        tramo(11, 1, '15:30', '16:00', {
          tipo: 'RETIRAR',
          conductorId: 8,
          vehiculoId: 81,
        }),
      ],
    });

    const resultado = await servicio.heredarDeOriginal(
      { padreId: 1, adicionalId: 2 },
      AUTOR,
    );

    expect(resultado).toEqual({ heredado: true, motivo: null });
    expect(repositorio.crearTramosDevolviendo).toHaveBeenCalledWith(
      [
        expect.objectContaining({
          tipo: 'DEJAR',
          horaInicio: '17:00',
          conductorId: 7,
          vehiculoId: 80,
        }),
        expect.objectContaining({
          tipo: 'RETIRAR',
          horaFin: '21:00',
          conductorId: 8,
          vehiculoId: 81,
        }),
      ],
      expect.anything(),
    );
  });

  it('sin tramo del mismo tipo en el original, usa su reflejo (conductor y vehículo del operativo)', async () => {
    const { servicio, repositorio } = armar({
      operativos: [
        // Asignado por la ruta clásica antes de los tramos: solo tiene el reflejo.
        operativo(1, '08:00', '12:00', { conductorId: 8, vehiculoId: 81 }),
        operativo(2, '13:00', '15:00', { origenId: 1 }),
      ],
    });

    await servicio.heredarDeOriginal({ padreId: 1, adicionalId: 2 }, AUTOR);

    expect(repositorio.crearTramosDevolviendo).toHaveBeenCalledWith(
      [expect.objectContaining({ conductorId: 8, vehiculoId: 81 })],
      expect.anything(),
    );
  });

  it('si el adicional ya tiene tramos, no los toca (idempotente)', async () => {
    const { servicio, repositorio, registrar } = armar({
      operativos: [
        operativo(1, '08:00', '12:00', { conductorId: 7, vehiculoId: 80 }),
        operativo(2, '13:00', '15:00', { origenId: 1 }),
      ],
      tramos: [tramo(20, 2, '13:00', '15:00')],
    });

    const resultado = await servicio.heredarDeOriginal(
      { padreId: 1, adicionalId: 2 },
      AUTOR,
    );

    expect(resultado).toEqual({ heredado: false, motivo: null });
    expect(repositorio.crearTramosDevolviendo).not.toHaveBeenCalled();
    expect(registrar).not.toHaveBeenCalled();
  });
});

describe('Tramos sin vehículo: se evalúa con lo que se guarda (2026-10-15)', () => {
  it('asignar sin vehículo no choca con el taller de la placa habitual', async () => {
    const { servicio, repositorio } = armar({
      tramos: [tramo(10, 1, '08:00', '12:00')],
    });
    repositorio.vehiculosEnTaller.mockResolvedValue(new Set([80]));

    const { evaluacion } = await servicio.asignarBloque(
      { fecha: FECHA, operativoIds: [1], conductorId: 7, vehiculoId: null },
      AUTOR,
    );

    // Solo el aviso de que falta la placa (G2): ni taller ni nada de la habitual.
    expect(evaluacion.estado).toBe('AVISO');
    expect(evaluacion.vehiculoId).toBeNull();
    expect(evaluacion.motivos).toEqual([
      {
        codigo: 'SIN_VEHICULO',
        mensaje: 'Asignado sin vehículo: falta la placa.',
        tipo: 'AVISO',
      },
    ]);
    expect(repositorio.asignarTramos).toHaveBeenCalledWith(
      [10],
      7,
      null,
      expect.anything(),
    );
  });

  it('asignar sin vehículo no aplica los asientos de la placa habitual', async () => {
    const personal = [1, 2, 3].map((n) => ({
      funcionarioId: 200 + n,
      funcionario: { apellidos: 'A', nombres: 'B' },
    }));
    const { servicio, repositorio } = armar({
      operativos: [operativo(1, '08:00', '12:00', { personal })],
      tramos: [tramo(10, 1, '08:00', '12:00')],
    });
    repositorio.vehiculosActivos.mockResolvedValue([
      { id: 80, placa: 'PMA-7056', asientos: 1 },
      { id: 81, placa: 'PMA-7057', asientos: 10 },
    ]);

    const { evaluacion } = await servicio.asignarBloque(
      { fecha: FECHA, operativoIds: [1], conductorId: 7, vehiculoId: null },
      AUTOR,
    );

    expect(evaluacion.motivos.map((m) => m.codigo)).not.toContain('ASIENTOS');
  });

  it('la lista de candidatos sigue proponiendo la placa habitual, con su taller', async () => {
    const { servicio, repositorio } = armar({
      tramos: [tramo(10, 1, '08:00', '12:00')],
    });
    repositorio.vehiculosEnTaller.mockResolvedValue(new Set([80]));

    const resultado = await servicio.evaluarBloque(FECHA, [1]);
    const juan = resultado.find((r) => r.conductorId === 7);

    expect(juan?.vehiculoId).toBe(80);
    expect(juan?.motivos.map((m) => m.codigo)).toContain('VEHICULO_EN_TALLER');
  });

  it('el adicional hereda sin vehículo si la placa del original ya no está activa', async () => {
    const { servicio, repositorio } = armar({
      operativos: [
        operativo(1, '08:00', '12:00', { conductorId: 7, vehiculoId: 99 }),
        operativo(2, '13:00', '15:00', { origenId: 1 }),
      ],
      tramos: [
        tramo(10, 1, '08:00', '12:00', { conductorId: 7, vehiculoId: 99 }),
      ],
    });
    repositorio.vehiculosEnTaller.mockResolvedValue(new Set([80]));

    const resultado = await servicio.heredarDeOriginal(
      { padreId: 1, adicionalId: 2 },
      AUTOR,
    );

    expect(resultado.heredado).toBe(true);
    const creados = (
      repositorio.crearTramosDevolviendo.mock.calls[0] as [
        { conductorId: number | null; vehiculoId: number | null }[],
      ]
    )[0];
    expect(creados.every((t) => t.conductorId === 7)).toBe(true);
    expect(creados.every((t) => t.vehiculoId === null)).toBe(true);
  });
});

describe('vehiculoPropuesto', () => {
  const diaDe = async (
    opciones: Parameters<typeof armar>[0],
    vehiculos?: { id: number; placa: string; asientos: number }[],
  ) => {
    const { servicio, repositorio } = armar(opciones);
    if (vehiculos) repositorio.vehiculosActivos.mockResolvedValue(vehiculos);
    const dia = await servicio.datosDelDia(FECHA);
    return { servicio, dia };
  };

  it('la que ya usa hoy gana a la habitual', async () => {
    const { servicio, dia } = await diaDe({
      tramos: [
        tramo(10, 1, '08:00', '09:00', { conductorId: 7, vehiculoId: 81 }),
      ],
    });
    expect(servicio.vehiculoPropuesto(dia.conductores[0], new Set(), dia)).toBe(
      81,
    );
  });

  it('sin tramos hoy propone la habitual; excluir el tramo de hoy también', async () => {
    const { servicio, dia } = await diaDe({
      tramos: [
        tramo(10, 1, '08:00', '09:00', { conductorId: 7, vehiculoId: 81 }),
      ],
    });
    expect(
      servicio.vehiculoPropuesto(dia.conductores[0], new Set([10]), dia),
    ).toBe(80);
  });

  it('una habitual dada de baja no se propone: null', async () => {
    const { servicio, dia } = await diaDe({}, [
      { id: 81, placa: 'PMA-7057', asientos: 10 },
    ]);
    expect(
      servicio.vehiculoPropuesto(dia.conductores[0], new Set(), dia),
    ).toBeNull();
  });
});

describe('Sustitución de flota: evaluarVehiculos (2026-10-15)', () => {
  const escenario = () => {
    const armado = armar({
      tramos: [
        tramo(10, 1, '08:00', '12:00'),
        // La 81 ya está con ZAMORA ANA en la misma franja.
        tramo(11, 2, '09:00', '11:00', {
          conductorId: 8,
          vehiculoId: 81,
          conductor: { id: 8, nombreCompleto: 'ZAMORA ANA' },
          vehiculo: { id: 81, placa: 'PMA-7057' },
        }),
      ],
    });
    armado.repositorio.vehiculosActivos.mockResolvedValue([
      {
        id: 80,
        placa: 'PMA-7056',
        asientos: 10,
        tipo: null,
        descripcion: null,
      },
      {
        id: 81,
        placa: 'PMA-7057',
        asientos: 10,
        tipo: null,
        descripcion: null,
      },
      {
        id: 82,
        placa: 'PMA-7058',
        asientos: 10,
        tipo: null,
        descripcion: 'Blanca',
      },
    ]);
    armado.repositorio.vehiculosEnTaller.mockResolvedValue(new Set([82]));
    return armado;
  };

  it('cada placa con su veredicto: la propuesta primero, ocupada y en taller como DURO', async () => {
    const { servicio } = escenario();

    const r = await servicio.evaluarVehiculos(FECHA, [1], undefined, 7);

    expect(r.propuestoId).toBe(80);
    expect(r.vehiculos.map((v) => v.vehiculoId)).toEqual([80, 81, 82]);
    const [propia, ocupada, taller] = r.vehiculos;
    expect(propia).toMatchObject({
      propuesto: true,
      estado: 'OK',
      ocupadaPor: null,
    });
    expect(ocupada.estado).toBe('DURO');
    expect(ocupada.ocupadaPor).toEqual({
      conductorId: 8,
      nombre: 'ZAMORA ANA',
      horaInicio: '09:00',
      horaFin: '11:00',
    });
    expect(ocupada.motivos[0]).toMatchObject({
      codigo: 'PLACA_OCUPADA',
      tipo: 'DURO',
    });
    expect(taller).toMatchObject({ estado: 'DURO', descripcion: 'Blanca' });
    expect(taller.motivos.map((m) => m.codigo)).toContain('VEHICULO_EN_TALLER');
  });

  it('no escribe nada', async () => {
    const { servicio, repositorio, registrar } = escenario();

    await servicio.evaluarVehiculos(FECHA, [1], undefined, 7);

    expect(repositorio.asignarTramos).not.toHaveBeenCalled();
    expect(registrar).not.toHaveBeenCalled();
  });

  it('conductor inexistente → 404', async () => {
    const { servicio } = escenario();
    await expect(
      servicio.evaluarVehiculos(FECHA, [1], undefined, 999),
    ).rejects.toBeInstanceOf(RecursoNoEncontradoError);
  });

  it('asignar con otra placa libre que la propuesta funciona y no avisa SIN_VEHICULO', async () => {
    const { servicio, repositorio } = escenario();
    repositorio.vehiculosEnTaller.mockResolvedValue(new Set());

    const { evaluacion } = await servicio.asignarBloque(
      { fecha: FECHA, operativoIds: [1], conductorId: 7, vehiculoId: 82 },
      AUTOR,
    );

    expect(evaluacion.vehiculoId).toBe(82);
    expect(evaluacion.motivos.map((m) => m.codigo)).not.toContain(
      'SIN_VEHICULO',
    );
    expect(repositorio.asignarTramos).toHaveBeenCalledWith(
      [10],
      7,
      82,
      expect.anything(),
    );
  });
});
