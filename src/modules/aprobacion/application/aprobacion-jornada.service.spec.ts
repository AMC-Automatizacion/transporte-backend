/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Aprobación de la Jornada del Día
 * Archivo: aprobacion-jornada.service.spec.ts
 * Responsabilidad: Fijar el flujo completo: permisos por rol y departamento, ventana, observaciones,
 *   historial, avisos de la campana, auditoría y el bloqueo de las escrituras.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-12
 *
 * El repositorio es uno EN MEMORIA que guarda el estado entre llamadas: así cada prueba recorre el
 * flujo como lo haría la pantalla, y no solo una llamada aislada con su respuesta preparada.
 */

import {
  EstadoAprobacion,
  RolDepartamental,
  type JornadaAprobacion,
  type JornadaAprobacionEvento,
  type JornadaObservacion,
} from '@prisma/client';

import type { AuditoriaService } from '../../../common/auditoria/auditoria.service';
import type { UsuarioAutenticado } from '../../../common/auth/interfaces/usuario-autenticado.interface';
import {
  ejecutarConContexto,
  type ContextoPeticion,
} from '../../../common/contexto/contexto-peticion';
import {
  AutorizacionError,
  RecursoNoEncontradoError,
  ReglaNegocioError,
  ValidacionError,
  JornadaCerradaError,
  VentanaCerradaError,
} from '../../../common/errors/errores-dominio';
import type { LoggerService } from '../../../common/logger/logger.service';
import type { NotificacionesService } from '../../campana/application/notificaciones.service';
import type { VentanaJornadaService } from '../../../common/auth/application/ventana-jornada.service';
import type {
  AprobacionConObservaciones,
  AprobacionRepository,
} from '../infrastructure/aprobacion.repository';
import {
  AprobacionJornadaService,
  claveDeJornada,
  detalleDeAviso,
  leerAlertas,
  primerApellido,
  textoAvisoAprobador,
  textoAvisoDecision,
  textoDeAprobacion,
} from './aprobacion-jornada.service';

const FECHA = new Date(Date.UTC(2026, 10, 13));
const CUADRO = { id: 1, fecha: FECHA, estado: 'BORRADOR' };
const OPS = RolDepartamental.DMIP_OPERATIVOS;
/** El aviso lleva la jornada: fecha, departamento e Historial abierto (2026-11-13). */
const ENLACE =
  '/cuadro/jornada?fecha=2026-11-13&departamento=DMIP_OPERATIVOS&historial=1';

const usuario = (parcial: Partial<UsuarioAutenticado>): UsuarioAutenticado =>
  ({
    id: '0',
    usuarioId: 0,
    nombre: '',
    rol: OPS,
    roles: [OPS],
    funcionarioId: null,
    usuarioAuth: 'x',
    tokenAuth: null,
    ...parcial,
  }) as UsuarioAutenticado;

const LLENA = usuario({
  usuarioId: 10,
  nombre: 'De La Guerra Portugal Lider Franklin',
});
const APROBADOR = usuario({
  usuarioId: 50,
  nombre: 'Osorio Pablo',
  rol: RolDepartamental.APROBADOR_DMIP_OPERATIVOS,
  roles: [RolDepartamental.APROBADOR_DMIP_OPERATIVOS],
});
const OTRO_DEPARTAMENTO = usuario({
  usuarioId: 20,
  nombre: 'Inspecciones',
  rol: RolDepartamental.DMIP_INSPECCIONES,
  roles: [RolDepartamental.DMIP_INSPECCIONES],
});
const APROBADOR_DE_OTRO = usuario({
  usuarioId: 60,
  nombre: 'Aprobador DMIT',
  rol: RolDepartamental.APROBADOR_DMIT_INSTRUCCION,
  roles: [RolDepartamental.APROBADOR_DMIT_INSTRUCCION],
});

/** Una asignación de prueba con su parte, como la lee `operativosConPartes`. */
interface AsignacionDePrueba {
  id: number;
  funcionarioId: number;
  horaInicio: string | null;
  horaFin: string | null;
  departamento: RolDepartamental;
  funcionario: { apellidos: string; nombres: string };
  aprobacionParte: {
    estado: 'APROBADA' | 'DEVUELTA';
    fecha: Date;
    huella: string | null;
  } | null;
  aprobacionId?: number;
}

/** Un operativo de un formulario de un solo departamento, con una persona (2026-11-19). */
function operativoDePrueba(
  id: number,
  departamento: RolDepartamental,
  funcionarioId: number,
) {
  return {
    id,
    identificador: `OP-${id}`,
    grupoRegistro: `registro-${id}`,
    origenId: null,
    creadoPorRol: departamento,
    formularioId: departamento === OPS ? 1 : 5,
    horaInicio: '08:00',
    horaFin: '16:00',
    puntoEncuentroId: 1,
    puntoLibre: null,
    tipoControlId: 1,
    tipoLibre: null,
    tipoTransporte: 'COMPLETO',
    esMacrooperativo: false,
    zonales: [{ zonalId: 1 }],
    instituciones: [],
    tiposControl: [],
    formulario: {
      numero: 1,
      nombre: 'OPERATIVOS DE CONTROL FIJOS',
      roles: [{ rol: departamento }],
    },
    personal: [
      {
        id: id * 10,
        funcionarioId,
        horaInicio: null,
        horaFin: null,
        departamento,
        funcionario: { apellidos: 'PERSONA', nombres: `${funcionarioId}` },
        aprobacionParte: null,
      } as AsignacionDePrueba,
    ],
  };
}

/** El repositorio en memoria: lo justo que usa el servicio. */
function repositorioEnMemoria() {
  // La Unidad de Operativos tiene operativos en el cuadro; los demás, no (2026-11-17).
  const operativos = [
    operativoDePrueba(101, OPS, 1),
    operativoDePrueba(102, OPS, 2),
  ];
  const asignacionPorId = (id: number) =>
    operativos.flatMap((o) => o.personal).find((a) => a.id === id);
  const aprobaciones: AprobacionConObservaciones[] = [];
  const eventos: JornadaAprobacionEvento[] = [];
  let secuencia = 1;
  const clave = (cuadroId: number, d: RolDepartamental) =>
    aprobaciones.find((a) => a.cuadroId === cuadroId && a.departamento === d);

  const repo = {
    operativosDePrueba: operativos,
    cuadroPorFecha: jest.fn().mockResolvedValue(CUADRO),
    departamentosConAprobador: jest.fn().mockResolvedValue(new Set([OPS])),
    aprobadoresDe: jest
      .fn()
      .mockResolvedValue([{ id: 50, nombre: 'Osorio Pablo' }]),
    quienesLlenan: jest.fn().mockResolvedValue([
      { id: 10, nombre: 'De La Guerra Portugal Lider Franklin' },
      { id: 11, nombre: 'Otra persona de la Unidad' },
    ]),
    nombres: jest.fn((ids: number[]) =>
      Promise.resolve(
        new Map(
          ids.map((id) => [
            id,
            id === 50 ? 'Osorio Pablo' : 'De La Guerra Portugal Lider Franklin',
          ]),
        ),
      ),
    ),
    obtener: jest.fn((cuadroId: number, d: RolDepartamental) =>
      Promise.resolve(clave(cuadroId, d) ?? null),
    ),
    delCuadro: jest.fn(() => Promise.resolve(aprobaciones)),
    // Los eventos ya se guardan del más reciente al más antiguo (`unshift`).
    ultimosEventos: jest.fn((ids: number[]) =>
      Promise.resolve(eventos.filter((e) => ids.includes(e.aprobacionId))),
    ),
    aprobadoresPorDepartamento: jest
      .fn()
      .mockResolvedValue(
        new Map([[OPS, [{ id: 50, nombre: 'Osorio Pablo' }]]]),
      ),
    ejecutarEnTransaccion: jest.fn((fn: (c: unknown) => Promise<unknown>) =>
      fn({}),
    ),
    transicionar: jest.fn(
      (_c: unknown, datos: Record<string, unknown>): JornadaAprobacion => {
        let fila = clave(
          datos.cuadroId as number,
          datos.departamento as RolDepartamental,
        );
        if (!fila) {
          fila = {
            id: secuencia++,
            cuadroId: datos.cuadroId as number,
            departamento: datos.departamento as RolDepartamental,
            estado: EstadoAprobacion.BORRADOR,
            aprobadoPor: null,
            aprobadoEn: null,
            actualizadoEn: new Date(),
            observaciones: [],
          };
          aprobaciones.push(fila);
        }
        fila.estado = datos.nuevo as EstadoAprobacion;
        const aprobado = datos.nuevo === 'APROBADO';
        fila.aprobadoPor = aprobado ? (datos.usuarioId as number) : null;
        fila.aprobadoEn = aprobado
          ? new Date('2026-11-13T14:40:00.000Z')
          : null;
        eventos.unshift({
          id: secuencia++,
          aprobacionId: fila.id,
          accion: datos.accion,
          estadoAnterior: datos.anterior,
          estadoNuevo: datos.nuevo,
          usuarioId: datos.usuarioId,
          usuarioNombre: datos.usuarioNombre,
          rol: datos.rol,
          departamento: datos.departamento,
          comentario: datos.comentario,
          momento: new Date(),
        } as JornadaAprobacionEvento);
        if (datos.observacionGeneral) {
          fila.observaciones.push({
            ...observacion(fila.id, null, datos.observacionGeneral as string),
            alertas: (datos.alertasDevolucion ?? null) as never,
          });
        }
        return fila;
      },
    ),
    // Aprobación por persona (2026-11-19): los operativos del cuadro con su personal y su parte.
    operativosConPartes: jest.fn(() => Promise.resolve(operativos)),
    guardarPartes: jest.fn(
      (
        _c: unknown,
        aprobacionId: number,
        partes: { asignacionId: number; huella: string }[],
        estado: 'APROBADA' | 'DEVUELTA',
      ) => {
        for (const parte of partes) {
          const asignacion = asignacionPorId(parte.asignacionId);
          if (asignacion) {
            asignacion.aprobacionParte = {
              estado,
              fecha: new Date('2026-11-13T14:40:00.000Z'),
              huella: parte.huella,
            };
            asignacion.aprobacionId = aprobacionId;
          }
        }
        return Promise.resolve();
      },
    ),
    borrarPartes: jest.fn(
      (_c: unknown, aprobacionId: number, estado?: string) => {
        for (const a of operativos.flatMap((o) => o.personal)) {
          if (
            a.aprobacionId === aprobacionId &&
            (!estado || a.aprobacionParte?.estado === estado)
          ) {
            a.aprobacionParte = null;
          }
        }
        return Promise.resolve();
      },
    ),
    borrarPartesDe: jest.fn((_c: unknown, ids: number[]) => {
      for (const id of ids) {
        const a = asignacionPorId(id);
        if (a) a.aprobacionParte = null;
      }
      return Promise.resolve();
    }),
    completarHuellas: jest.fn().mockResolvedValue(undefined),
    volverARevision: jest.fn((_c: unknown, aprobacionId: number) => {
      const fila = aprobaciones.find((a) => a.id === aprobacionId);
      if (fila) fila.estado = EstadoAprobacion.EN_REVISION;
      return Promise.resolve();
    }),
    cuadrosPorReconciliar: jest.fn().mockResolvedValue([]),
    crearObservacion: jest.fn(
      (datos: { aprobacionId: number; operativoId: number; texto: string }) => {
        const fila = aprobaciones.find((a) => a.id === datos.aprobacionId)!;
        const nueva = observacion(fila.id, datos.operativoId, datos.texto);
        fila.observaciones.push(nueva);
        return Promise.resolve(nueva);
      },
    ),
    observacion: jest.fn((id: number) => {
      for (const a of aprobaciones) {
        const o = a.observaciones.find((x) => x.id === id);
        if (o) return Promise.resolve({ ...o, aprobacion: a });
      }
      return Promise.resolve(null);
    }),
    resolverObservacion: jest.fn((id: number, usuarioId: number) => {
      for (const a of aprobaciones) {
        const o = a.observaciones.find((x) => x.id === id);
        if (o) {
          o.resuelta = true;
          o.resueltaPor = usuarioId;
        }
      }
      return Promise.resolve();
    }),
    eventos: jest.fn((aprobacionId: number) =>
      Promise.resolve(eventos.filter((e) => e.aprobacionId === aprobacionId)),
    ),
    // Entrega unificada (2026-11-19): la Dirección, los editados y los eventos de sistema.
    direccion: jest.fn().mockResolvedValue([{ id: 90, nombre: 'Dirección' }]),
    editadosDesde: jest.fn().mockResolvedValue(new Set<number>()),
    registrarEventoSistema: jest.fn(
      (
        aprobacionId: number,
        departamento: RolDepartamental,
        estado: EstadoAprobacion,
        accion: string,
        comentario: string,
      ) => {
        eventos.unshift({
          id: secuencia++,
          aprobacionId,
          accion,
          estadoAnterior: estado,
          estadoNuevo: estado,
          usuarioId: 0,
          usuarioNombre: 'Sistema',
          rol: departamento,
          departamento,
          comentario,
          momento: new Date(),
        } as JornadaAprobacionEvento);
        return Promise.resolve();
      },
    ),
    cuantosEnvios: jest.fn(() =>
      Promise.resolve(
        eventos.filter((e) => e.accion === 'ENVIAR' || e.accion === 'REENVIAR')
          .length,
      ),
    ),
    // Sin formularios compartidos pendientes, salvo que la prueba diga otra cosa (2026-11-16).
    candidatosDeAporte: jest.fn().mockResolvedValue([]),
    candidatosDePersonalMinimo: jest.fn().mockResolvedValue([]),
    ultimoEnvio: jest.fn((aprobacionId: number) =>
      Promise.resolve(
        eventos.find(
          (e) =>
            e.aprobacionId === aprobacionId &&
            (e.accion === 'ENVIAR' || e.accion === 'REENVIAR'),
        )?.usuarioId ?? null,
      ),
    ),
  };

  function observacion(
    aprobacionId: number,
    operativoId: number | null,
    texto: string,
  ): JornadaObservacion {
    return {
      id: secuencia++,
      aprobacionId,
      operativoId,
      autor: 50,
      texto,
      creadaEn: new Date(),
      resuelta: false,
      resueltaPor: null,
      resueltaEn: null,
      funcionarioId: null,
      alertas: null,
    };
  }

  return { repo, aprobaciones };
}

const armar = (ventanaAbierta = true) => {
  const { repo, aprobaciones } = repositorioEnMemoria();
  const notificar = jest.fn().mockResolvedValue(undefined);
  const resolverAvisos = jest.fn().mockResolvedValue(undefined);
  const registrar = jest.fn().mockResolvedValue(undefined);
  const obtenerEstado = jest.fn().mockImplementation(() =>
    Promise.resolve({
      fecha: '2026-11-13',
      abierta: ventanaAbierta,
      mensaje: 'La jornada cerró la víspera a la 1:46 PM.',
    }),
  );
  const servicio = new AprobacionJornadaService(
    repo as unknown as AprobacionRepository,
    // RN-56 por jornada (2026-12-01): enviar pregunta por el registro de ESA fecha.
    { estado: obtenerEstado } as unknown as VentanaJornadaService,
    {
      notificar,
      resolver: resolverAvisos,
    } as unknown as NotificacionesService,
    { registrar } as unknown as AuditoriaService,
    { log: jest.fn() } as unknown as LoggerService,
  );
  return {
    servicio,
    repo,
    aprobaciones,
    notificar,
    resolverAvisos,
    registrar,
    obtenerEstado,
  };
};

/**
 * El último aviso de la campana (2026-11-19): a quién llega de verdad (sin quien hizo la acción,
 * como hace `NotificacionesService`) y con qué título, detalle y tipo.
 */
function ultimoAviso(notificar: jest.Mock): {
  para: number[];
  texto: string;
  detalle?: string | null;
  tipo?: string | null;
  enlace?: string | null;
  clave?: string | null;
  requiereAccionPara?: readonly number[];
} {
  const [ids, aviso] = notificar.mock.calls[
    notificar.mock.calls.length - 1
  ] as [number[], { texto: string; excluir?: number | null }];
  return {
    ...aviso,
    para: [...new Set(ids)].filter((id) => id !== aviso.excluir),
  };
}

const fallo = async (promesa: Promise<unknown>): Promise<unknown> =>
  promesa.then(
    () => undefined,
    (error: unknown) => error,
  );

describe('AprobacionJornadaService · el flujo completo', () => {
  it('enviar, observar, devolver, resolver, reenviar y aprobar, con su historial', async () => {
    const { servicio, notificar, registrar, obtenerEstado } = armar();

    // Enviar: EN_REVISION y aviso al Aprobador.
    const enviada = await servicio.ejecutar(
      FECHA,
      OPS,
      'enviar',
      'Se agregó el PMO',
      LLENA,
    );
    expect(enviada.estado).toBe('EN_REVISION');
    expect(enviada.motivoBloqueo).toBe(
      'En revisión: use «Retirar envío» para editar.',
    );
    expect(ultimoAviso(notificar)).toMatchObject({
      para: [50],
      texto: 'Operativos envió la jornada',
      detalle:
        'DMIP · Unidad de Operativos · jornada 13/11 · «Se agregó el PMO»',
      tipo: 'ENVIO',
      enlace: ENLACE,
    });

    // El Aprobador observa dos operativos.
    await servicio.observar(
      FECHA,
      OPS,
      101,
      'El punto no corresponde',
      APROBADOR,
    );
    const observada = await servicio.observar(
      FECHA,
      OPS,
      102,
      'Falta el conductor',
      APROBADOR,
    );
    expect(observada.abiertas).toBe(2);

    // Devolver sin comentario: 400. Con comentario: DEVUELTO, general y aviso a quienes llenan.
    expect(
      await fallo(servicio.ejecutar(FECHA, OPS, 'devolver', '  ', APROBADOR)),
    ).toBeInstanceOf(ValidacionError);
    const devuelta = await servicio.ejecutar(
      FECHA,
      OPS,
      'devolver',
      'Revise los puntos',
      APROBADOR,
    );
    expect(devuelta.estado).toBe('DEVUELTO');
    expect(devuelta.motivoBloqueo).toBeNull();
    expect(devuelta.general?.texto).toBe('Revise los puntos');
    // Devolver: quien llena y la Dirección; nunca quien devolvió (2026-11-19).
    expect(ultimoAviso(notificar)).toMatchObject({
      para: [10, 11, 90],
      texto: 'Osorio devolvió la jornada',
      detalle:
        'DMIP · Unidad de Operativos · jornada 13/11 · «Revise los puntos»',
      tipo: 'DEVUELTO',
    });

    // Reenviar con observaciones abiertas: 409 con el texto de la pantalla.
    const abiertas = await fallo(
      servicio.ejecutar(FECHA, OPS, 'enviar', null, LLENA),
    );
    expect(abiertas).toBeInstanceOf(ReglaNegocioError);
    expect((abiertas as ReglaNegocioError).message).toBe(
      'Marque como resueltas las 2 observaciones antes de reenviar.',
    );

    // Resolver las dos y reenviar: no mira la ventana (DEVUELTO reabre la edición).
    for (const o of devuelta.observaciones)
      await servicio.resolver(o.id, LLENA);
    obtenerEstado.mockClear();
    const reenviada = await servicio.ejecutar(
      FECHA,
      OPS,
      'enviar',
      null,
      LLENA,
    );
    expect(reenviada.estado).toBe('EN_REVISION');
    expect(obtenerEstado).not.toHaveBeenCalled();
    // El aviso dice que es un REENVÍO; el número de envío está en el Historial (2026-11-19).
    expect(ultimoAviso(notificar)).toMatchObject({
      para: [50],
      texto: 'Operativos reenvió la jornada · envío 2',
      tipo: 'ENVIO',
    });

    // Aprobar: APROBADO, con quién y cuándo, y aviso a quienes llenan.
    const aprobada = await servicio.ejecutar(
      FECHA,
      OPS,
      'aprobar',
      'Conforme',
      APROBADOR,
    );
    expect(aprobada.estado).toBe('APROBADO');
    expect(aprobada.aprobadoPor).toBe('Osorio Pablo');
    expect(aprobada.motivoBloqueo).toBe(
      'Jornada aprobada: no se puede editar.',
    );
    expect(ultimoAviso(notificar)).toMatchObject({
      para: [10, 11, 90],
      texto: 'Osorio aprobó la jornada',
      detalle: 'DMIP · Unidad de Operativos · jornada 13/11 · «Conforme»',
      tipo: 'APROBADO',
    });

    // Historial completo, el más reciente primero, con autor, rol y comentario.
    const historial = await servicio.historial(FECHA, OPS);
    expect(historial.map((h) => h.titulo)).toEqual([
      'Parte aprobada · DMIP · Unidad de Operativos',
      'Reenviada a aprobación (envío 2)',
      'Devuelta con observaciones',
      'Enviada a aprobación',
    ]);
    // El icono, el departamento y el número de envío (2026-11-19).
    expect(historial.map((h) => [h.tipo, h.envio])).toEqual([
      ['aprobado', null],
      ['envio', 2],
      ['devuelto', null],
      ['envio', 1],
    ]);
    expect(historial[0].departamentoNombre).toBe('DMIP · Unidad de Operativos');
    expect(historial[0]).toMatchObject({
      autor: 'Osorio Pablo',
      rol: 'Aprobador · DMIP · Unidad de Operativos',
      comentario: 'Conforme',
    });
    expect(historial[3]).toMatchObject({
      autor: 'De La Guerra Portugal Lider Franklin',
      rol: 'DMIP · Unidad de Operativos',
      comentario: 'Se agregó el PMO',
    });

    // Auditoría de cada transición: estado anterior y nuevo, usuario y rol.
    expect(registrar).toHaveBeenCalledTimes(4);
    expect(registrar).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        entidad: 't_jornada_aprobacion',
        usuario: 10,
        rol: OPS,
        cambios: expect.arrayContaining([
          {
            campo: 'estado',
            valorAnterior: 'BORRADOR',
            valorNuevo: 'EN_REVISION',
          },
          { campo: 'departamento', valorNuevo: OPS },
          { campo: 'comentario', valorNuevo: 'Se agregó el PMO' },
        ]) as unknown,
      }),
      {},
    );
    expect(registrar).toHaveBeenLastCalledWith(
      expect.objectContaining({
        usuario: 50,
        rol: RolDepartamental.APROBADOR_DMIP_OPERATIVOS,
      }),
      {},
    );
  });

  it('retirar el envío vuelve a BORRADOR y avisa al Aprobador', async () => {
    const { servicio, notificar } = armar();
    await servicio.ejecutar(FECHA, OPS, 'enviar', null, LLENA);

    const retirada = await servicio.ejecutar(
      FECHA,
      OPS,
      'retirar',
      null,
      LLENA,
    );

    expect(retirada.estado).toBe('BORRADOR');
    expect(ultimoAviso(notificar)).toMatchObject({
      para: [50],
      texto: 'Operativos retiró el envío',
      tipo: 'RETIRO',
    });
  });

  it('reabrir una aprobada la deja DEVUELTA, editable fuera de la ventana y avisa a quien llena (2026-11-18)', async () => {
    const { servicio, notificar } = armar();
    await servicio.ejecutar(FECHA, OPS, 'enviar', null, LLENA);
    await servicio.ejecutar(FECHA, OPS, 'aprobar', null, APROBADOR);

    const reabierta = await servicio.ejecutar(
      FECHA,
      OPS,
      'reabrir',
      'Agregar operativos de urgencia',
      APROBADOR,
    );

    expect(reabierta.estado).toBe('DEVUELTO');
    expect(reabierta.aprobadoPor).toBeNull();
    expect(reabierta.motivoBloqueo).toBeNull();
    expect(reabierta.general?.texto).toBe('Agregar operativos de urgencia');
    expect(ultimoAviso(notificar)).toMatchObject({
      para: [10, 11, 90],
      texto: 'Osorio reabrió la jornada',
      detalle:
        'DMIP · Unidad de Operativos · jornada 13/11 · «Agregar operativos de urgencia»',
      tipo: 'REABIERTO',
    });
    // Reabierta no es Devuelta (2026-11-19): la situación y el motivo lo dicen.
    expect(reabierta.situacion).toBe('REABIERTA');
    expect(reabierta.situacionNombre).toBe('Reabierta');
    expect(reabierta.motivo).toMatchObject({
      accion: 'REABRIR',
      autor: 'Osorio Pablo',
      texto: 'Agregar operativos de urgencia',
    });

    const historial = await servicio.historial(FECHA, OPS);
    expect(historial[0]).toEqual(
      expect.objectContaining({
        accion: 'REABRIR',
        tipo: 'reabierto',
        titulo: 'Reabierta por Osorio Pablo',
        comentario: 'Agregar operativos de urgencia',
      }),
    );

    // Fuera de la ventana, la jornada reabierta se edita como cualquier devuelta.
    const contexto: ContextoPeticion = {
      correlacionId: 'c',
      metodo: 'POST',
      ruta: '/x',
      rolActivo: OPS,
      ventanaPorDevolucion: true,
    };
    await expect(
      ejecutarConContexto(contexto, () => servicio.exigirEditable(CUADRO.id)),
    ).resolves.toBeUndefined();

    // Y se reenvía y se aprueba de nuevo.
    await servicio.ejecutar(FECHA, OPS, 'enviar', null, LLENA);
    const otraVez = await servicio.ejecutar(
      FECHA,
      OPS,
      'aprobar',
      null,
      APROBADOR,
    );
    expect(otraVez.estado).toBe('APROBADO');
  });

  it('reabrir: solo el Aprobador de ese departamento (403), y solo una aprobada (409)', async () => {
    const { servicio } = armar();
    await servicio.ejecutar(FECHA, OPS, 'enviar', null, LLENA);

    const enRevision = await fallo(
      servicio.ejecutar(FECHA, OPS, 'reabrir', 'motivo', APROBADOR),
    );
    expect((enRevision as ReglaNegocioError).statusCode).toBe(409);

    await servicio.ejecutar(FECHA, OPS, 'aprobar', null, APROBADOR);
    for (const quien of [LLENA, APROBADOR_DE_OTRO]) {
      const error = await fallo(
        servicio.ejecutar(FECHA, OPS, 'reabrir', 'motivo', quien),
      );
      expect(error).toBeInstanceOf(AutorizacionError);
    }
  });

  it('las transiciones que el estado no admite son 409 (aprobar un borrador)', async () => {
    const { servicio } = armar();

    const error = await fallo(
      servicio.ejecutar(FECHA, OPS, 'aprobar', null, APROBADOR),
    );

    expect((error as ReglaNegocioError).statusCode).toBe(409);
  });
});

describe('AprobacionJornadaService · permisos por rol y departamento (403)', () => {
  it.each([
    ['el Aprobador no envía', APROBADOR, 'enviar'],
    ['quien llena no aprueba', LLENA, 'aprobar'],
    ['quien llena no devuelve', LLENA, 'devolver'],
    [
      'el Aprobador de otro departamento no aprueba',
      APROBADOR_DE_OTRO,
      'aprobar',
    ],
    [
      'otro departamento no envía la jornada ajena',
      OTRO_DEPARTAMENTO,
      'enviar',
    ],
  ] as const)('%s', async (_caso, quien, accion) => {
    const { servicio } = armar();

    const error = await fallo(
      servicio.ejecutar(FECHA, OPS, accion, 'motivo', quien),
    );

    expect(error).toBeInstanceOf(AutorizacionError);
    expect((error as AutorizacionError).statusCode).toBe(403);
  });

  it('solo el Aprobador observa, y quien llena no lo hace', async () => {
    const { servicio } = armar();
    await servicio.ejecutar(FECHA, OPS, 'enviar', null, LLENA);

    expect(
      await fallo(servicio.observar(FECHA, OPS, 101, 'x', LLENA)),
    ).toBeInstanceOf(AutorizacionError);
  });

  it('el Aprobador no marca resueltas las observaciones', async () => {
    const { servicio } = armar();
    await servicio.ejecutar(FECHA, OPS, 'enviar', null, LLENA);
    const { observaciones } = await servicio.observar(
      FECHA,
      OPS,
      101,
      'x',
      APROBADOR,
    );
    await servicio.ejecutar(FECHA, OPS, 'devolver', 'Corrija', APROBADOR);

    expect(
      await fallo(servicio.resolver(observaciones[0].id, APROBADOR)),
    ).toBeInstanceOf(AutorizacionError);
  });
});

describe('AprobacionJornadaService · ventana, alcance y observaciones', () => {
  it('enviar exige que el registro de esa jornada siga abierto (409)', async () => {
    const { servicio } = armar(false);

    const error = await fallo(
      servicio.ejecutar(FECHA, OPS, 'enviar', null, LLENA),
    );

    expect(error).toBeInstanceOf(JornadaCerradaError);
    expect((error as JornadaCerradaError).message).toBe(
      'La jornada cerró la víspera a la 1:46 PM. Ya no se puede enviar a aprobación.',
    );
  });

  it('un departamento sin Aprobador no pasa por el flujo (409)', async () => {
    const { servicio } = armar();

    const error = await fallo(
      servicio.ejecutar(
        FECHA,
        RolDepartamental.DMIP_INSPECCIONES,
        'enviar',
        null,
        OTRO_DEPARTAMENTO,
      ),
    );

    expect((error as ReglaNegocioError).statusCode).toBe(409);
  });

  it('las observaciones se agregan solo en revisión, y solo a operativos de la jornada', async () => {
    const { servicio } = armar();
    await servicio.ejecutar(FECHA, OPS, 'enviar', null, LLENA);

    expect(
      await fallo(servicio.observar(FECHA, OPS, 999, 'x', APROBADOR)),
    ).toBeInstanceOf(RecursoNoEncontradoError);

    await servicio.ejecutar(FECHA, OPS, 'aprobar', null, APROBADOR);
    expect(
      (
        (await fallo(
          servicio.observar(FECHA, OPS, 101, 'x', APROBADOR),
        )) as ReglaNegocioError
      ).statusCode,
    ).toBe(409);
  });

  it('solo se resuelven observaciones de una jornada devuelta', async () => {
    const { servicio } = armar();
    await servicio.ejecutar(FECHA, OPS, 'enviar', null, LLENA);
    const { observaciones } = await servicio.observar(
      FECHA,
      OPS,
      101,
      'x',
      APROBADOR,
    );

    expect(
      (
        (await fallo(
          servicio.resolver(observaciones[0].id, LLENA),
        )) as ReglaNegocioError
      ).statusCode,
    ).toBe(409);
  });
});

describe('AprobacionJornadaService · bloqueo de las escrituras', () => {
  const conContexto = <T>(
    parcial: Partial<ContextoPeticion>,
    fn: () => Promise<T>,
  ): Promise<T> =>
    ejecutarConContexto(
      { correlacionId: 'c', metodo: 'POST', ruta: '/x', ...parcial },
      fn,
    );

  it('EN_REVISION y APROBADO bloquean al departamento con el motivo de la pantalla (409)', async () => {
    const { servicio } = armar();
    await servicio.ejecutar(FECHA, OPS, 'enviar', null, LLENA);

    const enRevision = await fallo(
      conContexto({ rolActivo: OPS }, () => servicio.exigirEditable(1)),
    );
    expect((enRevision as ReglaNegocioError).code).toBe(
      'JORNADA_EN_APROBACION',
    );
    expect((enRevision as ReglaNegocioError).message).toBe(
      'En revisión: use «Retirar envío» para editar.',
    );

    await servicio.ejecutar(FECHA, OPS, 'aprobar', null, APROBADOR);
    const aprobada = await fallo(
      conContexto({ rolActivo: OPS }, () => servicio.exigirEditable(1)),
    );
    expect((aprobada as ReglaNegocioError).message).toBe(
      'Jornada aprobada: no se puede editar.',
    );
  });

  it('en BORRADOR se edita, y un departamento sin Aprobador nunca se bloquea', async () => {
    const { servicio } = armar();

    await expect(
      conContexto({ rolActivo: OPS }, () => servicio.exigirEditable(1)),
    ).resolves.toBeUndefined();
    await expect(
      conContexto({ rolActivo: RolDepartamental.DMIT_INSTRUCTOR }, () =>
        servicio.exigirEditable(1),
      ),
    ).resolves.toBeUndefined();
  });

  it('fuera de la ventana, la devolución reabre SOLO la jornada devuelta', async () => {
    const { servicio } = armar();

    // Sin devolución: la guarda cedió por OTRA jornada devuelta; ésta sigue cerrada.
    const cerrada = await fallo(
      conContexto({ rolActivo: OPS, ventanaPorDevolucion: true }, () =>
        servicio.exigirEditable(1),
      ),
    );
    expect(cerrada).toBeInstanceOf(VentanaCerradaError);

    // Devuelta: se edita aunque la ventana haya cerrado.
    await servicio.ejecutar(FECHA, OPS, 'enviar', null, LLENA);
    await servicio.ejecutar(FECHA, OPS, 'devolver', 'Corrija', APROBADOR);
    await expect(
      conContexto({ rolActivo: OPS, ventanaPorDevolucion: true }, () =>
        servicio.exigirEditable(1),
      ),
    ).resolves.toBeUndefined();
  });
});

describe('AprobacionJornadaService · estado para la Matriz y el cierre', () => {
  it('la franja dice quién aprobó y a qué hora; lo pendiente, su estado', async () => {
    const { servicio } = armar();
    expect((await servicio.pendientesDeCierre(FECHA))[0].texto).toBe(
      'Borrador',
    );

    await servicio.ejecutar(FECHA, OPS, 'enviar', null, LLENA);
    await servicio.ejecutar(FECHA, OPS, 'aprobar', null, APROBADOR);

    const [estado] = await servicio.estadosDelCuadro(FECHA);
    // 14:40 UTC = 09:40 en Quito.
    expect(estado.texto).toBe('Aprobado por Osorio Pablo · 09:40');
    expect(await servicio.pendientesDeCierre(FECHA)).toEqual([]);
  });

  it('para firmar: el departamento sin Aprobador no bloquea (D2, 2026-11-19); sin operativos, no se exige', async () => {
    const { servicio, repo } = armar();
    repo.operativosDePrueba.push(
      operativoDePrueba(103, RolDepartamental.DMIP_INSPECCIONES, 3),
    );

    expect(
      (await servicio.pendientesDeCierre(FECHA)).map((fila) => [
        fila.departamento,
        fila.texto,
      ]),
    ).toEqual([[OPS, 'Borrador']]);

    repo.operativosDePrueba.length = 0;
    expect(await servicio.pendientesDeCierre(FECHA)).toEqual([]);
  });

  it('jornadaAprobada: solo con todas las áreas aprobadas (2026-12-09)', async () => {
    const { servicio } = armar();
    // Borrador.
    expect(await servicio.jornadaAprobada(FECHA)).toBe(false);

    await servicio.ejecutar(FECHA, OPS, 'enviar', null, LLENA);
    // Enviado / en revisión.
    expect(await servicio.jornadaAprobada(FECHA)).toBe(false);

    await servicio.ejecutar(FECHA, OPS, 'devolver', 'Corrija.', APROBADOR);
    expect(await servicio.jornadaAprobada(FECHA)).toBe(false);

    await servicio.ejecutar(FECHA, OPS, 'enviar', null, LLENA);
    await servicio.ejecutar(FECHA, OPS, 'aprobar', null, APROBADOR);
    expect(await servicio.jornadaAprobada(FECHA)).toBe(true);
  });

  it('jornadaAprobada: un departamento sin Aprobador no bloquea; con un pendiente, no', async () => {
    const { servicio, repo } = armar();
    repo.operativosDePrueba.push(
      operativoDePrueba(103, RolDepartamental.DMIP_INSPECCIONES, 3),
    );
    // Operativos sigue en borrador: aprobada a medias es lo mismo que sin aprobar.
    expect(await servicio.jornadaAprobada(FECHA)).toBe(false);

    await servicio.ejecutar(FECHA, OPS, 'enviar', null, LLENA);
    await servicio.ejecutar(FECHA, OPS, 'aprobar', null, APROBADOR);
    expect(await servicio.jornadaAprobada(FECHA)).toBe(true);
  });

  it('textoDeAprobacion para el encabezado del Excel', () => {
    expect(
      textoDeAprobacion({
        estado: 'EN_REVISION',
        aprobadoPor: null,
        aprobadoEn: null,
      }),
    ).toBe('En revisión');
    expect(
      textoDeAprobacion({
        estado: 'DEVUELTO',
        aprobadoPor: null,
        aprobadoEn: null,
      }),
    ).toBe('Devuelto');
  });
});

/*
  SEPARACIÓN DE FUNCIONES (2026-11-12): quien tiene el rol que llena y el de Aprobador del mismo
  departamento no aprueba la jornada que él mismo envió. Puede devolverla; otro Aprobador, aprobarla.
*/
describe('AprobacionJornadaService · separación de funciones', () => {
  const AMBOS = usuario({
    usuarioId: 70,
    nombre: 'Ruiz Mendoza Carla',
    rol: RolDepartamental.APROBADOR_DMIP_OPERATIVOS,
    roles: [OPS, RolDepartamental.APROBADOR_DMIP_OPERATIVOS],
  });

  it('no aprueba lo que ella misma envió (403 con el motivo)', async () => {
    const { servicio } = armar();
    await servicio.ejecutar(FECHA, OPS, 'enviar', null, AMBOS);

    const error = await fallo(
      servicio.ejecutar(FECHA, OPS, 'aprobar', null, AMBOS),
    );

    expect(error).toBeInstanceOf(AutorizacionError);
    expect((error as AutorizacionError).statusCode).toBe(403);
    expect((error as AutorizacionError).message).toContain(
      'No puede aprobar una jornada que usted mismo envió',
    );
  });

  it('otro Aprobador sí la aprueba, y ella puede aprobar lo que envió otra persona', async () => {
    const { servicio } = armar();
    await servicio.ejecutar(FECHA, OPS, 'enviar', null, AMBOS);
    expect(
      (await servicio.ejecutar(FECHA, OPS, 'aprobar', null, APROBADOR)).estado,
    ).toBe('APROBADO');

    const otro = armar();
    await otro.servicio.ejecutar(FECHA, OPS, 'enviar', null, LLENA);
    expect(
      (await otro.servicio.ejecutar(FECHA, OPS, 'aprobar', null, AMBOS)).estado,
    ).toBe('APROBADO');
  });

  it('devolver lo que ella misma envió sí puede: no da la jornada por buena', async () => {
    const { servicio } = armar();
    await servicio.ejecutar(FECHA, OPS, 'enviar', null, AMBOS);

    expect(
      (await servicio.ejecutar(FECHA, OPS, 'devolver', 'Corregir', AMBOS))
        .estado,
    ).toBe('DEVUELTO');
  });
});

/*
  APROBADORES POR DEPARTAMENTO (2026-11-13): el departamento sale del rol. Quien tiene dos roles de
  Aprobador aprueba dos jornadas, cada una por su lado; con uno solo, el otro departamento es 403.
*/
describe('AprobacionJornadaService · un Aprobador con dos departamentos', () => {
  const INS = RolDepartamental.DMIP_INSPECCIONES;
  const LLENA_INS = usuario({
    usuarioId: 20,
    nombre: 'Inspecciones',
    rol: INS,
    roles: [INS],
  });
  const DOBLE = usuario({
    usuarioId: 80,
    nombre: 'Navarrete Jungal Franklin Fernando',
    rol: RolDepartamental.APROBADOR_DMIP_OPERATIVOS,
    roles: [
      RolDepartamental.APROBADOR_DMIP_OPERATIVOS,
      RolDepartamental.APROBADOR_DMIP_INSPECCIONES,
    ],
  });

  const conDosDepartamentos = () => {
    const armado = armar();
    armado.repo.departamentosConAprobador.mockResolvedValue(
      new Set([OPS, INS]),
    );
    return armado;
  };

  it('aprueba las dos jornadas por separado: aprobar una no toca la otra', async () => {
    const { servicio, aprobaciones } = conDosDepartamentos();
    await servicio.ejecutar(FECHA, OPS, 'enviar', null, LLENA);
    await servicio.ejecutar(FECHA, INS, 'enviar', null, LLENA_INS);

    const ops = await servicio.ejecutar(FECHA, OPS, 'aprobar', null, DOBLE);
    expect(ops.estado).toBe('APROBADO');
    expect(aprobaciones.find((a) => a.departamento === INS)?.estado).toBe(
      'EN_REVISION',
    );

    const ins = await servicio.ejecutar(
      FECHA,
      INS,
      'devolver',
      'Falta el punto',
      DOBLE,
    );
    expect(ins.estado).toBe('DEVUELTO');
    expect(aprobaciones.find((a) => a.departamento === OPS)?.estado).toBe(
      'APROBADO',
    );
  });

  it('cada transición queda con el rol de Aprobador de ESE departamento', async () => {
    const { servicio, repo } = conDosDepartamentos();
    await servicio.ejecutar(FECHA, INS, 'enviar', null, LLENA_INS);
    await servicio.ejecutar(FECHA, INS, 'aprobar', null, DOBLE);

    expect(repo.transicionar).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.objectContaining({
        departamento: INS,
        rol: RolDepartamental.APROBADOR_DMIP_INSPECCIONES,
      }),
    );
  });

  it('con un solo rol de Aprobador, el otro departamento es 403', async () => {
    const { servicio } = conDosDepartamentos();
    await servicio.ejecutar(FECHA, INS, 'enviar', null, LLENA_INS);

    const error = await fallo(
      servicio.ejecutar(FECHA, INS, 'aprobar', null, APROBADOR),
    );
    expect(error).toBeInstanceOf(AutorizacionError);
    expect((error as AutorizacionError).message).toContain(
      'Solo el Aprobador de DMIP · Inspecciones Técnicas y Generales',
    );
  });

  it('la barra muestra el departamento pedido; sin pedirlo, el primero que aprueba', async () => {
    const { servicio } = conDosDepartamentos();

    expect(await servicio.departamentoDe(DOBLE)).toBe(OPS);
    expect(await servicio.departamentoDe(DOBLE, INS)).toBe(INS);
    // Un departamento que no aprueba ni llena no amplía nada.
    expect(await servicio.departamentoDe(APROBADOR, INS)).toBe(OPS);
    expect(await servicio.departamentosElegibles(DOBLE)).toEqual([OPS, INS]);
    expect(await servicio.departamentosElegibles(APROBADOR)).toEqual([OPS]);
  });
});

describe('AprobacionJornadaService · aporte compartido pendiente (2026-11-16)', () => {
  /** El OCECU-001 del 17-NOV: lo registró Operativos y el DMIT no aportó a nadie. */
  const sinAporte = [
    {
      identificador: 'OCECU-001-17-NOV-2026',
      grupoRegistro: 'r1',
      origenId: null,
      creadoPorRol: OPS,
      formulario: {
        nombre: 'PATRULLA ECU DIURNA',
        variosPorPersona: false,
        roles: [{ rol: RolDepartamental.DMIT_INSTRUCTOR }],
      },
      personal: [{ asignadoPorRol: OPS }],
    },
  ];

  it('la barra del dueño trae la observación con sus códigos', async () => {
    const { servicio, repo } = armar();
    repo.candidatosDeAporte.mockResolvedValue(sinAporte);

    const vista = await servicio.vista(FECHA, OPS);

    expect(vista.aporteFaltante).toEqual({
      texto:
        'Falta el personal que aporta DMIT · Instrucción en 1 operativo de formulario compartido: OCECU-001-17-NOV-2026 (PATRULLA ECU DIURNA).',
      operativos: 1,
      detalle: [
        {
          departamento: 'DMIT · Instrucción',
          formulario: 'PATRULLA ECU DIURNA',
          identificadores: ['OCECU-001-17-NOV-2026'],
          operativos: 1,
        },
      ],
    });
  });

  it('no se aprueba: 409 que pide devolver con la observación, y la jornada sigue en revisión', async () => {
    const { servicio, repo, aprobaciones } = armar();
    await servicio.ejecutar(FECHA, OPS, 'enviar', null, LLENA);
    repo.candidatosDeAporte.mockResolvedValue(sinAporte);

    const error = await fallo(
      servicio.ejecutar(FECHA, OPS, 'aprobar', null, APROBADOR),
    );

    expect(error).toMatchObject({
      code: 'APORTE_COMPARTIDO_PENDIENTE',
      message: expect.stringContaining(
        'No se puede aprobar: devuelva la jornada con esta observación',
      ) as unknown,
    });
    expect(aprobaciones[0].estado).toBe('EN_REVISION');

    // Devolver con la observación sí se puede.
    const devuelta = await servicio.ejecutar(
      FECHA,
      OPS,
      'devolver',
      'Falta el personal que aporta DMIT · Instrucción…',
      APROBADOR,
    );
    expect(devuelta.estado).toBe('DEVUELTO');
  });

  it('sin aportes pendientes no hay aviso', async () => {
    const { servicio } = armar();

    expect((await servicio.vista(FECHA, OPS)).aporteFaltante).toBeNull();
  });
});

/*
  PERSONAL MÍNIMO (2026-12-08): la Unidad de Operativos no aprueba su jornada mientras un operativo de
  sus formularios (1 a 4) no tenga ninguna persona. Cuenta cualquier área (en el 4, Operativos o
  Instrucción). Devolver sí se puede.
*/
describe('AprobacionJornadaService · personal mínimo para aprobar', () => {
  const candidato = (identificador: string, personas: number) => ({
    identificador,
    grupoRegistro: `g-${identificador}`,
    origenId: null,
    formulario: { variosPorPersona: false, rolDueno: OPS },
    personas,
  });

  it('la vista de la Unidad de Operativos nombra los operativos sin personal', async () => {
    const { servicio, repo } = armar();
    repo.candidatosDePersonalMinimo.mockResolvedValue([
      candidato('OCF-001-09-DIC-2026', 0),
      candidato('OCECU-001-09-DIC-2026', 1),
    ]);

    expect((await servicio.vista(FECHA, OPS)).sinPersonal).toEqual({
      texto: 'El operativo OCF-001-09-DIC-2026 no tiene personal asignado.',
      operativos: ['OCF-001-09-DIC-2026'],
    });
  });

  it('no se aprueba con un operativo sin personal: 409 OPERATIVO_SIN_PERSONAL; devolver sí', async () => {
    const { servicio, repo, aprobaciones } = armar();
    await servicio.ejecutar(FECHA, OPS, 'enviar', null, LLENA);
    repo.candidatosDePersonalMinimo.mockResolvedValue([
      candidato('OCL-001-09-DIC-2026', 0),
    ]);

    const error = await fallo(
      servicio.ejecutar(FECHA, OPS, 'aprobar', null, APROBADOR),
    );

    expect(error).toMatchObject({
      code: 'OPERATIVO_SIN_PERSONAL',
      message: expect.stringContaining(
        'cada operativo debe tener al menos una persona',
      ) as unknown,
    });
    expect(aprobaciones[0].estado).toBe('EN_REVISION');
    const devuelta = await servicio.ejecutar(
      FECHA,
      OPS,
      'devolver',
      'Asigne personal a OCL-001.',
      APROBADOR,
    );
    expect(devuelta.estado).toBe('DEVUELTO');
  });

  it('con al menos una persona en cada operativo se aprueba', async () => {
    const { servicio, repo } = armar();
    await servicio.ejecutar(FECHA, OPS, 'enviar', null, LLENA);
    repo.candidatosDePersonalMinimo.mockResolvedValue([
      candidato('OCPMO-001-09-DIC-2026', 1),
    ]);

    const aprobada = await servicio.ejecutar(
      FECHA,
      OPS,
      'aprobar',
      null,
      APROBADOR,
    );

    expect(aprobada.estado).toBe('APROBADO');
  });

  it('tampoco se envía con un operativo sin personal: 409 y la jornada sigue en Borrador (2026-12-10)', async () => {
    const { servicio, repo, aprobaciones } = armar();
    repo.candidatosDePersonalMinimo.mockResolvedValue([
      candidato('OCECU-001-11-DIC-2026', 0),
      candidato('OCL-001-11-DIC-2026', 0),
      candidato('OCF-001-11-DIC-2026', 1),
    ]);

    const error = await fallo(
      servicio.ejecutar(FECHA, OPS, 'enviar', null, LLENA),
    );

    expect(error).toMatchObject({
      code: 'OPERATIVO_SIN_PERSONAL',
      message:
        '2 operativos no tienen personal asignado: OCECU-001-11-DIC-2026, OCL-001-11-DIC-2026. No se puede enviar a aprobación: asigne al menos una persona a cada operativo.',
      details: {
        departamento: OPS,
        operativos: ['OCECU-001-11-DIC-2026', 'OCL-001-11-DIC-2026'],
      },
    });
    expect(aprobaciones).toHaveLength(0);
  });

  it('una jornada devuelta tampoco se reenvía con un operativo sin personal', async () => {
    const { servicio, repo, aprobaciones } = armar();
    await servicio.ejecutar(FECHA, OPS, 'enviar', null, LLENA);
    await servicio.ejecutar(FECHA, OPS, 'devolver', 'Corrija.', APROBADOR);
    repo.candidatosDePersonalMinimo.mockResolvedValue([
      candidato('OCL-001-09-DIC-2026', 0),
    ]);

    const error = await fallo(
      servicio.ejecutar(FECHA, OPS, 'enviar', null, LLENA),
    );

    expect(error).toMatchObject({ code: 'OPERATIVO_SIN_PERSONAL' });
    expect(aprobaciones[0].estado).toBe('DEVUELTO');
  });

  it('otro departamento no lo exige ni consulta', async () => {
    const { servicio, repo } = armar();

    expect(
      (await servicio.vista(FECHA, RolDepartamental.DMIT_INSTRUCTOR))
        .sinPersonal,
    ).toBeNull();
    expect(repo.candidatosDePersonalMinimo).not.toHaveBeenCalled();
  });
});

/*
  MULTIROL (2026-11-18): ldelaguerra llena Unidad de Operativos e Instrucción. Cada departamento es
  una jornada aparte, con sus Aprobadores; basta con que apruebe uno y los demás se enteran.
*/
describe('AprobacionJornadaService · multirol y varios Aprobadores (2026-11-18)', () => {
  const DMIT = RolDepartamental.DMIT_INSTRUCTOR;
  const MULTIROL = usuario({
    usuarioId: 14,
    nombre: 'De La Guerra Portugal Lider Franklin',
    rol: OPS,
    roles: [OPS, DMIT],
  });
  const DANIELA = usuario({
    usuarioId: 8,
    nombre: 'Salazar Villavicencio Daniela Shantale',
    rol: RolDepartamental.APROBADOR_DMIT_INSTRUCCION,
    roles: [RolDepartamental.APROBADOR_DMIT_INSTRUCCION],
  });
  const APROBADORES_DMIT = [
    { id: 8, nombre: 'Salazar Villavicencio Daniela Shantale' },
    { id: 17, nombre: 'Aguilera Jarrin Rotsen Romina' },
  ];
  const ENLACE_DMIT =
    '/cuadro/jornada?fecha=2026-11-13&departamento=DMIT_INSTRUCTOR&historial=1';

  const conDos = () => {
    const armado = armar();
    armado.repo.departamentosConAprobador.mockResolvedValue(
      new Set([OPS, DMIT]),
    );
    armado.repo.aprobadoresDe.mockImplementation((d: RolDepartamental) =>
      Promise.resolve(
        d === DMIT ? APROBADORES_DMIT : [{ id: 50, nombre: 'Osorio Pablo' }],
      ),
    );
    armado.repo.aprobadoresPorDepartamento.mockResolvedValue(
      new Map([
        [OPS, [{ id: 50, nombre: 'Osorio Pablo' }]],
        [DMIT, APROBADORES_DMIT],
      ]),
    );
    return armado;
  };

  it('enviar Instrucción avisa solo a sus Aprobadores y no toca Operativos', async () => {
    const { servicio, notificar } = conDos();

    const vista = await servicio.ejecutar(
      FECHA,
      DMIT,
      'enviar',
      null,
      MULTIROL,
    );

    expect(vista.estado).toBe('EN_REVISION');
    expect(vista.aprobadores).toEqual([
      'Salazar Villavicencio Daniela Shantale',
      'Aguilera Jarrin Rotsen Romina',
    ]);
    expect(vista.enviadoEn).not.toBeNull();
    expect(ultimoAviso(notificar)).toMatchObject({
      para: [8, 17],
      texto: 'Instrucción envió la jornada',
      enlace: ENLACE_DMIT,
    });
    expect((await servicio.vista(FECHA, OPS)).estado).toBe('BORRADOR');
  });

  it('enviar un departamento que no llena es 403', async () => {
    const { servicio } = conDos();

    const error = await fallo(
      servicio.ejecutar(
        FECHA,
        RolDepartamental.DMIP_INSPECCIONES,
        'enviar',
        null,
        MULTIROL,
      ),
    );

    expect(error).toBeInstanceOf(AutorizacionError);
  });

  it('basta con que apruebe uno: el otro Aprobador ya no recibe la decisión (2026-11-23, D1)', async () => {
    const { servicio, notificar } = conDos();
    await servicio.ejecutar(FECHA, DMIT, 'enviar', null, MULTIROL);

    const vista = await servicio.ejecutar(
      FECHA,
      DMIT,
      'aprobar',
      null,
      DANIELA,
    );

    expect(vista.estado).toBe('APROBADO');
    // Quien llena y la Dirección; ni ella misma ni el otro Aprobador, a quien su envío le queda
    // «Resuelta» (panel compacto, D1).
    const aviso = ultimoAviso(notificar);
    expect(aviso.texto).toBe('Salazar aprobó la jornada');
    expect(aviso.para).toContain(90);
    expect(aviso.para).not.toContain(17);
    expect(aviso.para).not.toContain(8);
    expect(aviso.requiereAccionPara).toEqual([]);
  });

  it('devuelta: la vista dice quién la devolvió', async () => {
    const { servicio } = conDos();
    await servicio.ejecutar(FECHA, DMIT, 'enviar', null, MULTIROL);

    const vista = await servicio.ejecutar(
      FECHA,
      DMIT,
      'devolver',
      'Falta el punto',
      DANIELA,
    );

    expect(vista.devueltoPor).toBe('Salazar Villavicencio Daniela Shantale');
    expect(vista.enviadoEn).toBeNull();
  });

  it('las pestañas: estado, Aprobadores y quién actuó de cada departamento', async () => {
    const { servicio } = conDos();
    await servicio.ejecutar(FECHA, DMIT, 'enviar', null, MULTIROL);

    const resumenes = await servicio.resumenes(FECHA, [
      OPS,
      RolDepartamental.DMIP_INSPECCIONES,
      DMIT,
    ]);

    expect(resumenes).toEqual([
      expect.objectContaining({
        departamento: OPS,
        conAprobador: true,
        estado: 'BORRADOR',
        aprobadores: ['Osorio Pablo'],
      }),
      expect.objectContaining({
        departamento: RolDepartamental.DMIP_INSPECCIONES,
        conAprobador: false,
        estado: null,
        aprobadores: [],
      }),
      expect.objectContaining({
        departamento: DMIT,
        conAprobador: true,
        estado: 'EN_REVISION',
        aprobadores: [
          'Salazar Villavicencio Daniela Shantale',
          'Aguilera Jarrin Rotsen Romina',
        ],
      }),
    ]);
    expect(resumenes[2].enviadoEn).not.toBeNull();
  });
});

describe('AprobacionJornadaService · aprobación por persona: OCECU-001-20-NOV-2026 (2026-11-19)', () => {
  const DMIT = RolDepartamental.DMIT_INSTRUCTOR;
  const NAVARRETE = usuario({
    usuarioId: 5,
    nombre: 'Navarrete Jungal Franklin Fernando',
    rol: RolDepartamental.APROBADOR_DMIP_OPERATIVOS,
    roles: [RolDepartamental.APROBADOR_DMIP_OPERATIVOS],
  });
  const SALAZAR = usuario({
    usuarioId: 8,
    nombre: 'Salazar Villavicencio Daniela Shantale',
    rol: RolDepartamental.APROBADOR_DMIT_INSTRUCCION,
    roles: [RolDepartamental.APROBADOR_DMIT_INSTRUCCION],
  });
  const INSTRUCTOR = usuario({
    usuarioId: 30,
    nombre: 'Instructor',
    rol: DMIT,
    roles: [DMIT],
  });
  const CAMILA = 3380;
  const BOLANOS = 3390;

  /** El formulario 4 con OCECU-001: Camila (Instrucción) y Bolaños (Operativos). */
  const conOcecu = () => {
    const armado = armar();
    const { repo } = armado;
    repo.departamentosConAprobador.mockResolvedValue(new Set([OPS, DMIT]));
    repo.aprobadoresDe.mockImplementation((d: RolDepartamental) =>
      Promise.resolve(
        d === DMIT
          ? [{ id: 8, nombre: 'Salazar Villavicencio Daniela Shantale' }]
          : [{ id: 5, nombre: 'Navarrete Jungal Franklin Fernando' }],
      ),
    );
    repo.quienesLlenan.mockImplementation((d: RolDepartamental) =>
      Promise.resolve(
        d === DMIT
          ? [{ id: 30, nombre: 'Instructor' }]
          : [{ id: 10, nombre: 'Unidad' }],
      ),
    );
    const ocecu = operativoDePrueba(338, OPS, 154);
    ocecu.identificador = 'OCECU-001-20-NOV-2026';
    ocecu.formularioId = 4;
    ocecu.formulario = {
      numero: 4,
      nombre: 'PATRULLA ECU DIURNA',
      roles: [{ rol: OPS }, { rol: DMIT }],
    };
    ocecu.personal = [
      {
        ...ocecu.personal[0],
        id: CAMILA,
        funcionarioId: 154,
        departamento: DMIT,
        funcionario: {
          apellidos: 'AYALA GALÁRRAGA',
          nombres: 'CAMILA NICOLLE',
        },
      },
      {
        ...ocecu.personal[0],
        id: BOLANOS,
        funcionarioId: 162,
        departamento: OPS,
        funcionario: { apellidos: 'BOLANOS YUNDA', nombres: 'JHON JAIRO' },
      },
    ];
    repo.operativosDePrueba.length = 0;
    repo.operativosDePrueba.push(ocecu);
    return { ...armado, ocecu };
  };

  const enviarAmbas = async (servicio: AprobacionJornadaService) => {
    await servicio.ejecutar(FECHA, OPS, 'enviar', null, LLENA);
    await servicio.ejecutar(FECHA, DMIT, 'enviar', null, INSTRUCTOR);
  };

  it('Navarrete solo aprueba a Bolaños y Salazar solo a Camila (403 en el cruce)', async () => {
    const { servicio } = conOcecu();
    await enviarAmbas(servicio);

    expect(
      await fallo(
        servicio.ejecutar(FECHA, OPS, 'aprobar', null, NAVARRETE, [
          BOLANOS,
          CAMILA,
        ]),
      ),
    ).toBeInstanceOf(AutorizacionError);
    expect(
      await fallo(
        servicio.ejecutar(FECHA, DMIT, 'aprobar', null, SALAZAR, [BOLANOS]),
      ),
    ).toBeInstanceOf(AutorizacionError);
    // Salazar tampoco actúa sobre la jornada de Operativos.
    expect(
      await fallo(
        servicio.ejecutar(FECHA, OPS, 'aprobar', null, SALAZAR, [BOLANOS]),
      ),
    ).toBeInstanceOf(AutorizacionError);

    const vista = await servicio.vista(FECHA, DMIT);
    expect(vista.parte.asignaciones.map((a) => a.nombre)).toEqual([
      'AYALA GALÁRRAGA CAMILA NICOLLE',
    ]);
    expect(vista.parte.compartidos).toEqual([
      expect.objectContaining({
        operativoId: 338,
        identificador: 'OCECU-001-20-NOV-2026',
        identificadorCorto: 'OCECU-001',
        otros: [{ departamento: OPS, nombre: 'DMIP · Unidad de Operativos' }],
      }),
    ]);
    // El resultado simulado del modal (2026-11-19): si Salazar aprueba, parcial 1 de 2.
    const [compartido] = vista.parte.compartidos;
    expect(compartido.alAprobar).toMatchObject({
      estado: 'PARCIAL',
      texto: 'Aprobación parcial · 1 de 2',
      faltan: ['DMIP · Unidad de Operativos'],
    });
    expect(compartido.alDevolver.estado).not.toBe('PARCIAL');
    expect(vista.parte.operativos).toBe(1);
    expect(vista.parte.asignaciones[0]).toMatchObject({
      identificadorCorto: 'OCECU-001',
      formularioNumero: 4,
    });
  });

  it('una lista que ya no es la parte es 409 PARTE_CAMBIO', async () => {
    const { servicio } = conOcecu();
    await enviarAmbas(servicio);
    const error = await fallo(
      servicio.ejecutar(FECHA, DMIT, 'aprobar', null, SALAZAR, [CAMILA, 999]),
    );
    expect(error).toBeInstanceOf(ReglaNegocioError);
    expect((error as ReglaNegocioError).code).toBe('PARTE_CAMBIO');
  });

  it('aprobación parcial 1 de 2, luego «aprobado por todos» con su aviso', async () => {
    const { servicio, notificar, ocecu, repo } = conOcecu();
    await enviarAmbas(servicio);

    await servicio.ejecutar(FECHA, OPS, 'aprobar', null, NAVARRETE, [BOLANOS]);
    expect(
      ocecu.personal.map((a) => a.aprobacionParte?.estado ?? 'PENDIENTE'),
    ).toEqual(['PENDIENTE', 'APROBADA']);
    // Parcial (2026-11-19): a los Aprobadores del operativo y a la Dirección, sin quien aprobó, con
    // la clave que lo reemplazará; y el evento de «Sistema» en el historial.
    const parcial = ultimoAviso(notificar);
    expect(parcial).toMatchObject({
      texto: 'OCECU-001: Aprobación parcial · 1 de 2',
      detalle: 'Falta DMIT · Instrucción · jornada 13/11',
      tipo: 'PARCIAL',
    });
    expect(parcial.para).toEqual(expect.arrayContaining([8, 90]));
    expect(parcial.para).not.toContain(5);
    expect(parcial.para).not.toContain(30);
    expect(repo.registrarEventoSistema).toHaveBeenCalledWith(
      expect.any(Number),
      OPS,
      'APROBADO',
      'APROBACION_PARCIAL',
      'OCECU-001 · Aprobación parcial · 1 de 2',
    );

    await servicio.ejecutar(FECHA, DMIT, 'aprobar', null, SALAZAR, [CAMILA]);
    const todos = ultimoAviso(notificar);
    expect(todos).toMatchObject({
      texto: 'Operativo OCECU-001 aprobado por todos los departamentos',
      tipo: 'APROBADO',
      clave: parcial.clave,
    });
    // Aprobado por todos: también a quien llena (decisión D3).
    expect(todos.para).toEqual(expect.arrayContaining([5, 30, 10, 90]));
    expect(todos.para).not.toContain(8);
    expect(repo.registrarEventoSistema).toHaveBeenLastCalledWith(
      expect.any(Number),
      expect.any(String),
      expect.any(String),
      'APROBADO_POR_TODOS',
      'OCECU-001 aprobado por todos',
    );
  });

  it('devolver la parte de Instrucción no toca la de Operativos ya aprobada', async () => {
    const { servicio, notificar, ocecu } = conOcecu();
    await enviarAmbas(servicio);
    await servicio.ejecutar(FECHA, OPS, 'aprobar', null, NAVARRETE, [BOLANOS]);

    await servicio.ejecutar(
      FECHA,
      DMIT,
      'devolver',
      'Revise el turno',
      SALAZAR,
      [CAMILA],
    );

    expect(ocecu.personal.map((a) => a.aprobacionParte?.estado)).toEqual([
      'DEVUELTA',
      'APROBADA',
    ]);
    expect((await servicio.vista(FECHA, OPS)).estado).toBe('APROBADO');
    // El aviso va a quien llena Instrucción.
    expect(notificar).toHaveBeenCalledWith(
      expect.arrayContaining([30]),
      expect.objectContaining({
        texto: expect.stringContaining('devolvió la jornada') as unknown,
        enlace: expect.stringContaining(
          'departamento=DMIT_INSTRUCTOR',
        ) as unknown,
      }),
    );
  });

  it('editar los datos comunes vuelve a revisión la parte aprobada y avisa a su Aprobador', async () => {
    const { servicio, repo, notificar, ocecu } = conOcecu();
    await enviarAmbas(servicio);
    await servicio.ejecutar(FECHA, OPS, 'aprobar', null, NAVARRETE, [BOLANOS]);
    repo.cuadrosPorReconciliar.mockResolvedValue([{ id: 1, fecha: FECHA }]);

    ocecu.horaFin = '17:00';
    await servicio.reconciliarRecientes();

    expect((await servicio.vista(FECHA, OPS)).estado).toBe('EN_REVISION');
    expect(repo.volverARevision).toHaveBeenCalledWith(
      expect.anything(),
      expect.any(Number),
      OPS,
      'Vuelve a revisión: se editó OCECU-001-20-NOV-2026.',
    );
    expect(ultimoAviso(notificar)).toMatchObject({
      para: [5],
      texto: 'Se editó OCECU-001-20-NOV-2026: su parte vuelve a revisión',
      tipo: 'CAMBIO',
    });
  });

  it('editar solo el turno de Camila no reabre la parte de Operativos', async () => {
    const { servicio, repo, ocecu } = conOcecu();
    await enviarAmbas(servicio);
    await servicio.ejecutar(FECHA, OPS, 'aprobar', null, NAVARRETE, [BOLANOS]);
    repo.cuadrosPorReconciliar.mockResolvedValue([{ id: 1, fecha: FECHA }]);

    ocecu.personal[0].horaInicio = '09:00';
    ocecu.personal[0].horaFin = '16:00';
    await servicio.reconciliarRecientes();

    expect((await servicio.vista(FECHA, OPS)).estado).toBe('APROBADO');
    expect(repo.volverARevision).not.toHaveBeenCalled();
  });

  it('al enviar Instrucción, su Aprobador recibe el aviso aunque solo tenga aportes', async () => {
    const { servicio, notificar } = conOcecu();
    await servicio.ejecutar(FECHA, DMIT, 'enviar', null, INSTRUCTOR);
    expect(ultimoAviso(notificar)).toMatchObject({
      para: [8],
      texto: 'Instrucción envió la jornada',
    });
  });

  it('para firmar: Instrucción con solo aportes cuenta, y con su parte pendiente no se firma', async () => {
    const { servicio } = conOcecu();
    await enviarAmbas(servicio);
    await servicio.ejecutar(FECHA, OPS, 'aprobar', null, NAVARRETE, [BOLANOS]);

    expect(
      (await servicio.pendientesDeCierre(FECHA)).map((f) => f.departamento),
    ).toEqual([DMIT]);
  });

  it('Salazar no observa a Bolaños (403), sí a Camila', async () => {
    const { servicio } = conOcecu();
    await enviarAmbas(servicio);
    expect(
      await fallo(servicio.observar(FECHA, DMIT, 338, 'Revise', SALAZAR, 162)),
    ).toBeInstanceOf(AutorizacionError);
    const vista = await servicio.observar(
      FECHA,
      DMIT,
      338,
      'Revise el turno',
      SALAZAR,
      154,
    );
    expect(vista.observaciones).toHaveLength(1);
  });
});

/*
  ENTREGA UNIFICADA (2026-11-19): departamento sin Aprobador, Reabierta frente a Devuelta, el envío
  de cada observación, los editados desde la devolución y el motivo obligatorio.
*/
describe('AprobacionJornadaService · entrega unificada (2026-11-19)', () => {
  const DMIT = RolDepartamental.DMIT_INSTRUCTOR;
  const ISP = RolDepartamental.DMIP_INSPECCIONES;
  const SALAZAR = usuario({
    usuarioId: 8,
    nombre: 'Salazar Villavicencio Daniela Shantale',
    rol: RolDepartamental.APROBADOR_DMIT_INSTRUCCION,
    roles: [RolDepartamental.APROBADOR_DMIT_INSTRUCCION],
  });
  const INSTRUCTOR = usuario({
    usuarioId: 30,
    nombre: 'Instructor',
    rol: DMIT,
    roles: [DMIT],
  });

  /** INECU-001 (formulario 6): Escobar de Instrucción y dos de Inspecciones, que no tiene Aprobador. */
  const conInecu = () => {
    const armado = armar();
    const { repo } = armado;
    repo.departamentosConAprobador.mockResolvedValue(new Set([OPS, DMIT]));
    repo.aprobadoresDe.mockImplementation((d: RolDepartamental) =>
      Promise.resolve(d === DMIT ? [{ id: 8, nombre: 'Salazar' }] : []),
    );
    const inecu = operativoDePrueba(400, ISP, 1);
    inecu.identificador = 'INECU-001-20-NOV-2026';
    inecu.formularioId = 6;
    inecu.formulario = {
      numero: 6,
      nombre: 'PATRULLA ECU NOCTURNA',
      roles: [{ rol: ISP }, { rol: DMIT }],
    };
    inecu.personal = [
      { ...inecu.personal[0], id: 4001, funcionarioId: 1, departamento: DMIT },
      { ...inecu.personal[0], id: 4002, funcionarioId: 2, departamento: ISP },
      { ...inecu.personal[0], id: 4003, funcionarioId: 3, departamento: ISP },
    ];
    repo.operativosDePrueba.length = 0;
    repo.operativosDePrueba.push(inecu);
    return armado;
  };

  it('el departamento sin Aprobador no cuenta: INECU queda «Aprobado» cuando aprueba Instrucción', async () => {
    const { servicio, repo } = conInecu();
    await servicio.ejecutar(FECHA, DMIT, 'enviar', null, INSTRUCTOR);

    const vista = await servicio.vista(FECHA, DMIT);
    expect(vista.parte.asignaciones.map((a) => a.asignacionId)).toEqual([4001]);
    const [inecu] = vista.parte.compartidos;
    expect(inecu.actual).toMatchObject({ estado: 'EN_REVISION', total: 1 });
    expect(inecu.alAprobar).toMatchObject({
      estado: 'APROBADO',
      texto: 'Aprobado',
      faltan: [],
      noRequieren: ['DMIP · Inspecciones Técnicas y Generales'],
    });

    await servicio.ejecutar(FECHA, DMIT, 'aprobar', null, SALAZAR);
    expect(repo.registrarEventoSistema).toHaveBeenCalledWith(
      expect.any(Number),
      DMIT,
      'APROBADO',
      'APROBADO_POR_TODOS',
      'INECU-001 aprobado por todos',
    );
    // Para firmar, Inspecciones no bloquea (D2).
    expect(
      (await servicio.pendientesDeCierre(FECHA)).map((f) => f.departamento),
    ).not.toContain(ISP);
  });

  it('el reenvío lista solo el personal propio: N personas en M operativos', async () => {
    const { servicio } = conInecu();
    const vista = await servicio.vista(FECHA, DMIT);
    expect(vista.parte.asignaciones).toHaveLength(1);
    expect(vista.parte.operativos).toBe(1);
    expect(vista.parte.asignaciones[0]).toMatchObject({
      identificadorCorto: 'INECU-001',
      formularioNumero: 6,
      formularioNombre: 'PATRULLA ECU NOCTURNA',
    });
  });

  it('Devuelta conserva la observación general; Reabierta trae su propio motivo', async () => {
    const { servicio } = armar();
    await servicio.ejecutar(FECHA, OPS, 'enviar', null, LLENA);

    const devuelta = await servicio.ejecutar(
      FECHA,
      OPS,
      'devolver',
      'Revise el punto',
      APROBADOR,
    );
    expect(devuelta.situacion).toBe('DEVUELTA');
    expect(devuelta.motivo).toMatchObject({
      accion: 'DEVOLVER',
      texto: 'Revise el punto',
    });
    expect(devuelta.general?.texto).toBe('Revise el punto');

    await servicio.ejecutar(FECHA, OPS, 'enviar', null, LLENA);
    await servicio.ejecutar(FECHA, OPS, 'aprobar', null, APROBADOR);
    const reabierta = await servicio.ejecutar(
      FECHA,
      OPS,
      'reabrir',
      'Operativo de urgencia',
      APROBADOR,
    );
    expect(reabierta.situacion).toBe('REABIERTA');
    expect(reabierta.motivo?.accion).toBe('REABRIR');
    expect(reabierta.envios).toBe(2);

    const aprobada = await servicio.ejecutar(FECHA, OPS, 'enviar', null, LLENA);
    expect(aprobada.situacion).toBe('EN_REVISION');
    expect(aprobada.motivo).toBeNull();
  });

  it('devolver y reabrir sin motivo es 400, también con solo espacios', async () => {
    const { servicio } = armar();
    await servicio.ejecutar(FECHA, OPS, 'enviar', null, LLENA);
    expect(
      await fallo(servicio.ejecutar(FECHA, OPS, 'devolver', null, APROBADOR)),
    ).toBeInstanceOf(ValidacionError);

    await servicio.ejecutar(FECHA, OPS, 'aprobar', null, APROBADOR);
    const error = await fallo(
      servicio.ejecutar(FECHA, OPS, 'reabrir', '   ', APROBADOR),
    );
    expect(error).toBeInstanceOf(ValidacionError);
    expect((await servicio.vista(FECHA, OPS)).estado).toBe('APROBADO');
  });

  /*
    DEVOLVER CON OBSERVACIONES (2026-12-09): el motivo numerado va en el comentario y las alertas
    marcadas, con la observación general, para que el departamento las vea marcadas.
  */
  it('devolver guarda las alertas incluidas y la vista las devuelve en «general»', async () => {
    const { servicio, repo } = armar();
    await servicio.ejecutar(FECHA, OPS, 'enviar', null, LLENA);
    const alertas = [
      { tipo: 'sin-personal', operativos: ['OCF-001', 'OCL-001'] },
      { tipo: 'aporte-faltante', operativos: ['OCECU-001'] },
    ];

    const vista = await servicio.ejecutar(
      FECHA,
      OPS,
      'devolver',
      '1. Operativos sin personal (2): OCF-001, OCL-001.\n2. Falta el aporte.',
      APROBADOR,
      null,
      alertas,
    );

    expect(repo.transicionar).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.objectContaining({ alertasDevolucion: alertas }),
    );
    expect(vista.general?.texto).toContain('1. Operativos sin personal');
    expect(vista.general?.alertas).toEqual(alertas);
  });

  it('una devolución sin alertas responde «alertas: []»; aprobar o reabrir no las guardan', async () => {
    const { servicio, repo } = armar();
    await servicio.ejecutar(FECHA, OPS, 'enviar', null, LLENA);
    const devuelta = await servicio.ejecutar(
      FECHA,
      OPS,
      'devolver',
      'Corrija',
      APROBADOR,
    );
    expect(devuelta.general?.alertas).toEqual([]);

    await servicio.ejecutar(FECHA, OPS, 'enviar', null, LLENA);
    await servicio.ejecutar(FECHA, OPS, 'aprobar', null, APROBADOR, null, [
      { tipo: 'sin-personal', operativos: ['OCF-001'] },
    ]);
    expect(repo.transicionar).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.objectContaining({ alertasDevolucion: null }),
    );
  });

  it('leerAlertas descarta lo que no tiene la forma guardada', () => {
    expect(leerAlertas(null)).toEqual([]);
    expect(
      leerAlertas([
        { tipo: 'sin-personal', operativos: ['OCF-001', 3] },
        { tipo: 5, operativos: [] },
        'texto',
      ]),
    ).toEqual([{ tipo: 'sin-personal', operativos: ['OCF-001'] }]);
  });

  it('cada observación dice su envío, y la devuelta lista lo editado desde la devolución', async () => {
    const { servicio, repo } = armar();
    await servicio.ejecutar(FECHA, OPS, 'enviar', null, LLENA);
    await servicio.observar(FECHA, OPS, 101, 'El punto', APROBADOR);
    await servicio.ejecutar(FECHA, OPS, 'devolver', 'Corrija', APROBADOR);
    repo.editadosDesde.mockResolvedValue(new Set([101]));

    const vista = await servicio.vista(FECHA, OPS);
    expect(vista.envios).toBe(1);
    expect(vista.observaciones.map((o) => o.envio)).toEqual([1]);
    expect(vista.editados).toEqual([
      {
        operativoId: 101,
        identificador: 'OP-101',
        identificadorCorto: 'OP-101',
      },
    ]);
    expect(repo.editadosDesde).toHaveBeenLastCalledWith(
      expect.arrayContaining([101, 102]),
      expect.any(Date),
    );

    // En revisión no hay editados que mostrar.
    await servicio.resolver(vista.observaciones[0].id, LLENA);
    expect(
      (await servicio.ejecutar(FECHA, OPS, 'enviar', null, LLENA)).editados,
    ).toEqual([]);
  });
});

describe('AprobacionJornadaService · ciclo de vida de los avisos (2026-11-19)', () => {
  const CLAVE = 'jornada:2026-11-13:DMIP_OPERATIVOS';

  /** El orden de las llamadas: resolver va antes que el aviso nuevo. */
  const antes = (primero: jest.Mock, despues: jest.Mock): boolean =>
    primero.mock.invocationCallOrder[
      primero.mock.invocationCallOrder.length - 1
    ] <
    despues.mock.invocationCallOrder[
      despues.mock.invocationCallOrder.length - 1
    ];

  it('cada aviso de la jornada lleva la clave de jornada y departamento', async () => {
    const { servicio, notificar } = armar();
    await servicio.ejecutar(FECHA, OPS, 'enviar', null, LLENA);
    expect(ultimoAviso(notificar).clave).toBe(CLAVE);
    await servicio.ejecutar(
      FECHA,
      OPS,
      'devolver',
      'Falta conductor',
      APROBADOR,
    );
    expect(ultimoAviso(notificar).clave).toBe(CLAVE);
    expect(claveDeJornada(FECHA, OPS)).toBe(CLAVE);
  });

  it('aprobar resuelve el envío sin leer (también el del Aprobador que actuó) antes de avisar', async () => {
    const { servicio, notificar, resolverAvisos } = armar();
    await servicio.ejecutar(FECHA, OPS, 'enviar', null, LLENA);
    expect(resolverAvisos).toHaveBeenLastCalledWith(CLAVE, [
      'DEVUELTO',
      'REABIERTO',
    ]);
    resolverAvisos.mockClear();

    await servicio.ejecutar(FECHA, OPS, 'aprobar', null, APROBADOR);
    expect(resolverAvisos).toHaveBeenCalledTimes(1);
    expect(resolverAvisos).toHaveBeenCalledWith(CLAVE, ['ENVIO']);
    expect(antes(resolverAvisos, notificar)).toBe(true);
  });

  it('devolver resuelve el envío; reenviar resuelve la devuelta de quien llena', async () => {
    const { servicio, notificar, resolverAvisos } = armar();
    await servicio.ejecutar(FECHA, OPS, 'enviar', null, LLENA);
    resolverAvisos.mockClear();

    await servicio.ejecutar(
      FECHA,
      OPS,
      'devolver',
      'Falta conductor',
      APROBADOR,
    );
    expect(resolverAvisos).toHaveBeenCalledWith(CLAVE, ['ENVIO']);
    resolverAvisos.mockClear();

    await servicio.ejecutar(FECHA, OPS, 'enviar', 'Conductor agregado', LLENA);
    expect(resolverAvisos).toHaveBeenCalledWith(CLAVE, [
      'DEVUELTO',
      'REABIERTO',
    ]);
    expect(antes(resolverAvisos, notificar)).toBe(true);
    expect(ultimoAviso(notificar)).toMatchObject({
      texto: 'Operativos reenvió la jornada · envío 2',
      detalle:
        'DMIP · Unidad de Operativos · jornada 13/11 · «Conductor agregado»',
      tipo: 'ENVIO',
    });
  });

  it('retirar resuelve el envío y el retiro nace resuelto: nunca suma a la campana', async () => {
    const { servicio, notificar, resolverAvisos } = armar();
    await servicio.ejecutar(FECHA, OPS, 'enviar', null, LLENA);
    resolverAvisos.mockClear();

    await servicio.ejecutar(FECHA, OPS, 'retirar', null, LLENA);
    expect(resolverAvisos).toHaveBeenCalledWith(CLAVE, ['ENVIO']);
    expect(antes(resolverAvisos, notificar)).toBe(true);
    expect(ultimoAviso(notificar)).toMatchObject({
      texto: 'Operativos retiró el envío',
      tipo: 'RETIRO',
      clave: CLAVE,
      cerradaCon: 'RESUELTA',
    });
  });

  it('el envío después de un retiro dice su número: «reenvió la jornada · envío 2»', async () => {
    const { servicio, notificar } = armar();
    await servicio.ejecutar(FECHA, OPS, 'enviar', null, LLENA);
    expect(ultimoAviso(notificar).texto).toBe('Operativos envió la jornada');
    await servicio.ejecutar(FECHA, OPS, 'retirar', null, LLENA);
    await servicio.ejecutar(FECHA, OPS, 'enviar', null, LLENA);
    expect(ultimoAviso(notificar)).toMatchObject({
      texto: 'Operativos reenvió la jornada · envío 2',
      cerradaCon: null,
    });
  });

  it('«Requiere su atención»: el envío al Aprobador; la devolución a quien llena, no a la Dirección (2026-11-23)', async () => {
    const { servicio, notificar } = armar();
    await servicio.ejecutar(FECHA, OPS, 'enviar', null, LLENA);
    expect(ultimoAviso(notificar)).toMatchObject({
      para: [50],
      requiereAccionPara: [50],
    });

    await servicio.ejecutar(
      FECHA,
      OPS,
      'devolver',
      'Falta conductor',
      APROBADOR,
    );
    const devuelta = ultimoAviso(notificar);
    // Quien llena y la Dirección; el propio Aprobador no.
    expect([...devuelta.para].sort()).toEqual([10, 11, 90]);
    expect(devuelta.requiereAccionPara).toEqual([10, 11]);
  });

  it('el retiro no pide acción a nadie', async () => {
    const { servicio, notificar } = armar();
    await servicio.ejecutar(FECHA, OPS, 'enviar', null, LLENA);
    await servicio.ejecutar(FECHA, OPS, 'retirar', null, LLENA);
    expect(ultimoAviso(notificar).requiereAccionPara).toEqual([]);
  });

  it('los avisos de la jornada no dejan obsoleto el envío del Aprobador que actuó', async () => {
    const { servicio, notificar } = armar();
    await servicio.ejecutar(FECHA, OPS, 'enviar', null, LLENA);
    await servicio.ejecutar(FECHA, OPS, 'aprobar', null, APROBADOR);
    const aviso = ultimoAviso(notificar) as { obsoletarDelActor?: boolean };
    expect(aviso.obsoletarDelActor).toBeFalsy();
  });

  it('títulos cortos: el sujeto del departamento o el primer apellido', () => {
    expect(
      textoAvisoAprobador('ENVIAR', RolDepartamental.DMIT_INSTRUCTOR),
    ).toBe('Instrucción envió la jornada');
    expect(
      textoAvisoAprobador('REENVIAR', RolDepartamental.DMIT_INSTRUCTOR, 2),
    ).toBe('Instrucción reenvió la jornada · envío 2');
    expect(
      textoAvisoAprobador('ENVIAR', RolDepartamental.DMIT_INSTRUCTOR, 3),
    ).toBe('Instrucción reenvió la jornada · envío 3');
    expect(
      textoAvisoAprobador('RETIRAR', RolDepartamental.DMIT_INSTRUCTOR),
    ).toBe('Instrucción retiró el envío');
    expect(
      textoAvisoDecision('REABRIR', 'Salazar Villavicencio Daniela Shantale'),
    ).toBe('Salazar reabrió la jornada');
    expect(primerApellido('De La Guerra Portugal Lider Franklin')).toBe(
      'De La Guerra',
    );
    expect(primerApellido('del Pozo Andrade Ana')).toBe('del Pozo');
    expect(primerApellido('  Navarrete  Jungal Franklin ')).toBe('Navarrete');
    expect(primerApellido('')).toBe('Alguien');
  });

  it('el detalle nunca dice «0 observaciones»: el motivo, o la cantidad si es mayor que 0', () => {
    const base = 'DMIP · Unidad de Operativos · jornada 13/11';
    expect(detalleDeAviso(FECHA, OPS, null, 0)).toBe(base);
    expect(detalleDeAviso(FECHA, OPS, null, 0)).not.toMatch(/observaci/);
    expect(detalleDeAviso(FECHA, OPS, null, 1)).toBe(`${base} · 1 observación`);
    expect(detalleDeAviso(FECHA, OPS, null, 3)).toBe(
      `${base} · 3 observaciones`,
    );
    expect(detalleDeAviso(FECHA, OPS, 'Revisar', 3)).toBe(
      `${base} · «Revisar»`,
    );
  });
});
