/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Cuadro diario
 * Archivo: cuadro-diario.service.spec.ts
 * Responsabilidad: Verificar la apertura, el avance por ventanas, el cierre y la reapertura.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-08-06
 */

import {
  AccionAuditoria,
  EstadoCuadro,
  RolDepartamental,
  type CuadroDiario,
} from '@prisma/client';

import type { AuditoriaService } from '../../../common/auditoria/auditoria.service';
import { CODIGOS_ERROR } from '../../../common/errors/codigos-error';
import {
  JornadaCerradaError,
  RecursoNoEncontradoError,
  ReglaNegocioError,
  ValidacionError,
} from '../../../common/errors/errores-dominio';
import type { LoggerService } from '../../../common/logger/logger.service';
import type { VentanaJornadaService } from '../../../common/auth/application/ventana-jornada.service';
import type { HistorialJornadaService } from '../../talento-operativo/application/historial-jornada.service';
import type {
  CuadroDiarioRepository,
  OperativoSinAporte,
  OperativoSinTransporte,
} from '../infrastructure/cuadro-diario.repository';
import type { AprobacionJornadaService } from '../../aprobacion/application/aprobacion-jornada.service';
import { CuadroDiarioService } from './cuadro-diario.service';

const CLIENTE = { marca: 'transaccion' };
const dia = (texto: string): Date => new Date(`${texto}T00:00:00.000Z`);
const MIERCOLES = dia('2026-08-05');

const cuadro = (parcial: Partial<CuadroDiario> = {}): CuadroDiario =>
  ({
    id: 1,
    fecha: MIERCOLES,
    ordenTrabajo: 'OT-PRUEBA-001',
    nroSemana: 32,
    anioSemana: 2026,
    estado: EstadoCuadro.BORRADOR,
    cerradoPor: null,
    cerradoEn: null,
    reaperturas: 0,
    creadoEn: new Date(),
    ...parcial,
  }) as CuadroDiario;

const armar = (
  opciones: {
    existente?: CuadroDiario | null;
    departamentalAbierta?: boolean;
    ventanasActivas?: boolean;
    pendientes?: OperativoSinTransporte[];
    /** Patrullas compartidas sin el aporte del departamento que lo pone. */
    sinAporte?: OperativoSinAporte[];
    /** Operativos que piden vehículo a la DAF sin conductor y placa (flujo secuencial). */
    sinTransporte?: OperativoSinTransporte[];
    /** El registro de esa jornada ya cerró para quien escribe (RN-56 por jornada). */
    jornadaCerrada?: { fecha: string; mensaje: string } | null;
    /** El Aprobador devolvió la jornada de ese departamento. */
    jornadaDevuelta?: boolean;
  } = {},
) => {
  const {
    existente = null,
    departamentalAbierta = false,
    ventanasActivas = true,
    pendientes = [],
    sinAporte = [],
    sinTransporte = [],
    jornadaCerrada = null,
    jornadaDevuelta = false,
  } = opciones;

  let guardado = existente;

  const crear = jest.fn().mockImplementation((datos: Partial<CuadroDiario>) => {
    guardado = cuadro(datos);
    return Promise.resolve(guardado);
  });

  const actualizarEstado = jest
    .fn()
    .mockImplementation((_fecha: Date, datos: Partial<CuadroDiario>) => {
      guardado = { ...(guardado as CuadroDiario), ...datos };
      return Promise.resolve(guardado);
    });

  const registrar = jest.fn().mockResolvedValue(undefined);
  const consolidarJornada = jest.fn().mockResolvedValue({ personas: 0 });
  const descartarJornada = jest.fn().mockResolvedValue(0);
  const log = jest.fn();
  const warn = jest.fn();
  // La aprobación de la jornada (2026-11-12): sin bloqueo ni departamentos pendientes, salvo
  // en las pruebas que lo piden.
  const exigirEditable = jest.fn().mockResolvedValue(undefined);
  const pendientesDeCierre = jest.fn().mockResolvedValue([]);
  // La firma del cuadro (2026-11-14).
  const anularFirmas = jest.fn().mockResolvedValue(0);
  const crearFirma = jest.fn().mockResolvedValue({ id: 1 });

  const estadoDeJornada = jest.fn().mockImplementation(() =>
    Promise.resolve({
      abierta: departamentalAbierta,
      cierre: ventanasActivas ? new Date('2026-08-06T20:00:00Z') : null,
    }),
  );
  const cerradaParaLaPeticion = jest.fn().mockResolvedValue(jornadaCerrada);
  const estaDevuelta = jest.fn().mockResolvedValue(jornadaDevuelta);

  const servicio = new CuadroDiarioService(
    {
      buscarPorFecha: jest
        .fn()
        .mockImplementation(() => Promise.resolve(guardado)),
      crear,
      actualizarEstado,
      operativosConCondicionantePendiente: jest
        .fn()
        .mockResolvedValue(pendientes),
      operativosSinAporteCompartido: jest.fn().mockResolvedValue(sinAporte),
      operativosConTransportePendiente: jest
        .fn()
        .mockResolvedValue(sinTransporte),
      contarOperativos: jest.fn().mockResolvedValue(3),
      anularFirmas,
      crearFirma,
      firmaVigente: jest.fn().mockResolvedValue(null),
      ejecutarEnTransaccion: jest
        .fn()
        .mockImplementation((operacion: (c: unknown) => Promise<unknown>) =>
          operacion(CLIENTE),
        ),
    } as unknown as CuadroDiarioRepository,
    {
      consolidarJornada,
      descartarJornada,
    } as unknown as HistorialJornadaService,
    { registrar } as unknown as AuditoriaService,
    { log, warn } as unknown as LoggerService,
    {
      exigirEditable,
      pendientesDeCierre,
      estaDevuelta,
    } as unknown as AprobacionJornadaService,
    {
      // RN-56 por jornada (2026-12-01): la departamental es el registro de ESA fecha.
      estado: estadoDeJornada,
      cerradaParaLaPeticion,
      error: (estado: { mensaje: string }) =>
        new JornadaCerradaError(estado.mensaje),
    } as unknown as VentanaJornadaService,
  );

  return {
    servicio,
    crear,
    actualizarEstado,
    registrar,
    consolidarJornada,
    descartarJornada,
    exigirEditable,
    pendientesDeCierre,
    cerradaParaLaPeticion,
    estadoDeJornada,
    anularFirmas,
    crearFirma,
  };
};

describe('CuadroDiarioService · apertura', () => {
  it('abre la jornada con su semana ISO derivada', async () => {
    const { servicio, crear } = armar();

    await servicio.abrir(MIERCOLES, 6);

    expect(crear).toHaveBeenCalledWith(
      {
        fecha: MIERCOLES,
        ordenTrabajo: 'AMC-2026-08-05',
        nroSemana: 32,
        anioSemana: 2026,
      },
      CLIENTE,
    );
  });

  it('caso 1 del plan · dos cuadros para la misma fecha se rechazan', async () => {
    const { servicio, crear } = armar({ existente: cuadro() });

    const fallo: unknown = await servicio
      .abrir(MIERCOLES, 6)
      .catch((error: unknown) => error);

    expect(fallo).toBeInstanceOf(ValidacionError);
    expect((fallo as ValidacionError).message).toContain('OT-PRUEBA-001');
    expect(crear).not.toHaveBeenCalled();
  });

  /**
   * PV-28, resuelto el 2026-08-07. Antes llegaba como dato de entrada; ahora lo compone
   * el sistema y **quien abre la jornada no puede equivocarse al escribirlo**.
   */
  it('la orden de trabajo se genera con el formato AMC-AAAA-MM-DD', async () => {
    const { servicio, crear } = armar();

    await servicio.abrir(dia('2026-12-31'), 6);

    expect(crear).toHaveBeenCalledWith(
      expect.objectContaining({ ordenTrabajo: 'AMC-2026-12-31' }),
      CLIENTE,
    );
  });

  it('se lee en UTC: no imprime el día anterior', async () => {
    // `cuad_fecha` es una fecha de calendario. Leerla con los captadores locales daría
    // el día anterior en Quito, que está en UTC−5, y el código encabeza la matriz que
    // firma la Dirección.
    const { servicio, crear } = armar();

    await servicio.abrir(dia('2026-01-01'), 6);

    expect(crear).toHaveBeenCalledWith(
      expect.objectContaining({ ordenTrabajo: 'AMC-2026-01-01' }),
      CLIENTE,
    );
  });

  it('audita la apertura dentro de la transacción', async () => {
    const { servicio, registrar } = armar();

    await servicio.abrir(MIERCOLES, 6);

    expect(registrar).toHaveBeenCalledWith(
      expect.objectContaining({
        entidad: 't_cuadro_diario',
        accion: AccionAuditoria.CREAR,
        usuario: 6,
      }),
      CLIENTE,
    );
  });
});

/**
 * REGLA DEL 2026-08-11 · LA JORNADA SE ABRE SOLA AL REGISTRAR EL PRIMER OPERATIVO.
 *
 * Las fechas de estas pruebas son deliberadamente lejanas y no `MIERCOLES`: la regla
 * compara contra el día de HOY, así que una fecha cercana convertiría el resultado en
 * algo que depende de cuándo se ejecute la suite.
 */
describe('CuadroDiarioService · apertura automática al registrar', () => {
  const FUTURO = dia('2099-12-31');
  const PASADO = dia('2020-01-01');

  it('abre la jornada cuando todavía no existe', async () => {
    const { servicio, crear, registrar } = armar();

    const jornada = await servicio.asegurarParaRegistro(FUTURO, 3);

    expect(jornada.ordenTrabajo).toBe('AMC-2099-12-31');
    expect(crear).toHaveBeenCalledTimes(1);
    // Queda como autor quien registró, no el administrador: es lo único que permite
    // saber después quién abrió la jornada.
    expect(registrar).toHaveBeenCalledWith(
      expect.objectContaining({
        entidad: 't_cuadro_diario',
        accion: AccionAuditoria.CREAR,
        usuario: 3,
      }),
      CLIENTE,
    );
  });

  it('devuelve la existente sin volver a abrirla', async () => {
    const { servicio, crear } = armar({ existente: cuadro() });

    const jornada = await servicio.asegurarParaRegistro(MIERCOLES, 3);

    expect(jornada.ordenTrabajo).toBe('OT-PRUEBA-001');
    expect(crear).not.toHaveBeenCalled();
  });

  it('una jornada cerrada sigue rechazando la escritura', async () => {
    // La apertura automática no debilita RN-58: solo cubre el caso de que no exista.
    const { servicio, crear } = armar({
      existente: cuadro({ estado: EstadoCuadro.CERRADO }),
    });

    await expect(
      servicio.asegurarParaRegistro(MIERCOLES, 3),
    ).rejects.toBeInstanceOf(ReglaNegocioError);
    expect(crear).not.toHaveBeenCalled();
  });

  it('no abre una jornada del pasado', async () => {
    const { servicio, crear } = armar();

    await expect(
      servicio.asegurarParaRegistro(PASADO, 3),
    ).rejects.toBeInstanceOf(ValidacionError);
    expect(crear).not.toHaveBeenCalled();
  });

  it('el mensaje del pasado nombra el día, para que se vea el error de fecha', async () => {
    const { servicio } = armar();

    const fallo = await servicio
      .asegurarParaRegistro(PASADO, 3)
      .catch((error: unknown) => error);

    expect((fallo as ValidacionError).message).toContain('2020-01-01');
  });
});

describe('CuadroDiarioService · el estado sigue a las ventanas', () => {
  it('con la ventana departamental abierta se queda en borrador', async () => {
    const { servicio, actualizarEstado } = armar({
      existente: cuadro(),
      departamentalAbierta: true,
    });

    const resultado = await servicio.sincronizarConVentanas(MIERCOLES);

    expect(resultado.estado).toBe(EstadoCuadro.BORRADOR);
    expect(actualizarEstado).not.toHaveBeenCalled();
  });

  it('cerrada la departamental pasa a EN_TRANSPORTE y ahí se queda: la hora de la DAF ya no lo aprueba (D4)', async () => {
    const { servicio, actualizarEstado } = armar({ existente: cuadro() });

    const resultado = await servicio.sincronizarConVentanas(MIERCOLES);

    expect(resultado.estado).toBe(EstadoCuadro.EN_TRANSPORTE);
    expect(actualizarEstado).toHaveBeenCalledTimes(1);
  });

  it('D6 · un cuadro listo para aprobar con transporte pendiente vuelve a EN_TRANSPORTE, con su traza', async () => {
    const { servicio, registrar } = armar({
      existente: cuadro({ estado: EstadoCuadro.APROBADO }),
      sinTransporte: [{ identificador: 'OCPMO-001' } as OperativoSinTransporte],
    });

    const resultado = await servicio.sincronizarConVentanas(MIERCOLES);

    expect(resultado.estado).toBe(EstadoCuadro.EN_TRANSPORTE);
    expect(registrar).toHaveBeenCalledWith(
      expect.objectContaining({
        cambios: [
          {
            campo: 'cuad_estado',
            valorAnterior: EstadoCuadro.APROBADO,
            valorNuevo: EstadoCuadro.EN_TRANSPORTE,
          },
        ],
      }),
      CLIENTE,
    );
  });

  it('una ventana DESACTIVADA no retiene el cuadro, aunque deje escribir', async () => {
    // M-08: la ventana desactivada significa «sin restricción horaria», y su evaluador
    // devuelve que se puede escribir siempre. Si eso retuviera la jornada, desactivar
    // el registro de un departamento dejaría el cuadro atrapado en borrador y la DAF no
    // podría finalizar ni la Dirección cerrar.
    const { servicio } = armar({
      existente: cuadro(),
      departamentalAbierta: true,
      ventanasActivas: false,
    });

    const resultado = await servicio.sincronizarConVentanas(MIERCOLES);

    expect(resultado.estado).toBe(EstadoCuadro.EN_TRANSPORTE);
  });

  it('nunca retrocede: un cuadro aprobado no vuelve a borrador', async () => {
    const { servicio, actualizarEstado } = armar({
      existente: cuadro({ estado: EstadoCuadro.APROBADO }),
      departamentalAbierta: true,
    });

    const resultado = await servicio.sincronizarConVentanas(MIERCOLES);

    expect(resultado.estado).toBe(EstadoCuadro.APROBADO);
    expect(actualizarEstado).not.toHaveBeenCalled();
  });

  it('un cuadro cerrado no se toca', async () => {
    const { servicio, actualizarEstado } = armar({
      existente: cuadro({ estado: EstadoCuadro.CERRADO }),
    });

    const resultado = await servicio.sincronizarConVentanas(MIERCOLES);

    expect(resultado.estado).toBe(EstadoCuadro.CERRADO);
    expect(actualizarEstado).not.toHaveBeenCalled();
  });

  it('la sincronización nunca cierra por su cuenta', async () => {
    const { servicio } = armar({
      existente: cuadro({ estado: EstadoCuadro.APROBADO }),
    });

    const resultado = await servicio.sincronizarConVentanas(MIERCOLES);

    expect(resultado.estado).toBe(EstadoCuadro.APROBADO);
  });

  it('caso 4 del plan · avanzar salteándose un estado se rechaza', async () => {
    const { servicio } = armar({ existente: cuadro() });

    await expect(
      servicio.avanzar(MIERCOLES, EstadoCuadro.CERRADO),
    ).rejects.toBeInstanceOf(ReglaNegocioError);
  });
});

describe('CuadroDiarioService · cierre', () => {
  it('caso 7 del plan · el cierre consolida el historial DESPUÉS de confirmar', async () => {
    const { servicio, registrar, consolidarJornada } = armar({
      existente: cuadro({ estado: EstadoCuadro.APROBADO }),
    });

    const cerrado = await servicio.cerrar(MIERCOLES, 5);

    expect(cerrado.estado).toBe(EstadoCuadro.CERRADO);
    expect(cerrado.cerradoPor).toBe(5);
    expect(registrar).toHaveBeenCalledWith(
      expect.objectContaining({ accion: AccionAuditoria.CERRAR }),
      CLIENTE,
    );
    expect(consolidarJornada).toHaveBeenCalledWith(MIERCOLES);
  });

  it('caso 6 del plan · no cierra si queda un nocturno sin conductor', async () => {
    const { servicio, consolidarJornada } = armar({
      existente: cuadro({ estado: EstadoCuadro.APROBADO }),
      pendientes: [
        { identificador: 'ICNECU-001', horaInicio: '20:00', horaFin: '02:00' },
      ],
    });

    const fallo: unknown = await servicio
      .cerrar(MIERCOLES, 5)
      .catch((error: unknown) => error);

    expect(fallo).toBeInstanceOf(ReglaNegocioError);
    expect((fallo as ReglaNegocioError).message).toContain('ICNECU-001');
    expect((fallo as ReglaNegocioError).message).toContain('sin conductor');
    expect(consolidarJornada).not.toHaveBeenCalled();
  });

  it('flujo secuencial · no se firma mientras la DAF no cargue conductor y vehículo (409)', async () => {
    const { servicio, consolidarJornada } = armar({
      existente: cuadro({ estado: EstadoCuadro.APROBADO }),
      sinTransporte: [
        { identificador: 'OCPMO-001', horaInicio: '08:00', horaFin: '16:00' },
        { identificador: 'OCL-001', horaInicio: '09:00', horaFin: '13:00' },
      ],
    });

    const fallo: unknown = await servicio
      .prepararCierre(MIERCOLES)
      .catch((error: unknown) => error);

    expect(fallo).toBeInstanceOf(ReglaNegocioError);
    expect((fallo as ReglaNegocioError).code).toBe(
      CODIGOS_ERROR.TRANSPORTE_PENDIENTE,
    );
    expect((fallo as ReglaNegocioError).message).toContain(
      '2 operativos siguen sin conductor o vehículo de la DAF (OCPMO-001, OCL-001)',
    );
    expect((fallo as ReglaNegocioError).details).toEqual({
      operativos: ['OCPMO-001', 'OCL-001'],
    });
    expect(consolidarJornada).not.toHaveBeenCalled();
  });

  it('flujo secuencial · con el transporte completo, el cierre sigue', async () => {
    const { servicio } = armar({
      existente: cuadro({ estado: EstadoCuadro.APROBADO }),
    });

    await expect(servicio.prepararCierre(MIERCOLES)).resolves.toMatchObject({
      pendientes: [],
    });
  });

  /**
   * ═══════════════════════════════════════════════════════════════════════════════
   * EL MÍNIMO DEL CUPO COMPARTIDO · decidido por el negocio el 2026-08-25.
   *
   * En la patrulla ECU el DMIT aporta **de una a dos** personas. El máximo lo aplica
   * `composicion-personal.ts` al asignar; el mínimo se exige aquí, al cerrar, porque
   * aplicarlo al asignar rechazaría siempre a la primera persona (PV-29).
   *
   * ES UNA PUERTA QUE SE CIERRA, no un aviso: se prueba que **impide cerrar** y que no
   * consolida la jornada. Si un día alguien la degradara a advertencia, esta prueba cae.
   * ═══════════════════════════════════════════════════════════════════════════════
   */
  it('no cierra si una patrulla compartida se quedó sin el aporte del otro departamento', async () => {
    const { servicio, consolidarJornada } = armar({
      existente: cuadro({ estado: EstadoCuadro.APROBADO }),
      sinAporte: [
        {
          identificador: 'ICECU-001',
          formularioNombre: 'PATRULLA ECU DIURNA',
          rolCompartido: RolDepartamental.DMIT_INSTRUCTOR,
        },
      ],
    });

    const fallo: unknown = await servicio
      .cerrar(MIERCOLES, 5)
      .catch((error: unknown) => error);

    expect(fallo).toBeInstanceOf(ReglaNegocioError);
    expect((fallo as ReglaNegocioError).message).toContain('ICECU-001');
    expect((fallo as ReglaNegocioError).message).toContain(
      'PATRULLA ECU DIURNA',
    );
    expect(consolidarJornada).not.toHaveBeenCalled();
  });

  /**
   * EL MENSAJE DICE A QUIÉN LLAMAR, y por eso lleva el departamento.
   *
   * La Dirección no puede resolver esto por su cuenta: quien tiene que asignar es el
   * departamento que aporta. Un «falta personal» a secas la dejaría mirando el cuadro
   * sin saber a qué extensión marcar.
   */
  it('el aviso nombra al departamento que tiene que poner la persona', async () => {
    const { servicio } = armar({
      existente: cuadro({ estado: EstadoCuadro.APROBADO }),
      sinAporte: [
        {
          identificador: 'ICECU-001',
          formularioNombre: 'PATRULLA ECU DIURNA',
          rolCompartido: RolDepartamental.DMIT_INSTRUCTOR,
        },
      ],
    });

    const fallo: unknown = await servicio
      .cerrar(MIERCOLES, 5)
      .catch((error: unknown) => error);

    expect((fallo as ReglaNegocioError).message).toContain('DMIT_INSTRUCTOR');
    expect((fallo as ReglaNegocioError).code).toBe(
      CODIGOS_ERROR.APORTE_COMPARTIDO_PENDIENTE,
    );
  });

  /**
   * Los siete formularios sin rol compartido no entran en la consulta, así que un cuadro
   * corriente cierra igual que antes del cambio. Es la prueba de que esto no le añade
   * una condición a quien no la pidió.
   */
  it('un cuadro sin formularios compartidos cierra igual que antes', async () => {
    const { servicio, consolidarJornada } = armar({
      existente: cuadro({ estado: EstadoCuadro.APROBADO }),
      sinAporte: [],
    });

    const cerrado = await servicio.cerrar(MIERCOLES, 5);

    expect(cerrado.estado).toBe(EstadoCuadro.CERRADO);
    expect(consolidarJornada).toHaveBeenCalled();
  });

  it('el mensaje enumera todos los operativos que faltan', async () => {
    const { servicio } = armar({
      existente: cuadro({ estado: EstadoCuadro.APROBADO }),
      pendientes: [
        { identificador: 'ICNECU-001', horaInicio: '20:00', horaFin: '02:00' },
        { identificador: 'ICNECU-002', horaInicio: '21:00', horaFin: '03:00' },
      ],
    });

    const fallo: unknown = await servicio
      .cerrar(MIERCOLES, 5)
      .catch((error: unknown) => error);

    const mensaje = (fallo as ReglaNegocioError).message;
    expect(mensaje).toContain('2 operativos');
    expect(mensaje).toContain('ICNECU-001');
    expect(mensaje).toContain('ICNECU-002');
  });

  it('no cierra mientras la ventana departamental siga abierta', async () => {
    const { servicio } = armar({
      existente: cuadro(),
      departamentalAbierta: true,
    });

    const fallo: unknown = await servicio
      .cerrar(MIERCOLES, 5)
      .catch((error: unknown) => error);

    expect(fallo).toBeInstanceOf(ReglaNegocioError);
    expect((fallo as ReglaNegocioError).message).toContain(
      'carga departamental',
    );
  });

  it('no cierra dos veces', async () => {
    const { servicio } = armar({
      existente: cuadro({ estado: EstadoCuadro.CERRADO }),
    });

    await expect(servicio.cerrar(MIERCOLES, 5)).rejects.toBeInstanceOf(
      ReglaNegocioError,
    );
  });

  it('una fecha sin cuadro produce 404', async () => {
    const { servicio } = armar();

    await expect(servicio.cerrar(MIERCOLES, 5)).rejects.toBeInstanceOf(
      RecursoNoEncontradoError,
    );
  });
});

describe('CuadroDiarioService · reapertura', () => {
  it('reabrir anula la firma vigente en la misma transacción y lo deja en la auditoría (2026-11-14)', async () => {
    const { servicio, anularFirmas, registrar } = armar({
      existente: cuadro({
        estado: EstadoCuadro.CERRADO,
        cerradoPor: 5,
        cerradoEn: new Date(),
        reaperturas: 0,
      }),
    });
    anularFirmas.mockResolvedValue(1);

    await servicio.reabrir(MIERCOLES, 5);

    expect(anularFirmas).toHaveBeenCalledWith(expect.any(Number), 5, CLIENTE);
    expect(registrar).toHaveBeenCalledWith(
      expect.objectContaining({
        cambios: expect.arrayContaining([
          { campo: 'firma', valorNuevo: 'anulada al reabrir' },
        ]) as unknown,
      }),
      CLIENTE,
    );
  });

  it('caso 9 del plan · vuelve a APROBADO y sube el contador', async () => {
    const { servicio, registrar } = armar({
      existente: cuadro({
        estado: EstadoCuadro.CERRADO,
        cerradoPor: 5,
        cerradoEn: new Date(),
        reaperturas: 0,
      }),
    });

    const reabierto = await servicio.reabrir(MIERCOLES, 5);

    expect(reabierto.estado).toBe(EstadoCuadro.APROBADO);
    expect(reabierto.reaperturas).toBe(1);
    expect(reabierto.cerradoPor).toBeNull();
    expect(reabierto.cerradoEn).toBeNull();
    expect(registrar).toHaveBeenCalledWith(
      expect.objectContaining({ accion: AccionAuditoria.REABRIR }),
      CLIENTE,
    );
  });

  it('2026-10-30 · reabrir borra el historial del día en la MISMA transacción; se rehace al volver a cerrar', async () => {
    const { servicio, descartarJornada, consolidarJornada } = armar({
      existente: cuadro({
        estado: EstadoCuadro.CERRADO,
        cerradoPor: 5,
        cerradoEn: new Date(),
        reaperturas: 0,
      }),
    });

    await servicio.reabrir(MIERCOLES, 5);

    // Con el cliente de la transacción: si la reapertura falla, el historial no se pierde.
    expect(descartarJornada).toHaveBeenCalledWith(MIERCOLES, CLIENTE);
    expect(consolidarJornada).not.toHaveBeenCalled();
  });

  it('no se reabre lo que no está cerrado', async () => {
    const { servicio } = armar({
      existente: cuadro({ estado: EstadoCuadro.APROBADO }),
    });

    await expect(servicio.reabrir(MIERCOLES, 5)).rejects.toBeInstanceOf(
      ReglaNegocioError,
    );
  });
});

describe('CuadroDiarioService · puedeEscribir (RN-58)', () => {
  it('caso 5 del plan · un cuadro cerrado no admite escritura', async () => {
    const { servicio } = armar({
      existente: cuadro({ estado: EstadoCuadro.CERRADO }),
    });

    expect(await servicio.puedeEscribir(MIERCOLES)).toBe(false);

    const fallo: unknown = await servicio
      .exigirEscritura(MIERCOLES)
      .catch((error: unknown) => error);

    expect((fallo as ReglaNegocioError).code).toBe('CUADRO_CERRADO');
  });

  it('los tres estados anteriores sí admiten escritura', async () => {
    for (const estado of [
      EstadoCuadro.BORRADOR,
      EstadoCuadro.EN_TRANSPORTE,
      EstadoCuadro.APROBADO,
    ]) {
      const { servicio } = armar({ existente: cuadro({ estado }) });
      expect(await servicio.puedeEscribir(MIERCOLES)).toBe(true);
    }
  });

  it('una jornada que nadie abrió NO admite escritura', async () => {
    const { servicio } = armar();
    expect(await servicio.puedeEscribir(MIERCOLES)).toBe(false);
  });
});

/*
  APROBACIÓN DE LA JORNADA (2026-11-12). Cerrar con departamentos sin aprobar exige un motivo
  que queda en la auditoría; y cada escritura pregunta si la jornada admite cambios.
*/
describe('CuadroDiarioService · aprobación de la jornada', () => {
  const PENDIENTE = {
    departamento: RolDepartamental.DMIP_OPERATIVOS,
    departamentoNombre: 'DMIP · Unidad de Operativos',
    estado: 'EN_REVISION',
    aprobadoPor: null,
    aprobadoEn: null,
    texto: 'En revisión',
  };

  it('con departamentos pendientes y sin motivo, no cierra y dice cuáles (409)', async () => {
    const { servicio, pendientesDeCierre, consolidarJornada } = armar({
      existente: cuadro({ estado: EstadoCuadro.APROBADO }),
    });
    pendientesDeCierre.mockResolvedValue([PENDIENTE]);

    const fallo: unknown = await servicio
      .cerrar(MIERCOLES, 5)
      .catch((error: unknown) => error);

    expect(fallo).toBeInstanceOf(ReglaNegocioError);
    expect((fallo as ReglaNegocioError).code).toBe('CIERRE_CON_PENDIENTES');
    expect((fallo as ReglaNegocioError).details).toEqual({
      pendientes: [
        {
          departamento: 'DMIP_OPERATIVOS',
          nombre: 'DMIP · Unidad de Operativos',
          estado: 'En revisión',
        },
      ],
    });
    expect(consolidarJornada).not.toHaveBeenCalled();
  });

  it('aun con motivo, no cierra: todo departamento con operativos debe estar aprobado (2026-11-17)', async () => {
    const { servicio, pendientesDeCierre, consolidarJornada } = armar({
      existente: cuadro({ estado: EstadoCuadro.APROBADO }),
    });
    pendientesDeCierre.mockResolvedValue([PENDIENTE]);

    const fallo: unknown = await servicio
      .cerrar(MIERCOLES, 5, '  La Unidad no respondió a tiempo  ')
      .catch((error: unknown) => error);

    expect((fallo as ReglaNegocioError).code).toBe('CIERRE_CON_PENDIENTES');
    expect((fallo as ReglaNegocioError).message).toBe(
      'No se puede aprobar y firmar el cuadro: un departamento con operativos no está aprobado (DMIP · Unidad de Operativos: En revisión).',
    );
    expect(consolidarJornada).not.toHaveBeenCalled();
  });

  it('cada escritura pregunta si la jornada admite cambios; el adicional, no', async () => {
    const { servicio, exigirEditable } = armar({ existente: cuadro() });

    await servicio.exigirEscritura(MIERCOLES);
    expect(exigirEditable).toHaveBeenCalledTimes(1);

    await servicio.exigirEscritura(MIERCOLES, { adicional: true });
    expect(exigirEditable).toHaveBeenCalledTimes(1);
  });

  it('si la aprobación bloquea, la escritura no pasa', async () => {
    const { servicio, exigirEditable } = armar({ existente: cuadro() });
    exigirEditable.mockRejectedValue(
      new ReglaNegocioError(
        'JORNADA_EN_APROBACION' as never,
        'En revisión: use «Retirar envío» para editar.',
      ),
    );

    await expect(servicio.exigirEscritura(MIERCOLES)).rejects.toThrow(
      'En revisión: use «Retirar envío» para editar.',
    );
  });
});

/*
  RN-56 POR JORNADA (2026-12-01). El registro de la fecha D cierra el día D − 1 a la hora del
  departamento: lo comprueba este servicio en cada escritura y al abrir la jornada, y responde 409.
  La regla y sus horas se prueban en `ventana-jornada.spec.ts`; aquí, dónde se aplica.
*/
describe('CuadroDiarioService · cierre del registro por jornada', () => {
  const CERRADA = {
    fecha: '2026-08-05',
    mensaje: 'La jornada del 5 de agosto cerró el 4 de agosto a la 1:46 PM.',
  };

  it('con la jornada cerrada, la escritura sobre su cuadro responde 409 con el mensaje', async () => {
    const { servicio, exigirEditable } = armar({
      existente: cuadro(),
      jornadaCerrada: CERRADA,
    });

    const fallo: unknown = await servicio
      .exigirEscritura(MIERCOLES)
      .catch((error: unknown) => error);

    expect(fallo).toBeInstanceOf(JornadaCerradaError);
    expect((fallo as JornadaCerradaError).statusCode).toBe(409);
    expect((fallo as JornadaCerradaError).message).toBe(CERRADA.mensaje);
    expect(exigirEditable).not.toHaveBeenCalled();
  });

  it('con la jornada cerrada no la abre al registrar el primer operativo', async () => {
    const { servicio, crear } = armar({ jornadaCerrada: CERRADA });

    await expect(
      servicio.asegurarParaRegistro(MIERCOLES, 5),
    ).rejects.toBeInstanceOf(JornadaCerradaError);
    expect(crear).not.toHaveBeenCalled();
  });

  it('pregunta por la fecha del cuadro que se escribe, no por la de hoy', async () => {
    const { servicio, cerradaParaLaPeticion } = armar({ existente: cuadro() });

    await servicio.exigirEscritura(MIERCOLES);

    expect(cerradaParaLaPeticion).toHaveBeenCalledWith('2026-08-05');
  });

  it('la jornada DEVUELTA por el Aprobador se corrige aunque haya cerrado', async () => {
    const { servicio, exigirEditable } = armar({
      existente: cuadro(),
      jornadaCerrada: CERRADA,
      jornadaDevuelta: true,
    });

    await expect(servicio.exigirEscritura(MIERCOLES)).resolves.toBeDefined();
    expect(exigirEditable).toHaveBeenCalledTimes(1);
  });

  it('el adicional queda fuera del cierre (regla 9)', async () => {
    const { servicio, cerradaParaLaPeticion } = armar({
      existente: cuadro(),
      jornadaCerrada: CERRADA,
    });

    await expect(
      servicio.exigirEscritura(MIERCOLES, { adicional: true }),
    ).resolves.toBeDefined();
    expect(cerradaParaLaPeticion).not.toHaveBeenCalled();
  });

  it('el estado del cuadro sigue al registro de SU fecha', async () => {
    const { servicio, estadoDeJornada } = armar({
      existente: cuadro(),
      departamentalAbierta: true,
    });

    const resultado = await servicio.sincronizarConVentanas(MIERCOLES);

    expect(resultado.estado).toBe(EstadoCuadro.BORRADOR);
    expect(estadoDeJornada).toHaveBeenCalledWith(
      RolDepartamental.DMIP_OPERATIVOS,
      '2026-08-05',
      expect.any(Date),
    );
  });
});

describe('CuadroDiarioService · «Finalizar transporte» (flujo secuencial, D4)', () => {
  it('con todo cargado, el cuadro pasa a «Listo para aprobar» con su traza', async () => {
    const { servicio, registrar } = armar({
      existente: cuadro({ estado: EstadoCuadro.EN_TRANSPORTE }),
    });

    const resultado = await servicio.finalizarTransporte(MIERCOLES);

    expect(resultado.estado).toBe(EstadoCuadro.APROBADO);
    expect(registrar).toHaveBeenCalledWith(
      expect.objectContaining({
        cambios: [
          {
            campo: 'cuad_estado',
            valorAnterior: EstadoCuadro.EN_TRANSPORTE,
            valorNuevo: EstadoCuadro.APROBADO,
          },
        ],
      }),
      CLIENTE,
    );
    await expect(servicio.transporteFinalizado(MIERCOLES)).resolves.toBe(true);
  });

  it('con un operativo sin conductor ni vehículo, 409 TRANSPORTE_PENDIENTE y no avanza', async () => {
    const { servicio, actualizarEstado } = armar({
      existente: cuadro({ estado: EstadoCuadro.EN_TRANSPORTE }),
      sinTransporte: [{ identificador: 'OCPMO-001' } as OperativoSinTransporte],
    });

    const fallo = (await servicio
      .finalizarTransporte(MIERCOLES)
      .catch((error: unknown) => error)) as ReglaNegocioError;

    expect(fallo.code).toBe(CODIGOS_ERROR.TRANSPORTE_PENDIENTE);
    expect(fallo.message).toContain('No se puede finalizar el transporte');
    expect(actualizarEstado).not.toHaveBeenCalled();
  });

  it('con el registro de un área abierto, la DAF espera (409 DAF_ESPERA_JORNADA)', async () => {
    const { servicio } = armar({
      existente: cuadro(),
      departamentalAbierta: true,
    });

    const fallo = (await servicio
      .finalizarTransporte(MIERCOLES)
      .catch((error: unknown) => error)) as ReglaNegocioError;

    expect(fallo.code).toBe(CODIGOS_ERROR.DAF_ESPERA_JORNADA);
  });

  it('finalizar dos veces no es un error ni escribe de nuevo', async () => {
    const { servicio, actualizarEstado } = armar({
      existente: cuadro({ estado: EstadoCuadro.APROBADO }),
    });

    const resultado = await servicio.finalizarTransporte(MIERCOLES);

    expect(resultado.estado).toBe(EstadoCuadro.APROBADO);
    expect(actualizarEstado).not.toHaveBeenCalled();
  });

  it('sin cuadro, no está finalizado', async () => {
    const { servicio } = armar();

    await expect(servicio.transporteFinalizado(MIERCOLES)).resolves.toBe(false);
  });
});

describe('CuadroDiarioService · la DAF espera los operativos aprobados (flujo secuencial)', () => {
  const PENDIENTE = { departamentoNombre: 'DMIP · Unidad de Operativos' };

  it('con el registro cerrado y todo aprobado, la DAF asigna', async () => {
    const { servicio } = armar({ departamentalAbierta: false });

    await expect(servicio.estadoTransporte(MIERCOLES)).resolves.toEqual({
      habilitado: true,
      registroAbierto: false,
      departamentosPendientes: [],
    });
    await expect(
      servicio.exigirTransporteHabilitado(MIERCOLES),
    ).resolves.toBeUndefined();
  });

  it('con el registro abierto, la DAF espera', async () => {
    const { servicio } = armar({ departamentalAbierta: true });

    const estado = await servicio.estadoTransporte(MIERCOLES);

    expect(estado.habilitado).toBe(false);
    expect(estado.registroAbierto).toBe(true);
  });

  it('con un departamento sin aprobar, 409 DAF_ESPERA_JORNADA con quién falta', async () => {
    const { servicio, pendientesDeCierre } = armar({
      departamentalAbierta: false,
    });
    pendientesDeCierre.mockResolvedValue([PENDIENTE]);

    const fallo = (await servicio
      .exigirTransporteHabilitado(MIERCOLES)
      .catch((error: unknown) => error)) as {
      code: string;
      message: string;
      details: unknown;
    };

    expect(fallo.code).toBe(CODIGOS_ERROR.DAF_ESPERA_JORNADA);
    expect(fallo.message).toContain(
      'falta la aprobación de DMIP · Unidad de Operativos',
    );
    expect(fallo.details).toEqual({
      registroAbierto: false,
      departamentos: ['DMIP · Unidad de Operativos'],
    });
  });
});
