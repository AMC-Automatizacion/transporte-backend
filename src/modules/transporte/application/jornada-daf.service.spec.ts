/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Transporte DAF · planificar el día (flujo guiado en 4 pasos)
 * Archivo: jornada-daf.service.spec.ts
 * Responsabilidad: Verificar el resumen, los candidatos, la confirmación de vehículos y la emisión de hojas.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-10-08
 */

import {
  RolDepartamental,
  TipoTramo,
  TipoTransporte,
  TurnoConductor,
} from '@prisma/client';

import type { AuditoriaService } from '../../../common/auditoria/auditoria.service';
import {
  RecursoNoEncontradoError,
  ReglaNegocioError,
  ValidacionError,
} from '../../../common/errors/errores-dominio';
import type { VentanaCargaService } from '../../configuracion/application/ventana-carga.service';
import type { CuadroDiarioService } from '../../cuadro-diario/application/cuadro-diario.service';
import type { ElegibilidadService } from '../../talento-operativo/application/elegibilidad.service';
import type { JornadaDafRepository } from '../infrastructure/jornada-daf.repository';
import type {
  PlanificacionTransporteRepository,
  TramoCompleto,
} from '../infrastructure/planificacion-transporte.repository';
import type { CapacidadFlotaService } from './capacidad-flota.service';
import { JornadaDafService } from './jornada-daf.service';
import type { OptimizacionTransporteService } from './optimizacion-transporte.service';
import type {
  DatosDelDia,
  EvaluacionConductor,
  PlanificacionTransporteService,
} from './planificacion-transporte.service';
import type { PreparacionTransporteService } from './preparacion-transporte.service';
import { huellaDeTramos } from './politicas/hoja-ruta-emision';
import { franjaDe } from './politicas/linea-de-tiempo';

const INICIO = '05:00';

/** La jornada 24/7 (2026-10-23): sin límite de horas, como el ocasional de antes. */
const VEINTICUATRO_SIETE = {
  nombre: 'Lunes a Domingo 24/7',
  dias: [1, 2, 3, 4, 5, 6, 7],
  horaInicio: null,
  horaFin: null,
};
const FECHA = new Date(Date.UTC(2026, 9, 9));
const AUTOR = { usuarioId: 7, rol: RolDepartamental.DAF };
const CALDERON = { id: 3, nombre: 'Calderón', sector: 'NORTE' };

const tramo = (
  id: number,
  cambios: Partial<Record<string, unknown>> = {},
): TramoCompleto =>
  ({
    id,
    operativoId: id,
    tipo: TipoTramo.COMPLETO,
    horaInicio: '08:00',
    horaFin: '16:30',
    conductorId: null,
    vehiculoId: null,
    compartidoConTramoId: null,
    zonalOrigen: CALDERON,
    zonalDestino: CALDERON,
    descripcion: null,
    operativo: { identificador: `OCPMO-00${id}` },
    conductor: null,
    vehiculo: null,
    ...cambios,
  }) as unknown as TramoCompleto;

const VEHICULOS = [
  { id: 11, placa: 'PMA0011', asientos: 4, tipo: 'CAMIONETA' },
  { id: 12, placa: 'PMA0012', asientos: 4, tipo: 'CAMIONETA' },
  { id: 13, placa: 'PMA7058', asientos: 4, tipo: 'CAMIONETA' },
];

const dia = (cambios: Partial<DatosDelDia> = {}): DatosDelDia =>
  ({
    parametros: {
      inicioJornada: INICIO,
      ventanasTurno: {
        DIA: franjaDe('06:00', '18:00', INICIO),
        NOCHE: franjaDe('18:00', '07:00', INICIO),
        ECU_NOCHE: franjaDe('20:00', '04:00', INICIO),
      },
    },
    conductores: [
      {
        id: 1,
        nombreCompleto: 'Kevin Escaleras',
        vehiculoHabitualId: 11,
        jornadaLaboral: VEINTICUATRO_SIETE,
      },
      {
        id: 2,
        nombreCompleto: 'Marco Toapanta',
        vehiculoHabitualId: 12,
        jornadaLaboral: VEINTICUATRO_SIETE,
      },
    ],
    vehiculos: VEHICULOS,
    tramosHoy: [],
    turnos: new Map([
      [1, TurnoConductor.DIA],
      [2, TurnoConductor.NOCHE],
    ]),
    activados: new Set(),
    ausentes: new Set(),
    enTaller: new Set([13]),
    ...cambios,
  }) as unknown as DatosDelDia;

const armar = (
  datos: DatosDelDia,
  opciones: {
    evaluaciones?: EvaluacionConductor[];
    evaluarConductor?: jest.Mock;
    filasJornada?: unknown[];
    emisiones?: unknown[];
    finDelDia?: unknown[];
    tramosDeFecha?: TramoCompleto[];
    /** Operativos que se suman a los dos de siempre (2026-10-23). */
    operativosExtra?: unknown[];
    /** Reparto de carga de los conductores (2026-10-30), por conductor. */
    reparto?: Map<number, unknown>;
  } = {},
) => {
  const repartoDeConductores = jest
    .fn()
    .mockResolvedValue(opciones.reparto ?? new Map());
  const registrar = jest.fn().mockResolvedValue(undefined);
  const guardarVehiculoJornada = jest.fn().mockResolvedValue(undefined);
  const registrarEmision = jest
    .fn()
    .mockImplementation((_f: Date, conductorId: number) =>
      Promise.resolve({
        id: 100 + conductorId,
        emitidaEn: new Date('2026-10-09T20:00:00Z'),
      }),
    );
  const declarar = jest.fn().mockResolvedValue({
    vehiculosRequeridos: 3,
    veredicto: { hayAdvertencia: false },
  });
  const obtenerPorFecha = jest.fn().mockResolvedValue({ id: 1 });
  const transporteFinalizado = jest.fn().mockResolvedValue(false);
  const finalizarTransporte = jest
    .fn()
    .mockResolvedValue({ estado: 'APROBADO' });
  const operativos = [
    {
      id: 1,
      identificador: 'OCPMO-001',
      horaInicio: '08:00',
      horaFin: '16:30',
      tipoTransporte: TipoTransporte.COMPLETO,
      estadoTransporte: 'PENDIENTE',
      esMacrooperativo: false,
      transporteLiberadoEn: null,
      formulario: { numero: 2, nombre: 'PMO' },
      zonales: [{ zonal: CALDERON }],
      personal: [{ funcionarioId: 50 }],
    },
    {
      id: 2,
      identificador: 'OCPMO-002',
      horaInicio: '09:00',
      horaFin: '12:00',
      tipoTransporte: TipoTransporte.PROPIOS_MEDIOS,
      estadoTransporte: 'PENDIENTE',
      esMacrooperativo: false,
      transporteLiberadoEn: null,
      formulario: { numero: 2, nombre: 'PMO' },
      zonales: [{ zonal: CALDERON }],
      personal: [{ funcionarioId: 51 }],
    },
    ...(opciones.operativosExtra ?? []),
  ];

  const planificacion = {
    datosDelDia: jest.fn().mockResolvedValue(datos),
    evaluarConductor:
      opciones.evaluarConductor ??
      jest.fn().mockReturnValue({ estado: 'OK', motivos: [] }),
    conduccionDe: (ops: { id: number }[]) => ({
      esPatrulla: false,
      esNocturno: false,
      operativoIds: ops.map((o) => o.id),
    }),
    tramoEvaluado: (t: TramoCompleto, inicio: string) => ({
      franja: franjaDe(t.horaInicio, t.horaFin, inicio),
      origen: null,
      destino: null,
      etiqueta: String(t.id),
    }),
    evaluarConContexto: jest.fn().mockResolvedValue({
      evaluaciones: opciones.evaluaciones ?? [],
      dia: datos,
      operativos,
      existentes: datos.tramosHoy.filter((t) => t.operativoId === 1),
      bloque: {
        tramos: [
          {
            franja: franjaDe('08:00', '16:30', INICIO),
            origen: null,
            destino: null,
            etiqueta: 'OCPMO-001',
          },
        ],
        idsTramos: datos.tramosHoy
          .filter((t) => t.operativoId === 1)
          .map((t) => t.id),
      },
    }),
  };
  const repositorio = {
    operativosDeFecha: jest.fn().mockResolvedValue(operativos),
    vehiculosActivos: jest.fn().mockResolvedValue(VEHICULOS),
    vehiculosEnTaller: jest.fn().mockResolvedValue(new Set([13])),
    paradasEnTaller: jest.fn().mockResolvedValue([
      {
        id: 70,
        vehiculoId: 13,
        desde: FECHA,
        hasta: FECHA,
        motivo: 'Reparación',
      },
    ]),
    salidasDeLaSemana: jest.fn().mockResolvedValue([
      { vehiculoId: 11, fecha: new Date(FECHA.getTime() - 86_400_000) },
      { vehiculoId: 11, fecha: new Date(FECHA.getTime() - 2 * 86_400_000) },
      { vehiculoId: 12, fecha: new Date(FECHA.getTime() - 86_400_000) },
    ]),
    ultimaGuardaAntesDe: jest
      .fn()
      .mockResolvedValue(new Map([[12, 'Garaje Matriz']])),
    tramosDeFecha: jest
      .fn()
      .mockResolvedValue(opciones.tramosDeFecha ?? datos.tramosHoy),
    conductoresActivos: jest.fn().mockResolvedValue(datos.conductores),
    turnosPublicadosEnRango: jest.fn().mockResolvedValue(
      [...datos.turnos].map(([conductorId, turno]) => ({
        conductorId,
        turno,
        fecha: FECHA,
      })),
    ),
    conductoresAusentes: jest.fn().mockResolvedValue(datos.ausentes),
    zonalesActivas: jest
      .fn()
      .mockResolvedValue([{ ...CALDERON, esDmq: false }]),
    garajesAutorizados: jest.fn().mockResolvedValue([
      {
        id: 3,
        nombre: 'Garaje Norte (Carcelén)',
        zonal: { id: 3, sector: 'NORTE' },
      },
      {
        id: 4,
        nombre: 'Garaje Sur (Quitumbe)',
        zonal: { id: 5, sector: 'SUR' },
      },
    ]),
  };
  const jornada = {
    vehiculosDeJornada: jest
      .fn()
      .mockResolvedValue(opciones.filasJornada ?? []),
    emisionesDe: jest.fn().mockResolvedValue(opciones.emisiones ?? []),
    guardarVehiculoJornada,
    soltarConductoresDelDia: jest.fn().mockResolvedValue(undefined),
    registrarEmision,
    ejecutarEnTransaccion: jest
      .fn()
      .mockImplementation((operacion: (c: unknown) => Promise<unknown>) =>
        operacion({}),
      ),
  };
  const preparacion = {
    preparar: jest.fn().mockResolvedValue({
      cuadro: { existe: true, estado: 'APROBADO', operativos: 2, listo: true },
      turnos: { cargados: true, publicados: true },
      conductoresIncompletos: [],
    }),
  };

  const servicio = new JornadaDafService(
    planificacion as unknown as PlanificacionTransporteService,
    {
      finDelDia: jest.fn().mockResolvedValue(opciones.finDelDia ?? []),
    } as unknown as OptimizacionTransporteService,
    preparacion as unknown as PreparacionTransporteService,
    {
      calcular: jest.fn().mockResolvedValue({
        calculada: { conductoresHabiles: 2, vehiculosHabiles: 2 },
      }),
      verificarDemanda: jest.fn().mockResolvedValue({
        fecha: FECHA,
        declarada: null,
        vehiculosRequeridos: 3,
        veredicto: null,
      }),
      declarar,
    } as unknown as CapacidadFlotaService,
    {
      obtenerPorFecha,
      transporteFinalizado,
      finalizarTransporte,
      estadoTransporte: jest.fn().mockResolvedValue({
        habilitado: true,
        registroAbierto: false,
        departamentosPendientes: [],
      }),
    } as unknown as CuadroDiarioService,
    {
      obtenerEstado: jest.fn().mockResolvedValue({
        abierta: true,
        horaApertura: '15:55',
        horaCierre: '16:50',
        mensaje: 'Abierta',
        zonaHoraria: 'America/Guayaquil',
      }),
    } as unknown as VentanaCargaService,
    repositorio as unknown as PlanificacionTransporteRepository,
    jornada as unknown as JornadaDafRepository,
    { registrar } as unknown as AuditoriaService,
    { repartoDeConductores } as unknown as ElegibilidadService,
  );
  return {
    servicio,
    transporteFinalizado,
    finalizarTransporte,
    repartoDeConductores,
    registrar,
    guardarVehiculoJornada,
    registrarEmision,
    declarar,
    obtenerPorFecha,
  };
};

const capturar = async (promesa: Promise<unknown>): Promise<unknown> =>
  promesa.catch((error: unknown) => error);

describe('JornadaDafService · resumen', () => {
  it('dice si la DAF ya finalizó el transporte, con el cuadro al día (2026-12-11)', async () => {
    const { servicio, transporteFinalizado } = armar(
      dia({ tramosHoy: [tramo(1)] }),
    );
    transporteFinalizado.mockResolvedValue(true);

    const r = await servicio.resumen(FECHA);

    expect(r.finalizado).toBe(true);
    expect(transporteFinalizado).toHaveBeenCalledWith(FECHA);
  });

  it('«Finalizar transporte» delega en el cuadro y devuelve su estado (2026-12-11)', async () => {
    const { servicio, finalizarTransporte } = armar(dia({ tramosHoy: [] }));

    await expect(servicio.finalizar(FECHA)).resolves.toEqual({
      fecha: FECHA.toISOString().slice(0, 10),
      estado: 'APROBADO',
    });
    expect(finalizarTransporte).toHaveBeenCalledWith(FECHA);
  });

  it('el vehículo de otra institución no pide transporte y se cuenta aparte (2026-10-23)', async () => {
    const { servicio } = armar(dia({ tramosHoy: [tramo(1)] }), {
      operativosExtra: [
        {
          id: 3,
          identificador: 'OCPMO-003',
          horaInicio: '09:00',
          horaFin: '12:00',
          tipoTransporte: TipoTransporte.OTRA_INSTITUCION,
          estadoTransporte: 'PENDIENTE',
          esMacrooperativo: false,
          transporteLiberadoEn: null,
          formulario: { numero: 2, nombre: 'PMO' },
          zonales: [{ zonal: CALDERON }],
          personal: [{ funcionarioId: 52 }],
        },
      ],
    });

    const r = await servicio.resumen(FECHA);

    expect(r.totales).toEqual(
      expect.objectContaining({
        operativos: 1,
        propiosMedios: 1,
        otraInstitucion: 1,
      }),
    );
    expect(r.operativos.map((o) => o.id)).toEqual([1]);
  });

  it('cuenta solo los operativos que piden transporte y deriva el paso', async () => {
    const { servicio } = armar(dia({ tramosHoy: [tramo(1)] }), {
      filasJornada: [
        { vehiculoId: 11, sale: true, registradoEn: new Date() },
        { vehiculoId: 12, sale: true, registradoEn: new Date() },
        { vehiculoId: 13, sale: false, registradoEn: new Date() },
      ],
    });

    const r = await servicio.resumen(FECHA);

    expect(r.totales).toEqual(
      expect.objectContaining({
        operativos: 1,
        cubiertos: 0,
        sinConductor: 1,
        propiosMedios: 1,
        vehiculosDisponibles: 2,
        enTaller: 1,
      }),
    );
    expect(r.preparacion.listos).toBe(true);
    expect(r.pasos.pasoInicial).toBe(2);
    expect(r.operativos[0]).toEqual(
      expect.objectContaining({
        identificador: 'OCPMO-001',
        formulario: '2. PMO',
        zonal: 'Calderón',
        cubierto: false,
      }),
    );
  });

  it('suma las lecturas de «Planificar el día» sin cambiar los requisitos (2026-11-25, B1-B3)', async () => {
    const filasJornada = [
      { vehiculoId: 11, sale: true, registradoEn: new Date() },
      { vehiculoId: 12, sale: false, registradoEn: new Date() },
      { vehiculoId: 13, sale: false, registradoEn: new Date() },
    ];
    const base = armar(dia({ tramosHoy: [tramo(1)] }), { filasJornada });
    const conLicencias = armar(
      dia({
        tramosHoy: [tramo(1)],
        conductores: [
          {
            id: 1,
            nombreCompleto: 'Kevin Escaleras',
            vehiculoHabitualId: 11,
            jornadaLaboral: VEINTICUATRO_SIETE,
            licenciaVencimiento: null,
          },
          {
            id: 2,
            nombreCompleto: 'Marco Toapanta',
            vehiculoHabitualId: 12,
            jornadaLaboral: VEINTICUATRO_SIETE,
            // Vence el día anterior a la jornada (09-OCT-2026): vencida.
            licenciaVencimiento: new Date(Date.UTC(2026, 9, 8)),
          },
        ] as unknown as DatosDelDia['conductores'],
      }),
      { filasJornada },
    );

    const r = await conLicencias.servicio.resumen(FECHA);
    const sinAviso = await base.servicio.resumen(FECHA);

    expect(r.totales).toEqual(
      expect.objectContaining({
        conductoresConTurno: 2,
        conductoresDemanda: 3,
        // Sale solo la 11, y Kevin la tiene como habitual.
        vehiculosDisponibles: 1,
        vehiculosConHabitual: 1,
      }),
    );
    expect(
      r.vehiculos.lista.map((v) => [v.id, v.conConductorHabitual]),
    ).toEqual([
      [11, true],
      [12, true],
      [13, false],
    ]);
    // B1 y B2 (2026-11-26): el conductor habitual y la parada de taller, solo lectura.
    expect(
      r.vehiculos.lista.map((v) => [v.id, v.conductorHabitual, v.parada]),
    ).toEqual([
      [11, { id: 1, nombre: 'Kevin Escaleras' }, null],
      [12, { id: 2, nombre: 'Marco Toapanta' }, null],
      [
        13,
        null,
        {
          id: 70,
          desde: '2026-10-09',
          hasta: '2026-10-09',
          motivo: 'Reparación',
        },
      ],
    ]);
    expect(r.preparacion.licencias).toEqual({
      sinFecha: [{ id: 1, nombre: 'Kevin Escaleras' }],
      vencidas: [{ id: 2, nombre: 'Marco Toapanta' }],
    });
    // El aviso no bloquea: requisitos, listos y pendientes iguales que sin él.
    expect(r.preparacion.listos).toBe(sinAviso.preparacion.listos);
    expect(r.preparacion.listos).toBe(true);
    expect(r.preparacion.pendientes).toEqual(sinAviso.preparacion.pendientes);
    expect(r.preparacion.requisitos).toEqual(sinAviso.preparacion.requisitos);
    expect(r.pasos).toEqual(sinAviso.pasos);
  });

  it('«Se guarda en» ofrece solo los garajes autorizados del catálogo, por su nombre', async () => {
    const { servicio } = armar(dia({ tramosHoy: [tramo(1)] }));

    const r = await servicio.resumen(FECHA);

    expect(r.garajes).toEqual([
      { id: 3, nombre: 'Garaje Norte (Carcelén)' },
      { id: 4, nombre: 'Garaje Sur (Quitumbe)' },
    ]);
  });

  it('los avisos van en el carril del conductor, sin repetir el mismo código', async () => {
    const evaluarConductor = jest.fn().mockReturnValue({
      estado: 'AVISO',
      motivos: [
        {
          codigo: 'FUERA_DE_TURNO',
          mensaje: 'Fuera de su turno.',
          tipo: 'AVISO',
        },
      ],
    });
    const asignado = (id: number) =>
      tramo(id, {
        conductorId: 2,
        vehiculoId: 12,
        conductor: { id: 2, nombreCompleto: 'Marco Toapanta' },
        vehiculo: { id: 12, placa: 'PMA0012' },
      });
    const { servicio } = armar(dia({ tramosHoy: [asignado(1), asignado(3)] }), {
      evaluarConductor,
    });

    const r = await servicio.resumen(FECHA);
    const marco = r.conductores.find((c) => c.id === 2);

    expect(marco?.avisos).toEqual([
      {
        codigo: 'FUERA_DE_TURNO',
        mensaje: 'Fuera de su turno.',
        tipo: 'AVISO',
      },
    ]);
    expect(marco?.placa).toBe('PMA0012');
    expect(marco?.hojaRuta).toEqual({ estado: 'PENDIENTE', emitidaEn: null });
    expect(r.totales.cubiertos).toBe(1);
    expect(r.totales.avisos).toBe(1);
  });

  it('el dejar y el retirar de un mismo operativo se evalúan JUNTOS, como al asignar (2026-10-20)', async () => {
    const evaluarConductor = jest
      .fn()
      .mockReturnValue({ estado: 'OK', motivos: [] });
    const deMarco = {
      operativoId: 1,
      conductorId: 2,
      vehiculoId: 12,
      conductor: { id: 2, nombreCompleto: 'Marco Toapanta' },
      vehiculo: { id: 12, placa: 'PMA0012' },
    };
    const dejar = tramo(10, {
      ...deMarco,
      tipo: TipoTramo.DEJAR,
      horaInicio: '08:00',
      horaFin: '08:30',
    });
    const retirar = tramo(11, {
      ...deMarco,
      tipo: TipoTramo.RETIRAR,
      horaInicio: '16:00',
      horaFin: '16:30',
    });
    const { servicio } = armar(dia({ tramosHoy: [dejar, retirar] }), {
      evaluarConductor,
    });

    await servicio.resumen(FECHA);

    const deMarcoLlamadas = (evaluarConductor.mock.calls as unknown[][]).filter(
      (llamada) => (llamada[0] as { id: number }).id === 2,
    );
    expect(deMarcoLlamadas).toHaveLength(1);
    const [, , bloque, excluir] = deMarcoLlamadas[0] as [
      unknown,
      unknown,
      { tramos: unknown[]; personas: number },
      Set<number>,
    ];
    expect(bloque.tramos).toHaveLength(2);
    expect(bloque.personas).toBe(1);
    expect([...excluir].sort()).toEqual([10, 11]);
  });

  it('un tramo sin vehículo se evalúa sin vehículo, no con la placa habitual (2026-10-15)', async () => {
    const evaluarConductor = jest
      .fn()
      .mockReturnValue({ estado: 'OK', motivos: [] });
    const sinPlaca = tramo(1, {
      conductorId: 2,
      vehiculoId: null,
      conductor: { id: 2, nombreCompleto: 'Marco Toapanta' },
      vehiculo: null,
    });
    const { servicio } = armar(dia({ tramosHoy: [sinPlaca] }), {
      evaluarConductor,
    });

    await servicio.resumen(FECHA);

    expect(evaluarConductor).toHaveBeenCalled();
    for (const llamada of evaluarConductor.mock.calls as unknown[][]) {
      expect(llamada[1]).toBeNull();
    }
  });

  it('una hoja emitida vuelve a PENDIENTE_CAMBIO si sus tramos cambian', async () => {
    const t1 = tramo(1, { conductorId: 1, vehiculoId: 11 });
    const { servicio } = armar(dia({ tramosHoy: [t1] }), {
      emisiones: [
        {
          conductorId: 1,
          huella: huellaDeTramos([{ ...t1, horaFin: '15:00' }]),
          emitidaEn: new Date('2026-10-09T20:00:00Z'),
        },
      ],
    });

    const r = await servicio.resumen(FECHA);

    expect(r.conductores.find((c) => c.id === 1)?.hojaRuta?.estado).toBe(
      'PENDIENTE_CAMBIO',
    );
  });
});

describe('JornadaDafService · candidatos', () => {
  it('clasifica, marca al asignado actual y lo deja al final; el ocupado dice con qué', async () => {
    const ocupando = tramo(9, {
      operativoId: 9,
      conductorId: 2,
      horaInicio: '07:00',
      horaFin: '10:00',
      operativo: { identificador: 'OCFIJ-001' },
    });
    const actual = tramo(1, { conductorId: 1, vehiculoId: 11 });
    const { servicio } = armar(dia({ tramosHoy: [actual, ocupando] }), {
      evaluaciones: [
        {
          conductorId: 1,
          nombre: 'Kevin Escaleras',
          estado: 'OK',
          motivos: [],
          costo: 0,
          vehiculoId: 11,
        },
        {
          conductorId: 2,
          nombre: 'Marco Toapanta',
          estado: 'DURO',
          motivos: [
            { codigo: 'SOLAPAMIENTO', mensaje: 'Se pisa.', tipo: 'DURO' },
          ],
          costo: 0,
          vehiculoId: 12,
        },
      ],
    });

    const r = await servicio.candidatos(FECHA, 1);

    expect(r.actual).toEqual({ conductorId: 1, nombre: 'Kevin Escaleras' });
    expect(r.candidatos.map((c) => [c.conductorId, c.categoria])).toEqual([
      [2, 'OCUPADO'],
      [1, 'DISPONIBLE'],
    ]);
    expect(r.candidatos[0].motivo).toBe('Ocupado 07H00–10H00 con OCFIJ-001');
    expect(r.candidatos[1]).toEqual(
      expect.objectContaining({ actual: true, placa: 'PMA0011' }),
    );
  });

  it('reparto de carga (2026-10-30): adjunta fatiga y equidad sin cambiar categoría ni orden; la cuota es de los asignables', async () => {
    const actual = tramo(1, { conductorId: 1, vehiculoId: 11 });
    const { servicio, repartoDeConductores } = armar(
      dia({ tramosHoy: [actual] }),
      {
        evaluaciones: [
          {
            conductorId: 1,
            nombre: 'Kevin Escaleras',
            estado: 'OK',
            motivos: [],
            costo: 0,
            vehiculoId: 11,
          },
          {
            conductorId: 2,
            nombre: 'Marco Toapanta',
            estado: 'DURO',
            motivos: [
              { codigo: 'SOLAPAMIENTO', mensaje: 'Se pisa.', tipo: 'DURO' },
            ],
            costo: 0,
            vehiculoId: 12,
          },
        ],
        reparto: new Map([
          [
            1,
            {
              indiceCarga: 12,
              nivelFatiga: 'ROJO',
              factores: [],
              operativos: 5,
              cuotaJusta: 12,
              desviacionCarga: 0,
              nivelEquidad: 'EQUILIBRADO',
            },
          ],
        ]),
      },
    );

    const r = await servicio.candidatos(FECHA, 1);

    // El orden no cambia: el asignado actual sigue al final.
    expect(repartoDeConductores).toHaveBeenCalledWith([2, 1], FECHA, [1]);
    expect(r.candidatos.map((c) => [c.conductorId, c.categoria])).toEqual([
      [2, 'OCUPADO'],
      [1, 'DISPONIBLE'],
    ]);
    expect(r.candidatos[1]).toEqual(
      expect.objectContaining({
        asignable: true,
        indiceCarga: 12,
        nivelFatiga: 'ROJO',
        operativosAsignados: 5,
        cuotaJusta: 12,
        nivelEquidad: 'EQUILIBRADO',
      }),
    );
    // Sin carga calculada, el candidato viaja como antes.
    expect(r.candidatos[0]).not.toHaveProperty('nivelFatiga');
  });
});

describe('JornadaDafService · vehículos que salen', () => {
  it('guarda la lista, audita y declara el conteo con las placas que no salen', async () => {
    const { servicio, guardarVehiculoJornada, registrar, declarar } =
      armar(dia());

    await servicio.confirmarVehiculos(
      FECHA,
      { saleIds: [11], observacion: 'Sin chofer.' },
      AUTOR,
    );

    expect(guardarVehiculoJornada).toHaveBeenCalledTimes(3);
    expect(guardarVehiculoJornada).toHaveBeenCalledWith(
      FECHA,
      12,
      false,
      7,
      expect.anything(),
      null,
    );
    expect(registrar).toHaveBeenCalledWith(
      expect.objectContaining({
        entidad: 't_vehiculo_jornada',
        cambios: [
          expect.objectContaining({
            campo: 'vehiculos_salen',
            valorNuevo: '11',
          }),
        ],
      }),
      expect.anything(),
    );
    expect(declarar).toHaveBeenCalledWith(
      FECHA,
      {
        vehiculosHabiles: 1,
        conductoresHabiles: 2,
        observacion: 'Vehículos que no salen: PMA0012. Sin chofer.',
      },
      AUTOR,
    );
  });

  it('guarda el conductor del día de cada vehículo que sale (2026-12-02)', async () => {
    const { servicio, guardarVehiculoJornada, registrar } = armar(dia());

    // Marco (habitual de la 12) conduce hoy la 11: el habitual solo sugiere.
    await servicio.confirmarVehiculos(
      FECHA,
      { saleIds: [11], conductores: [{ vehiculoId: 11, conductorId: 2 }] },
      AUTOR,
    );

    expect(guardarVehiculoJornada).toHaveBeenCalledWith(
      FECHA,
      11,
      true,
      7,
      expect.anything(),
      2,
    );
    expect(guardarVehiculoJornada).toHaveBeenCalledWith(
      FECHA,
      12,
      false,
      7,
      expect.anything(),
      null,
    );
    const cambios = (
      (registrar as jest.Mock<unknown, [unknown]>).mock.calls[0][0] as {
        cambios: { campo: string; valorNuevo?: string }[];
      }
    ).cambios;
    expect(cambios).toContainEqual({
      campo: 'conductores_del_dia',
      valorNuevo: '11:2',
    });
    expect(registrar).toHaveBeenCalledWith(
      expect.objectContaining({
        entidad: 't_vehiculo_jornada',
      }),
      expect.anything(),
    );
  });

  it('409 si el conductor del día no tiene turno o ya conduce otro vehículo, sin escribir', async () => {
    const sinTurno = armar(
      dia({ turnos: new Map([[1, TurnoConductor.LIBRE]]) }),
    );
    await expect(
      sinTurno.servicio.confirmarVehiculos(
        FECHA,
        { saleIds: [11], conductores: [{ vehiculoId: 11, conductorId: 1 }] },
        AUTOR,
      ),
    ).rejects.toMatchObject({
      statusCode: 409,
      code: 'CONDUCTOR_DEL_DIA_INVALIDO',
      message:
        'Kevin Escaleras no tiene turno publicado ese día: no puede conducir PMA0011.',
    });
    expect(sinTurno.guardarVehiculoJornada).not.toHaveBeenCalled();

    const repetido = armar(dia());
    await expect(
      repetido.servicio.confirmarVehiculos(
        FECHA,
        {
          saleIds: [11, 12],
          conductores: [
            { vehiculoId: 11, conductorId: 1 },
            { vehiculoId: 12, conductorId: 1 },
          ],
        },
        AUTOR,
      ),
    ).rejects.toThrow(/ya conduce PMA0011/);
  });

  it('si salen todos los disponibles, confirma sin observación', async () => {
    const { servicio, declarar } = armar(dia());

    await servicio.confirmarVehiculos(FECHA, { saleIds: [11, 12] }, AUTOR);

    expect(declarar).toHaveBeenCalledWith(
      FECHA,
      { vehiculosHabiles: 2, conductoresHabiles: 2, observacion: undefined },
      AUTOR,
    );
  });

  it('un vehículo en taller no puede salir', async () => {
    const { servicio, guardarVehiculoJornada } = armar(dia());

    const error = await capturar(
      servicio.confirmarVehiculos(FECHA, { saleIds: [11, 13] }, AUTOR),
    );

    // 409 (2026-12-03): el periodo de taller de Flota manda.
    expect(error).toBeInstanceOf(ReglaNegocioError);
    expect((error as ReglaNegocioError).code).toBe('VEHICULO_NO_DISPONIBLE');
    expect((error as Error).message).toBe(
      'PMA7058 está en el taller ese día (registrado en Flota): no puede salir.',
    );
    expect(guardarVehiculoJornada).not.toHaveBeenCalled();
  });

  it('un vehículo de baja o que no existe se rechaza con 409', async () => {
    const { servicio } = armar(dia());

    const error = await capturar(
      servicio.confirmarVehiculos(FECHA, { saleIds: [99] }, AUTOR),
    );
    expect(error).toBeInstanceOf(ReglaNegocioError);
    expect((error as ReglaNegocioError).code).toBe('VEHICULO_NO_DISPONIBLE');
  });

  it('la lista suma el periodo de taller de Flota, el uso de la semana y el garaje (2026-12-03)', async () => {
    const { servicio } = armar(dia());

    const { vehiculos } = await servicio.vehiculosDeJornada(FECHA);

    const de = (id: number) => vehiculos.find((v) => v.id === id);
    expect(de(13)).toEqual(
      expect.objectContaining({
        enTaller: true,
        taller: {
          id: 70,
          desde: FECHA.toISOString().slice(0, 10),
          hasta: FECHA.toISOString().slice(0, 10),
          motivo: 'Reparación',
        },
        usoSemana: 0,
      }),
    );
    expect(de(11)).toEqual(
      expect.objectContaining({ enTaller: false, taller: null, usoSemana: 2 }),
    );
    expect(de(12)).toEqual(
      expect.objectContaining({ usoSemana: 1, garaje: 'Garaje Matriz' }),
    );
  });
});

describe('JornadaDafService · emitir hojas de ruta', () => {
  const asignados = [
    tramo(1, { conductorId: 1, vehiculoId: 11 }),
    tramo(2, { conductorId: 2, vehiculoId: 12 }),
  ];

  it('sin conductor, emite todas las que tienen tramos, con su huella y auditoría', async () => {
    const { servicio, registrarEmision, registrar } = armar(
      dia({ tramosHoy: asignados }),
    );

    const r = await servicio.emitirHojas(FECHA, undefined, AUTOR);

    expect(r.emitidas).toBe(2);
    expect(registrarEmision).toHaveBeenCalledWith(
      FECHA,
      1,
      huellaDeTramos([asignados[0]]),
      7,
      expect.anything(),
    );
    expect(registrar).toHaveBeenCalledTimes(2);
  });

  it('con conductor, solo la suya', async () => {
    const { servicio, registrarEmision } = armar(dia({ tramosHoy: asignados }));

    const r = await servicio.emitirHojas(FECHA, 2, AUTOR);

    expect(r.hojas).toEqual([
      expect.objectContaining({ conductorId: 2, estado: 'EMITIDA' }),
    ]);
    expect(registrarEmision).toHaveBeenCalledTimes(1);
  });

  it('un conductor sin tramos no tiene hoja que emitir', async () => {
    const { servicio } = armar(dia({ tramosHoy: asignados }));

    const error = await capturar(servicio.emitirHojas(FECHA, 5, AUTOR));

    expect(error).toBeInstanceOf(ValidacionError);
  });
});

/**
 * Horas libres (2026-10-14). La resta de intervalos la prueba `huecos-libres.spec.ts`; aquí, que el
 * servicio arme bien la ventana de cada uno y respete los filtros.
 */
describe('JornadaDafService · horas libres', () => {
  const conHuecos = (cambios: Partial<DatosDelDia> = {}) =>
    dia({
      parametros: {
        inicioJornada: INICIO,
        huecoMinimoMin: 60,
        toleranciaFinConductorMin: 30,
        ventanasTurno: {
          DIA: franjaDe('06:00', '18:00', INICIO),
          NOCHE: franjaDe('18:00', '07:00', INICIO),
          ECU_NOCHE: franjaDe('20:00', '04:00', INICIO),
        },
      },
      asignacion: {
        maxJornadaHoras: 14,
        traslado: { mismaZona: 15, mismoSector: 30, otroSector: 60 },
        tablaTraslados: new Map(),
      },
      amaneceEn: new Map(),
      ...cambios,
    } as unknown as Partial<DatosDelDia>);

  it('el conductor de un «dejar y retirar» tiene libre el intervalo medio', async () => {
    const { servicio } = armar(
      conHuecos({
        tramosHoy: [
          tramo(1, { horaInicio: '08:00', horaFin: '08:30', conductorId: 1 }),
          tramo(2, { horaInicio: '15:30', horaFin: '16:00', conductorId: 1 }),
        ],
      }),
    );

    const r = await servicio.huecosDelDia(FECHA, { conductorId: 1 });

    expect(r.conductores).toHaveLength(1);
    expect(r.vehiculos).toHaveLength(0);
    const medio = r.conductores[0].huecos.find((h) => h.horaInicio === '08:30');
    expect(medio).toMatchObject({
      horaFin: '15:30',
      brutoMin: 420,
      horasExtra: false,
    });
  });

  it('sin filtros devuelve todos los conductores y vehículos; el vehículo en taller no tiene huecos', async () => {
    const { servicio } = armar(conHuecos());

    const r = await servicio.huecosDelDia(FECHA, {});

    expect(r.conductores.map((c) => c.conductorId)).toEqual([1, 2]);
    expect(r.vehiculos.find((v) => v.vehiculoId === 13)).toMatchObject({
      enTaller: true,
      huecos: [],
    });
    expect(
      r.vehiculos.find((v) => v.vehiculoId === 11)?.huecos.length,
    ).toBeGreaterThan(0);
  });

  it('un conductor de LIBRE sin activar no tiene ventana ni huecos', async () => {
    const { servicio } = armar(
      conHuecos({ turnos: new Map([[1, TurnoConductor.LIBRE]]) }),
    );

    const r = await servicio.huecosDelConductor(FECHA, 1);

    expect(r.ventana).toBeNull();
    expect(r.huecos).toEqual([]);
  });

  it('con zonal de destino, cada hueco trae el aprovechable', async () => {
    const { servicio } = armar(conHuecos());

    const r = await servicio.huecosDelDia(FECHA, {
      conductorId: 1,
      zonalId: CALDERON.id,
    });

    expect(r.zonalDestino).toMatchObject({ id: CALDERON.id });
    expect(r.conductores[0].huecos[0].aprovechableMin).not.toBeNull();
  });

  it('un conductor, vehículo o zonal que no existe es 404', async () => {
    const { servicio } = armar(conHuecos());

    await expect(
      servicio.huecosDelDia(FECHA, { conductorId: 99 }),
    ).rejects.toBeInstanceOf(RecursoNoEncontradoError);
    await expect(
      servicio.huecosDelDia(FECHA, { vehiculoId: 99 }),
    ).rejects.toBeInstanceOf(RecursoNoEncontradoError);
    await expect(
      servicio.huecosDelDia(FECHA, { zonalId: 99 }),
    ).rejects.toBeInstanceOf(RecursoNoEncontradoError);
  });
});
