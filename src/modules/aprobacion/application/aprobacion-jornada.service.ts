/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Aprobación de la Jornada del Día
 * Archivo: aprobacion-jornada.service.ts
 * Responsabilidad: El flujo de aprobación por cuadro y departamento: estado, acciones,
 *   observaciones, historial, avisos de la campana y el bloqueo de las escrituras.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-12
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 * SOLO LOS DEPARTAMENTOS CON UN APROBADOR ESTÁN SUJETOS AL FLUJO (decisión del 2026-11-12).
 * Hoy, la Unidad de Operativos (Pablo Osorio). Los demás siguen como antes: ni barra de estado,
 * ni bloqueo, ni cuentan como pendientes al cerrar el cuadro. Dar de alta un Aprobador para otro
 * departamento lo incorpora sin desplegar.
 *
 * QUIÉN ACTÚA SE DECIDE POR ROL Y DEPARTAMENTO, NUNCA POR LO QUE MANDE LA PANTALLA:
 *   · enviar y retirar: quien tiene el rol del departamento;
 *   · aprobar, devolver y reabrir: el APROBADOR de ESE departamento (`rolAprobadorDe`).
 *
 * REABRIR (2026-11-18): el Aprobador reabre una jornada APROBADA para agregar operativos de
 * urgencia. Queda DEVUELTA con el motivo como observación general: se edita aunque la ventana
 * haya cerrado (`ventanaPorDevolucion`), se reenvía y se aprueba de nuevo. No exige ventana ni
 * separación de funciones: no da la jornada por buena.
 * Otro es un 403; la acción que el estado no admite, un 409 (`politica-aprobacion.ts`).
 *
 * APROBACIÓN POR PERSONA (2026-11-19): en los formularios compartidos (4 y 6) cada asignación es
 * del departamento del área de la persona (`atribucion.ts`). Aprobar o devolver guarda la parte de
 * cada asignación del departamento (`t_jornada_aprobacion_asignacion`) con la huella de lo aprobado
 * (`huella-parte.ts`); una edición posterior la vuelve pendiente y `reconciliar` devuelve a
 * EN_REVISION la jornada aprobada que quedó con personal sin aprobar. Actuar sobre personal de otro
 * departamento es 403; aprobar con una lista que ya no es la parte, 409 `PARTE_CAMBIO`.
 *
 * CADA TRANSICIÓN DEJA TRES HUELLAS en la misma transacción: el estado, el evento del historial
 * (autor, rol, departamento, comentario) y la fila de `t_auditoria`. Los avisos de la campana van
 * DESPUÉS de confirmar: un aviso que falla no deshace una aprobación.
 * ═══════════════════════════════════════════════════════════════════════════════
 */

import { Injectable } from '@nestjs/common';
import {
  AccionAuditoria,
  EstadoAprobacion,
  RolDepartamental,
  type JornadaObservacion,
} from '@prisma/client';

import type { UsuarioAutenticado } from '../../../common/auth/interfaces/usuario-autenticado.interface';
import { AuditoriaService } from '../../../common/auditoria/auditoria.service';
import { obtenerContexto } from '../../../common/contexto/contexto-peticion';
import { CODIGOS_ERROR } from '../../../common/errors/codigos-error';
import {
  AutorizacionError,
  RecursoNoEncontradoError,
  ReglaNegocioError,
  ValidacionError,
  JornadaCerradaError,
  VentanaCerradaError,
} from '../../../common/errors/errores-dominio';
import { LoggerService } from '../../../common/logger/logger.service';
import {
  DEPARTAMENTOS_QUE_LLENAN,
  departamentosQueAprueba,
  NOMBRE_ROL,
  rolAprobadorDe,
  SUJETO_DEPARTAMENTO,
} from '../../../common/roles/catalogo-roles';
import { marcaDeTiempo } from '../../../common/utilidades/marca-tiempo';
import { VentanaJornadaService } from '../../../common/auth/application/ventana-jornada.service';
import { NotificacionesService } from '../../campana/application/notificaciones.service';
import { faltantesDeAporte } from '../../cuadro-diario/domain/aporte-compartido';
import { departamentosDelOperativo } from '../domain/atribucion';
import {
  aprobacionCompartida,
  aprobacionDeOperativo,
  contextoDe,
  estaCompleto,
  SIN_CONTEXTO,
  type AprobacionOperativo,
  type ContextoAprobacion,
  type EstadoPersona,
} from '../domain/estado-compartido';
import { partesDe, type ParteCalculada } from '../domain/partes-vigentes';
import {
  aporteFaltanteDe,
  motivoNoAprobarPorAporte,
  type AporteFaltanteVista,
} from '../domain/aporte-faltante';
import {
  DEPARTAMENTOS_CON_PERSONAL_MINIMO,
  motivoNoAprobarSinPersonal,
  motivoNoEnviarSinPersonal,
  sinPersonalDe,
  type SinPersonalVista,
} from '../domain/personal-minimo';
import {
  errorDeBloqueo,
  motivoDeBloqueo,
  NOMBRE_ESTADO_APROBACION,
  PAPEL_DE,
  transicion,
  type AccionPedida,
} from '../domain/politica-aprobacion';
import {
  AprobacionRepository,
  type AprobacionConObservaciones,
  type OperativoConPartes,
  type ParteAGuardar,
} from '../infrastructure/aprobacion.repository';

/** Una observación del Aprobador, lista para la pantalla. */
/**
 * Una alerta del panel incluida al devolver (2026-12-09): el tipo de la lista de la pantalla
 * («sin-personal», «aporte-faltante»…) y los operativos que afecta.
 */
export interface AlertaDevolucion {
  tipo: string;
  operativos: string[];
}

/** Lo guardado en `jobs_alertas`, validado al leer: lo que no tenga la forma se descarta. */
export const leerAlertas = (guardado: unknown): AlertaDevolucion[] =>
  Array.isArray(guardado)
    ? guardado.flatMap((alerta: unknown) => {
        if (!alerta || typeof alerta !== 'object') return [];
        const { tipo, operativos } = alerta as Record<string, unknown>;
        if (typeof tipo !== 'string' || !Array.isArray(operativos)) return [];
        return [
          {
            tipo,
            operativos: operativos.filter(
              (o): o is string => typeof o === 'string',
            ),
          },
        ];
      })
    : [];

export interface ObservacionVista {
  id: number;
  /** `null` en la observación general (la de «Devolver»). */
  operativoId: number | null;
  /** La persona observada en un operativo compartido (2026-11-19); `null`: el operativo entero. */
  funcionarioId: number | null;
  texto: string;
  autor: string;
  creadaEn: string;
  resuelta: boolean;
  /**
   * El envío en cuya revisión se escribió (2026-11-19): 1, 2… La pantalla pliega las resueltas de
   * envíos anteriores en «💬 N resuelta(s) (envío K)».
   */
  envio: number;
}

/**
 * La situación que lee la pantalla (2026-11-19). REABIERTA es un DEVUELTO cuyo último evento fue
 * REABRIR: en la base son el mismo estado (la jornada vuelve a editarse y se reenvía).
 */
export type Situacion =
  | 'BORRADOR'
  | 'EN_REVISION'
  | 'DEVUELTA'
  | 'REABIERTA'
  | 'APROBADA';

const NOMBRE_SITUACION: Record<Situacion, string> = {
  BORRADOR: 'Borrador',
  EN_REVISION: 'En revisión',
  DEVUELTA: 'Devuelta',
  REABIERTA: 'Reabierta',
  APROBADA: 'Aprobada',
};

/** El motivo de la última devolución o reapertura, mientras la jornada está DEVUELTA. */
export interface MotivoVista {
  accion: 'DEVOLVER' | 'REABRIR';
  autor: string;
  texto: string;
  momento: string;
}

/** Un operativo editado desde la última devolución o reapertura (el chip «editado»). */
export interface EditadoVista {
  operativoId: number;
  identificador: string;
  /** «INECU-001 +2» cuando el registro agrupa varios Ids. */
  identificadorCorto: string;
}

/** El estado de la jornada de un departamento, como lo pinta la barra de la pantalla. */
export interface EstadoAprobacionVista {
  departamento: RolDepartamental;
  departamentoNombre: string;
  estado: EstadoAprobacion;
  estadoNombre: string;
  /** Los Aprobadores del departamento (el destinatario del envío). */
  aprobadores: string[];
  aprobadoPor: string | null;
  aprobadoEn: string | null;
  /** Cuándo se envió (o reenvió) por última vez; solo EN_REVISION (2026-11-18). */
  enviadoEn: string | null;
  /** Quién la devolvió o la reabrió; solo DEVUELTO (2026-11-18). */
  devueltoPor: string | null;
  /** La observación general de la última devolución; solo mientras está DEVUELTO. */
  general: (ObservacionVista & { alertas: AlertaDevolucion[] }) | null;
  /** Las observaciones por operativo, abiertas y resueltas. */
  observaciones: ObservacionVista[];
  /** Cuántas observaciones por operativo siguen abiertas. */
  abiertas: number;
  /** Por qué no se puede editar, o `null` si se puede. */
  motivoBloqueo: string | null;
  /**
   * Aportes de formulario compartido que faltan en la jornada del departamento (2026-11-16), o
   * `null`. Con él no se aprueba: se devuelve con su `texto` como observación.
   */
  aporteFaltante: AporteFaltanteVista | null;
  /**
   * PERSONAL MÍNIMO (2026-12-08): los operativos de los formularios del departamento sin ninguna
   * persona, o `null`. Hoy solo la Unidad de Operativos (`personal-minimo.ts`). Con él no se aprueba.
   */
  sinPersonal: SinPersonalVista | null;
  /**
   * APROBACIÓN POR PERSONA (2026-11-19): el personal del departamento en la fecha (lo que aprueba o
   * devuelve) y los operativos que comparte con otros departamentos. Es la lista del modal.
   */
  parte: ParteDelDepartamento;
  /** ENTREGA UNIFICADA (2026-11-19): Reabierta se distingue de Devuelta. */
  situacion: Situacion;
  situacionNombre: string;
  /** El motivo de la última devolución o reapertura; solo en DEVUELTO. */
  motivo: MotivoVista | null;
  /** Cuántas veces se envió o reenvió (0: nunca). */
  envios: number;
  /** Los operativos editados desde la última devolución o reapertura; solo en DEVUELTO. */
  editados: EditadoVista[];
}

/** Una persona de la parte del departamento, como la lista el modal. */
export interface PersonaDeLaParte {
  asignacionId: number;
  operativoId: number;
  identificador: string;
  /** «INECU-001 +2» (2026-11-19). */
  identificadorCorto: string;
  formularioNumero: number;
  formularioNombre: string;
  funcionarioId: number;
  nombre: string;
  estado: EstadoPersona;
}

/** Un operativo compartido con otros departamentos: «el personal de … lo aprueba su departamento». */
export interface CompartidoDeLaParte {
  operativoId: number;
  identificador: string;
  identificadorCorto: string;
  otros: { departamento: RolDepartamental; nombre: string }[];
  /** El estado de hoy y el simulado si este departamento aprueba, o si devuelve o reabre. */
  actual: AprobacionOperativo;
  alAprobar: AprobacionOperativo;
  alDevolver: AprobacionOperativo;
}

export interface ParteDelDepartamento {
  asignaciones: PersonaDeLaParte[];
  compartidos: CompartidoDeLaParte[];
  /** Cuántos registros tienen personal del departamento: la M de «N personas en M operativos». */
  operativos: number;
}

/** El cuadro con sus operativos y la parte calculada de cada asignación. */
interface CuadroCalculado {
  operativos: OperativoConPartes[];
  partes: Map<number, ParteCalculada>;
}

/** Un evento del historial: envíos, retiros, devoluciones y aprobaciones. */
export interface EventoHistorial {
  accion: string;
  /** El icono del Historial (2026-11-19). */
  tipo: TipoEvento;
  titulo: string;
  autor: string;
  rol: string;
  departamentoNombre: string;
  momento: string;
  comentario: string | null;
  /** El número del envío, en ENVIAR y REENVIAR. */
  envio: number | null;
}

export type TipoEvento =
  | 'envio'
  | 'aprobado'
  | 'devuelto'
  | 'reabierto'
  | 'parcial'
  | 'retiro'
  | 'cambio';

const TIPO_EVENTO: Record<string, TipoEvento> = {
  ENVIAR: 'envio',
  REENVIAR: 'envio',
  RETIRAR: 'retiro',
  APROBAR: 'aprobado',
  DEVOLVER: 'devuelto',
  REABRIR: 'reabierto',
  CAMBIO_POSTERIOR: 'cambio',
  APROBACION_PARCIAL: 'parcial',
  APROBADO_POR_TODOS: 'aprobado',
};

const EVENTOS_DE_SISTEMA = new Set([
  'APROBACION_PARCIAL',
  'APROBADO_POR_TODOS',
]);

/** El estado de un departamento en un cuadro, para la Matriz, el cierre y el Excel. */
export interface EstadoDepartamento {
  departamento: RolDepartamental;
  departamentoNombre: string;
  estado: EstadoAprobacion;
  aprobadoPor: string | null;
  aprobadoEn: string | null;
  /** «Aprobado por Pablo Osorio · 09:40», «En revisión», «Devuelto», «Borrador». */
  texto: string;
}

/**
 * Una pestaña de la Jornada (2026-11-18): un departamento que el usuario llena o aprueba, con el
 * estado de su jornada en esa fecha. Sin Aprobador, `estado` es `null` y no hay flujo.
 */
export interface ResumenDepartamentoJornada {
  departamento: RolDepartamental;
  departamentoNombre: string;
  conAprobador: boolean;
  estado: EstadoAprobacion | null;
  estadoNombre: string | null;
  /** Reabierta o Devuelta (2026-11-19); `null` sin Aprobador. */
  situacion: Situacion | null;
  aprobadores: string[];
  enviadoEn: string | null;
  aprobadoPor: string | null;
  aprobadoEn: string | null;
  devueltoPor: string | null;
}

interface EventoLeido {
  accion: string;
  momento: Date;
  usuarioNombre: string;
  comentario: string | null;
}

/**
 * Cuándo se envió, quién devolvió o reabrió, la situación y el motivo, según el estado (los
 * eventos llegan del más reciente).
 */
function marcasDeEventos(
  estado: EstadoAprobacion,
  eventos: readonly EventoLeido[],
): {
  enviadoEn: string | null;
  devueltoPor: string | null;
  situacion: Situacion;
  situacionNombre: string;
  motivo: MotivoVista | null;
} {
  const envio = eventos.find(
    (e) => e.accion === 'ENVIAR' || e.accion === 'REENVIAR',
  );
  const devolucion = eventos.find(
    (e) => e.accion === 'DEVOLVER' || e.accion === 'REABRIR',
  );
  const devuelto = estado === EstadoAprobacion.DEVUELTO && devolucion;
  const situacion: Situacion = devuelto
    ? devolucion.accion === 'REABRIR'
      ? 'REABIERTA'
      : 'DEVUELTA'
    : estado === EstadoAprobacion.APROBADO
      ? 'APROBADA'
      : estado === EstadoAprobacion.DEVUELTO
        ? 'DEVUELTA'
        : estado;
  return {
    enviadoEn:
      estado === EstadoAprobacion.EN_REVISION && envio
        ? envio.momento.toISOString()
        : null,
    devueltoPor: devuelto ? devolucion.usuarioNombre : null,
    situacion,
    situacionNombre: NOMBRE_SITUACION[situacion],
    motivo: devuelto
      ? {
          accion: devolucion.accion as 'DEVOLVER' | 'REABRIR',
          autor: devolucion.usuarioNombre,
          texto: devolucion.comentario ?? '',
          momento: devolucion.momento.toISOString(),
        }
      : null,
  };
}

/** Los momentos de los envíos y reenvíos, del primero al último. */
function momentosDeEnvio(eventos: readonly EventoLeido[]): Date[] {
  return eventos
    .filter((e) => e.accion === 'ENVIAR' || e.accion === 'REENVIAR')
    .map((e) => e.momento)
    .sort((a, b) => a.getTime() - b.getTime());
}

/** El número del envío vigente en `instante`: cuántos envíos hubo hasta entonces. */
function envioEn(envios: readonly Date[], instante: Date): number {
  return envios.filter((m) => m.getTime() <= instante.getTime()).length;
}

/** «INECU-001-20-NOV-2026» → «INECU-001». */
function corto(identificador: string): string {
  return identificador.split('-').slice(0, 2).join('-');
}

/** «INECU-001 +2» cuando el registro agrupa varios Ids; si no, el Id corto. */
function identificadorCorto(registro: {
  operativos: readonly { identificador: string }[];
}): string {
  const [primero, ...resto] = registro.operativos;
  return `${corto(primero?.identificador ?? '')}${resto.length > 0 ? ` +${resto.length}` : ''}`;
}

/** «20/11», para el detalle de los avisos. */
const diaCorto = (fecha: Date): string => {
  const iso = fecha.toISOString().slice(0, 10);
  return `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
};

/** Partículas que forman parte del primer apellido: «De La Guerra», «Del Pozo», «San Martín». */
const PARTICULAS = new Set([
  'de',
  'del',
  'la',
  'las',
  'los',
  'y',
  'san',
  'santa',
  'da',
  'di',
  'van',
  'von',
]);

const TITULO_EVENTO: Record<string, string> = {
  ENVIAR: 'Enviada a aprobación',
  REENVIAR: 'Reenviada a aprobación',
  RETIRAR: 'Envío retirado',
  APROBAR: 'Aprobada',
  DEVOLVER: 'Devuelta con observaciones',
  REABRIR: 'Reabierta para correcciones',
  CAMBIO_POSTERIOR: 'Vuelve a revisión por una edición',
  APROBACION_PARCIAL: 'Aprobación parcial',
  APROBADO_POR_TODOS: 'Aprobado por todos',
};

const ENLACE_JORNADA = '/cuadro/jornada';

/** `2026-11-13` → «13/11/2026». */
const fechaCorta = (fecha: Date): string => {
  const iso = fecha.toISOString().slice(0, 10);
  return `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
};

/** La hora de Quito, «09:40». */
const horaQuito = (instante: Date): string =>
  marcaDeTiempo(instante).slice(11, 16);

@Injectable()
export class AprobacionJornadaService {
  constructor(
    private readonly repositorio: AprobacionRepository,
    private readonly ventanaJornada: VentanaJornadaService,
    private readonly notificaciones: NotificacionesService,
    private readonly auditoria: AuditoriaService,
    private readonly logger: LoggerService,
  ) {}

  /** ¿El departamento está sujeto al flujo? Solo si tiene un Aprobador activo. */
  async enAlcance(departamento: RolDepartamental): Promise<boolean> {
    return (await this.repositorio.departamentosConAprobador()).has(
      departamento,
    );
  }

  /** Los departamentos sujetos al flujo: los que tienen al menos un Aprobador activo. */
  async alcance(): Promise<Set<RolDepartamental>> {
    return this.repositorio.departamentosConAprobador();
  }

  /**
   * Las pestañas de la Jornada (2026-11-18): cada departamento con el estado de su jornada en esa
   * fecha, a quién se envía y quién actuó. Cuatro consultas para todos, no una por departamento.
   */
  async resumenes(
    fecha: Date,
    departamentos: readonly RolDepartamental[],
  ): Promise<ResumenDepartamentoJornada[]> {
    if (departamentos.length === 0) return [];
    const [cuadro, aprobadores] = await Promise.all([
      this.repositorio.cuadroPorFecha(fecha),
      this.repositorio.aprobadoresPorDepartamento(),
    ]);
    const filas = cuadro ? await this.repositorio.delCuadro(cuadro.id) : [];
    const [eventos, nombres] = await Promise.all([
      this.repositorio.ultimosEventos(filas.map((fila) => fila.id)),
      this.repositorio.nombres(
        filas
          .map((fila) => fila.aprobadoPor)
          .filter((id): id is number => id !== null),
      ),
    ]);

    return departamentos.map((departamento) => {
      const suyos = aprobadores.get(departamento) ?? [];
      const base = {
        departamento,
        departamentoNombre: NOMBRE_ROL[departamento],
        aprobadores: suyos.map((a) => a.nombre),
      };
      if (suyos.length === 0) {
        return {
          ...base,
          conAprobador: false,
          estado: null,
          estadoNombre: null,
          situacion: null,
          enviadoEn: null,
          aprobadoPor: null,
          aprobadoEn: null,
          devueltoPor: null,
        };
      }
      const fila = filas.find((f) => f.departamento === departamento);
      const estado = fila?.estado ?? EstadoAprobacion.BORRADOR;
      const { enviadoEn, devueltoPor, situacion } = marcasDeEventos(
        estado,
        fila ? eventos.filter((e) => e.aprobacionId === fila.id) : [],
      );
      return {
        ...base,
        conAprobador: true,
        estado,
        estadoNombre: NOMBRE_ESTADO_APROBACION[estado],
        situacion,
        enviadoEn,
        devueltoPor,
        aprobadoPor: fila?.aprobadoPor
          ? (nombres.get(fila.aprobadoPor) ?? null)
          : null,
        aprobadoEn: fila?.aprobadoEn?.toISOString() ?? null,
      };
    });
  }

  /**
   * El departamento cuya jornada ve este usuario en la barra. Desde el 2026-11-13 quien aprueba
   * dos departamentos elige cuál (`pedido`, el `?departamento=` de la pantalla); sin pedirlo, el
   * primero que aprueba y, si no aprueba ninguno, el primero de sus roles sujeto al flujo. Un
   * `pedido` que no aprueba ni llena no cuenta. `null` si ninguno está sujeto al flujo.
   */
  async departamentoDe(
    usuario: Pick<UsuarioAutenticado, 'roles'>,
    pedido?: RolDepartamental | null,
  ): Promise<RolDepartamental | null> {
    const alcance = await this.repositorio.departamentosConAprobador();
    const aprueba = departamentosQueAprueba(usuario.roles);
    if (
      pedido &&
      alcance.has(pedido) &&
      (aprueba.includes(pedido) || usuario.roles.includes(pedido))
    ) {
      return pedido;
    }
    return (
      aprueba.find((departamento) => alcance.has(departamento)) ??
      usuario.roles.find((rol) => alcance.has(rol)) ??
      null
    );
  }

  /**
   * Los departamentos sujetos al flujo entre los que este usuario elige en la Jornada: los que
   * aprueba y, después, los que llena (2026-11-13). Con más de uno la pantalla ofrece el selector.
   */
  async departamentosElegibles(
    usuario: Pick<UsuarioAutenticado, 'roles'>,
  ): Promise<RolDepartamental[]> {
    const alcance = await this.repositorio.departamentosConAprobador();
    return [
      ...new Set([...departamentosQueAprueba(usuario.roles), ...usuario.roles]),
    ].filter((departamento) => alcance.has(departamento));
  }

  /** El estado de la jornada del departamento para la barra de la pantalla. */
  async vista(
    fecha: Date,
    departamento: RolDepartamental,
  ): Promise<EstadoAprobacionVista> {
    const cuadro = await this.repositorio.cuadroPorFecha(fecha);
    const [
      aprobacion,
      aprobadores,
      aporteFaltante,
      calculado,
      contexto,
      sinPersonal,
    ] = await Promise.all([
      cuadro ? this.repositorio.obtener(cuadro.id, departamento) : null,
      this.repositorio.aprobadoresDe(departamento),
      cuadro ? this.aporteFaltante(cuadro.id, departamento) : null,
      cuadro ? this.calcularCuadro(cuadro.id) : null,
      this.contextoDelCuadro(fecha),
      cuadro ? this.sinPersonal(cuadro.id, departamento) : null,
    ]);
    const eventos = aprobacion
      ? await this.repositorio.eventos(aprobacion.id)
      : [];
    const envios = momentosDeEnvio(eventos);
    const marcas = marcasDeEventos(
      aprobacion?.estado ?? EstadoAprobacion.BORRADOR,
      eventos,
    );
    return {
      ...(await this.componerVista(
        departamento,
        aprobacion,
        aprobadores,
        aporteFaltante,
        envios,
      )),
      sinPersonal,
      parte: calculado
        ? parteDe(calculado, departamento, contexto)
        : { asignaciones: [], compartidos: [], operativos: 0 },
      ...marcas,
      envios: envios.length,
      editados:
        calculado && marcas.motivo
          ? await this.editadosDesde(
              calculado,
              departamento,
              new Date(marcas.motivo.momento),
            )
          : [],
    };
  }

  /**
   * Quién tiene Aprobador y el estado de la jornada de cada uno en el cuadro (2026-11-19): lo que
   * necesita el estado de cada registro (`estado-compartido.ts`).
   */
  async contextoDelCuadro(fecha: Date): Promise<ContextoAprobacion> {
    return contextoDe(await this.estadosDelCuadro(fecha));
  }

  /** Enviar, retirar, aprobar o devolver. Devuelve la vista ya actualizada. */
  async ejecutar(
    fecha: Date,
    departamento: RolDepartamental,
    accion: AccionPedida,
    comentario: string | null,
    usuario: UsuarioAutenticado,
    asignacionIds: readonly number[] | null = null,
    /** Las alertas del panel incluidas al devolver (2026-12-09); en las demás acciones se ignoran. */
    alertas: readonly AlertaDevolucion[] | null = null,
  ): Promise<EstadoAprobacionVista> {
    const rol = this.exigirPapel(usuario, departamento, accion);
    await this.exigirAlcance(departamento);
    const cuadro = await this.exigirCuadro(fecha);

    // Una edición posterior pudo dejar personal sin aprobar: la jornada aprobada vuelve a revisión
    // antes de decidir qué admite (2026-11-19).
    await this.reconciliarCuadro(cuadro.id, fecha);
    const calculado = await this.calcularCuadro(cuadro.id);
    const parte = parteDe(calculado, departamento);
    if ((accion === 'aprobar' || accion === 'devolver') && asignacionIds) {
      exigirLaParte(asignacionIds, parte, calculado, departamento, accion);
    }
    const compartidosAntes = estadosCompartidos(
      calculado,
      await this.contextoDelCuadro(fecha),
    );

    const actual = await this.repositorio.obtener(cuadro.id, departamento);
    const anterior = actual?.estado ?? EstadoAprobacion.BORRADOR;
    const abiertas = abiertasPorOperativo(actual);
    const texto = comentario?.trim() || null;
    const paso = transicion(anterior, accion, { comentario: texto, abiertas });

    // APORTE COMPARTIDO (2026-11-16): con aportes pendientes no se aprueba lo que la Dirección no
    // podrá firmar. La jornada se devuelve con la observación (`aporte-faltante.ts`).
    if (accion === 'aprobar') {
      const aviso = await this.aporteFaltante(cuadro.id, departamento);
      if (aviso) {
        throw new ReglaNegocioError(
          CODIGOS_ERROR.APORTE_COMPARTIDO_PENDIENTE,
          motivoNoAprobarPorAporte(aviso),
          { departamento, operativos: aviso.operativos },
        );
      }
      // PERSONAL MÍNIMO (2026-12-08): la Unidad de Operativos no aprueba operativos sin nadie.
      const sinNadie = await this.sinPersonal(cuadro.id, departamento);
      if (sinNadie) {
        throw new ReglaNegocioError(
          CODIGOS_ERROR.OPERATIVO_SIN_PERSONAL,
          motivoNoAprobarSinPersonal(sinNadie),
          { departamento, operativos: sinNadie.operativos },
        );
      }
    }

    // PERSONAL MÍNIMO AL ENVIAR (2026-12-10): la Unidad de Operativos tampoco envía (ni reenvía)
    // una jornada con operativos sin nadie; el Aprobador no podría aprobarla.
    if (accion === 'enviar') {
      const sinNadie = await this.sinPersonal(cuadro.id, departamento);
      if (sinNadie) {
        throw new ReglaNegocioError(
          CODIGOS_ERROR.OPERATIVO_SIN_PERSONAL,
          motivoNoEnviarSinPersonal(sinNadie),
          { departamento, operativos: sinNadie.operativos },
        );
      }
    }

    // SEPARACIÓN DE FUNCIONES (2026-11-12): quien envió la jornada no la aprueba, aunque tenga
    // los dos roles del mismo departamento. Devolver sí puede: no la da por buena.
    if (
      accion === 'aprobar' &&
      actual &&
      (await this.repositorio.ultimoEnvio(actual.id)) === usuario.usuarioId
    ) {
      throw new AutorizacionError(
        CODIGOS_ERROR.ROL_NO_AUTORIZADO,
        'No puede aprobar una jornada que usted mismo envió (separación de funciones): la debe aprobar otro Aprobador del departamento.',
        { departamento, separacionDeFunciones: true },
      );
    }

    // Enviar exige que el registro de ESA jornada siga abierto (RN-56 por jornada, 2026-12-01).
    // Reenviar lo devuelto, no: DEVUELTO reabre la edición del departamento aunque haya cerrado.
    if (accion === 'enviar' && anterior !== EstadoAprobacion.DEVUELTO) {
      const jornada = await this.ventanaJornada.estado(
        departamento,
        fecha.toISOString().slice(0, 10),
      );
      if (!jornada.abierta) {
        throw new JornadaCerradaError(
          `${jornada.mensaje} Ya no se puede enviar a aprobación.`,
          { departamento, fecha: jornada.fecha },
        );
      }
    }

    await this.repositorio.ejecutarEnTransaccion(async (cliente) => {
      const aprobacion = await this.repositorio.transicionar(cliente, {
        cuadroId: cuadro.id,
        departamento,
        anterior,
        nuevo: paso.nuevo,
        accion: paso.accion,
        usuarioId: usuario.usuarioId,
        usuarioNombre: usuario.nombre,
        rol,
        comentario: texto,
        observacionGeneral:
          accion === 'devolver' || accion === 'reabrir' ? texto : null,
        alertasDevolucion:
          accion === 'devolver' && alertas && alertas.length > 0
            ? alertas.map((a) => ({
                tipo: a.tipo,
                operativos: [...a.operativos],
              }))
            : null,
      });
      // LA PARTE DE CADA PERSONA (2026-11-19): aprobar y devolver tocan SOLO al personal de este
      // departamento; reabrir lo vuelve pendiente; reenviar limpia lo devuelto.
      const suyas = partesAGuardar(parte, calculado);
      if (accion === 'aprobar') {
        await this.repositorio.guardarPartes(
          cliente,
          aprobacion.id,
          suyas,
          'APROBADA',
          usuario.usuarioId,
        );
      } else if (accion === 'devolver') {
        await this.repositorio.guardarPartes(
          cliente,
          aprobacion.id,
          suyas,
          'DEVUELTA',
          usuario.usuarioId,
        );
      } else if (accion === 'reabrir') {
        await this.repositorio.borrarPartes(cliente, aprobacion.id);
      } else if (accion === 'enviar') {
        await this.repositorio.borrarPartes(cliente, aprobacion.id, 'DEVUELTA');
      }
      await this.auditoria.registrar(
        {
          entidad: 't_jornada_aprobacion',
          entidadId: aprobacion.id,
          accion: AccionAuditoria.ACTUALIZAR,
          usuario: usuario.usuarioId,
          rol,
          cambios: [
            {
              campo: 'estado',
              valorAnterior: anterior,
              valorNuevo: paso.nuevo,
            },
            {
              campo: 'departamento',
              valorNuevo: departamento,
            },
            ...(texto ? [{ campo: 'comentario', valorNuevo: texto }] : []),
            ...(accion === 'aprobar' || accion === 'devolver'
              ? [
                  {
                    campo: 'asignaciones',
                    valorNuevo: suyasIds(parte).join(','),
                  },
                ]
              : []),
          ],
        },
        cliente,
      );
    });

    this.logger.log('Jornada: transición de aprobación', {
      fecha: fecha.toISOString().slice(0, 10),
      departamento,
      accion: paso.accion,
      anterior,
      nuevo: paso.nuevo,
      usuario: usuario.usuarioId,
    });

    await this.avisar(
      cuadro.id,
      fecha,
      departamento,
      paso.accion,
      usuario,
      texto,
      parte,
      abiertas,
    );
    if (accion === 'aprobar') {
      await this.anunciarCompartidos(
        fecha,
        cuadro.id,
        compartidosAntes,
        departamento,
        usuario,
      );
    }
    return this.vista(fecha, departamento);
  }

  /** El Aprobador observa un operativo durante la revisión. */
  async observar(
    fecha: Date,
    departamento: RolDepartamental,
    operativoId: number,
    texto: string,
    usuario: UsuarioAutenticado,
    funcionarioId: number | null = null,
  ): Promise<EstadoAprobacionVista> {
    this.exigirPapel(usuario, departamento, 'aprobar');
    await this.exigirAlcance(departamento);
    const cuadro = await this.exigirCuadro(fecha);
    const limpio = texto.trim();
    if (!limpio) {
      throw new ValidacionError('Escriba la observación sobre el operativo.', {
        campo: 'texto',
      });
    }

    const actual = await this.repositorio.obtener(cuadro.id, departamento);
    if ((actual?.estado ?? EstadoAprobacion.BORRADOR) !== 'EN_REVISION') {
      throw new ReglaNegocioError(
        CODIGOS_ERROR.TRANSICION_NO_PERMITIDA,
        'Las observaciones se agregan solo mientras la jornada está en revisión.',
        { estado: actual?.estado ?? EstadoAprobacion.BORRADOR },
      );
    }
    // El operativo debe tener personal de este departamento (por persona desde el 2026-11-19), y
    // la persona observada, ser suya: la de otro departamento la observa su Aprobador (403).
    const calculado = await this.calcularCuadro(cuadro.id);
    const operativo = calculado.operativos.find((o) => o.id === operativoId);
    if (
      !operativo ||
      !operativo.formulario.roles.some((fila) => fila.rol === departamento) ||
      !departamentosDelOperativo(
        { ...operativo, personal: conDepartamento(operativo, calculado) },
        operativo.formulario.roles,
      ).includes(departamento)
    ) {
      throw new RecursoNoEncontradoError(
        'El operativo no está en la jornada de este departamento.',
        { operativoId },
      );
    }
    if (funcionarioId !== null) {
      const asignacion = operativo.personal.find(
        (a) => a.funcionarioId === funcionarioId,
      );
      if (!asignacion) {
        throw new RecursoNoEncontradoError(
          'La persona no está en este operativo.',
          { operativoId, funcionarioId },
        );
      }
      const suyo = calculado.partes.get(asignacion.id)?.departamento;
      if (suyo !== departamento) {
        throw new AutorizacionError(
          CODIGOS_ERROR.ROL_NO_AUTORIZADO,
          `Solo puede observar al personal de ${NOMBRE_ROL[departamento]}: esta persona la aprueba ${suyo ? NOMBRE_ROL[suyo] : 'otro departamento'}.`,
          { departamento, funcionarioId },
        );
      }
    }

    await this.repositorio.crearObservacion({
      aprobacionId: (actual as AprobacionConObservaciones).id,
      operativoId,
      funcionarioId,
      autor: usuario.usuarioId,
      texto: limpio,
    });
    return this.vista(fecha, departamento);
  }

  /** Quien llena marca resuelta una observación de la devolución. */
  async resolver(
    observacionId: number,
    usuario: UsuarioAutenticado,
  ): Promise<{ resuelta: true }> {
    const observacion = await this.repositorio.observacion(observacionId);
    if (!observacion) {
      throw new RecursoNoEncontradoError('La observación no existe.', {
        observacionId,
      });
    }
    this.exigirPapel(usuario, observacion.aprobacion.departamento, 'enviar');
    if (observacion.aprobacion.estado !== EstadoAprobacion.DEVUELTO) {
      throw new ReglaNegocioError(
        CODIGOS_ERROR.TRANSICION_NO_PERMITIDA,
        'Solo se marcan resueltas las observaciones de una jornada devuelta.',
        { estado: observacion.aprobacion.estado },
      );
    }
    if (!observacion.resuelta) {
      await this.repositorio.resolverObservacion(
        observacionId,
        usuario.usuarioId,
      );
    }
    return { resuelta: true };
  }

  /** La línea de tiempo de la jornada del departamento, la más reciente primero. */
  async historial(
    fecha: Date,
    departamento: RolDepartamental,
  ): Promise<EventoHistorial[]> {
    const cuadro = await this.repositorio.cuadroPorFecha(fecha);
    if (!cuadro) return [];
    const aprobacion = await this.repositorio.obtener(cuadro.id, departamento);
    if (!aprobacion) return [];
    const eventos = await this.repositorio.eventos(aprobacion.id);
    const envios = momentosDeEnvio(eventos);
    return eventos.map((evento) => {
      const sistema = EVENTOS_DE_SISTEMA.has(evento.accion);
      const envio =
        evento.accion === 'ENVIAR' || evento.accion === 'REENVIAR'
          ? envioEn(envios, evento.momento)
          : null;
      return {
        accion: evento.accion,
        tipo: TIPO_EVENTO[evento.accion] ?? 'cambio',
        titulo: tituloDeEvento(evento, envio),
        autor: evento.usuarioNombre,
        // El Aprobador genérico (retirado el 2026-11-13) se nombraba con su departamento; los tres
        // de ahora ya lo llevan en el nombre. Los eventos de «Sistema» no llevan rol.
        rol: sistema
          ? ''
          : evento.rol === RolDepartamental.APROBADOR
            ? `Aprobador · ${NOMBRE_ROL[evento.departamento]}`
            : NOMBRE_ROL[evento.rol],
        departamentoNombre: NOMBRE_ROL[evento.departamento],
        momento: evento.momento.toISOString(),
        // En los de sistema el texto ya es el título («INECU-001 +2 · Aprobación parcial · 1 de 2»).
        comentario: sistema ? null : evento.comentario,
        envio,
      };
    });
  }

  /** Los departamentos sujetos al flujo y su estado en el cuadro de esa fecha. */
  async estadosDelCuadro(fecha: Date): Promise<EstadoDepartamento[]> {
    const [cuadro, alcance] = await Promise.all([
      this.repositorio.cuadroPorFecha(fecha),
      this.repositorio.departamentosConAprobador(),
    ]);
    const filas = cuadro ? await this.repositorio.delCuadro(cuadro.id) : [];
    const nombres = await this.repositorio.nombres(
      filas
        .map((fila) => fila.aprobadoPor)
        .filter((id): id is number => id !== null),
    );

    return [...alcance].sort().map((departamento) => {
      const fila = filas.find((f) => f.departamento === departamento);
      const estado = fila?.estado ?? EstadoAprobacion.BORRADOR;
      const aprobadoPor = fila?.aprobadoPor
        ? (nombres.get(fila.aprobadoPor) ?? null)
        : null;
      const aprobadoEn = fila?.aprobadoEn ?? null;
      return {
        departamento,
        departamentoNombre: NOMBRE_ROL[departamento],
        estado,
        aprobadoPor,
        aprobadoEn: aprobadoEn?.toISOString() ?? null,
        texto: textoDeAprobacion({
          estado,
          aprobadoPor,
          aprobadoEn: aprobadoEn?.toISOString() ?? null,
        }),
      };
    });
  }

  /**
   * LO QUE IMPIDE FIRMAR LA MATRIZ (2026-11-17, decisión del negocio): todo departamento CON
   * OPERATIVOS en el cuadro debe estar APROBADO. Un departamento sin operativos no se exige.
   *
   * SIN APROBADOR NO BLOQUEA (2026-11-19, entrega unificada, decisión D2): el departamento sin
   * Aprobador no pasa por aprobación y no impide firmar; antes quedaba pendiente con «Sin
   * Aprobador asignado».
   *
   * Hasta esa fecha eran los departamentos con Aprobador no aprobados, y la Dirección podía firmar
   * igual escribiendo un motivo; esa excepción se retiró.
   */
  async pendientesDeCierre(fecha: Date): Promise<EstadoDepartamento[]> {
    return this.calcularPendientesDeCierre(fecha);
  }

  /**
   * ¿La jornada está aprobada por COMPLETO? (2026-12-09, plan `PLAN-daf-tras-aprobacion.md`, D1).
   * Todos los departamentos con operativos en el cuadro aprobaron su parte: la misma vara que
   * permite firmar el cuadro (`pendientesDeCierre` vacío). Los departamentos sin Aprobador no
   * cuentan (D2). Solo entonces la DAF asigna vehículo y conductor; antes, su falta no es
   * pendiente de nadie.
   */
  async jornadaAprobada(fecha: Date): Promise<boolean> {
    return (await this.calcularPendientesDeCierre(fecha)).length === 0;
  }

  private async calcularPendientesDeCierre(
    fecha: Date,
  ): Promise<EstadoDepartamento[]> {
    const [estados, cuadro] = await Promise.all([
      this.estadosDelCuadro(fecha),
      this.repositorio.cuadroPorFecha(fecha),
    ]);
    // Por persona desde el 2026-11-19: el departamento que solo aporta personal en un formulario
    // compartido también tiene operativos en el cuadro, y debe aprobarlos.
    const calculado = cuadro ? await this.calcularCuadro(cuadro.id) : null;
    const operativos = calculado
      ? operativosPorDepartamento(calculado)
      : new Map<RolDepartamental, number>();

    return DEPARTAMENTOS_QUE_LLENAN.filter(
      (departamento) => (operativos.get(departamento) ?? 0) > 0,
    ).flatMap((departamento): EstadoDepartamento[] => {
      const fila = estados.find((otra) => otra.departamento === departamento);
      if (!fila) return [];
      if (fila.estado !== EstadoAprobacion.APROBADO) return [fila];
      // Aprobado, pero con personal que volvió a pendiente y la reconciliación aún no lo movió.
      return calculado && tienePendientes(calculado, departamento)
        ? [{ ...fila, texto: 'Personal sin aprobar tras una edición' }]
        : [];
    });
  }

  /**
   * RECONCILIAR (2026-11-19): una jornada APROBADA que quedó con personal sin aprobar por una
   * edición de otro departamento vuelve a EN_REVISION, con el evento CAMBIO_POSTERIOR, y su
   * Aprobador recibe el aviso. Borra las partes vencidas y completa la huella de las que creó la
   * migración. Lo llama el interceptor después de cada escritura de operativos, sobre los cuadros
   * abiertos desde ayer. El adicional no cuenta (regla 9: se dispone por urgencia, fuera del flujo).
   */
  async reconciliarRecientes(): Promise<void> {
    const ayer = new Date(
      `${marcaDeTiempo(new Date()).slice(0, 10)}T00:00:00.000Z`,
    );
    ayer.setUTCDate(ayer.getUTCDate() - 1);
    for (const cuadro of await this.repositorio.cuadrosPorReconciliar(ayer)) {
      await this.reconciliarCuadro(cuadro.id, cuadro.fecha);
    }
  }

  private async reconciliarCuadro(
    cuadroId: number,
    fecha: Date,
  ): Promise<void> {
    const [calculado, aprobaciones] = await Promise.all([
      this.calcularCuadro(cuadroId),
      this.repositorio.delCuadro(cuadroId),
    ]);
    const partes = [...calculado.partes.values()];
    const vencidas = partes
      .filter((p) => p.vencida && p.parte === null)
      .map((p) => p.asignacionId);
    const sinHuella = partes
      .filter((p) => p.vencida && p.parte !== null)
      .map((p) => ({ asignacionId: p.asignacionId, huella: p.huella }));
    const reabrir = aprobaciones
      .filter((a) => a.estado === EstadoAprobacion.APROBADO)
      .map((a) => ({
        aprobacion: a,
        operativos: operativosPendientes(calculado, a.departamento),
      }))
      .filter((r) => r.operativos.length > 0);
    if (
      vencidas.length === 0 &&
      sinHuella.length === 0 &&
      reabrir.length === 0
    ) {
      return;
    }

    await this.repositorio.ejecutarEnTransaccion(async (cliente) => {
      await this.repositorio.borrarPartesDe(cliente, vencidas);
      await this.repositorio.completarHuellas(cliente, sinHuella);
      for (const { aprobacion, operativos } of reabrir) {
        const comentario = `Vuelve a revisión: se editó ${operativos.join(', ')}.`;
        await this.repositorio.volverARevision(
          cliente,
          aprobacion.id,
          aprobacion.departamento,
          comentario,
        );
        await this.auditoria.registrar(
          {
            entidad: 't_jornada_aprobacion',
            entidadId: aprobacion.id,
            accion: AccionAuditoria.ACTUALIZAR,
            usuario: 0,
            rol: aprobacion.departamento,
            cambios: [
              {
                campo: 'estado',
                valorAnterior: EstadoAprobacion.APROBADO,
                valorNuevo: EstadoAprobacion.EN_REVISION,
              },
              { campo: 'comentario', valorNuevo: comentario },
            ],
          },
          cliente,
        );
      }
    });

    for (const { aprobacion, operativos } of reabrir) {
      this.logger.log('Jornada: parte aprobada vuelve a revisión', {
        fecha: fecha.toISOString().slice(0, 10),
        departamento: aprobacion.departamento,
        operativos,
      });
      const aprobadores = await this.repositorio.aprobadoresDe(
        aprobacion.departamento,
      );
      await this.notificaciones.notificar(
        aprobadores.map((a) => a.id),
        {
          texto: textoAvisoCambioPosterior(operativos),
          detalle: `${NOMBRE_ROL[aprobacion.departamento]} · jornada ${diaCorto(fecha)}`,
          tipo: 'CAMBIO',
          enlace: enlaceDeJornada(fecha, aprobacion.departamento),
          clave: claveDeJornada(fecha, aprobacion.departamento),
          // Su parte vuelve a revisión: pide algo a cada Aprobador (2026-11-23).
          requiereAccionPara: aprobadores.map((a) => a.id),
        },
      );
    }
  }

  /** El cuadro con la parte de cada asignación, formulario por formulario. */
  private async calcularCuadro(cuadroId: number): Promise<CuadroCalculado> {
    const operativos = await this.repositorio.operativosConPartes(cuadroId);
    const porFormulario = new Map<number, OperativoConPartes[]>();
    for (const operativo of operativos) {
      porFormulario.set(operativo.formularioId, [
        ...(porFormulario.get(operativo.formularioId) ?? []),
        operativo,
      ]);
    }
    const partes = new Map<number, ParteCalculada>();
    for (const grupo of porFormulario.values()) {
      for (const [id, parte] of partesDe(grupo, grupo[0].formulario.roles)) {
        partes.set(id, parte);
      }
    }
    return { operativos, partes };
  }

  /**
   * Los operativos del departamento con alguna escritura desde la última devolución o reapertura
   * (2026-11-19): el chip «editado» y la caja «Desde la reapertura» del reenvío.
   */
  private async editadosDesde(
    calculado: CuadroCalculado,
    departamento: RolDepartamental,
    desde: Date,
  ): Promise<EditadoVista[]> {
    const suyos = calculado.operativos.filter((operativo) =>
      departamentosDelOperativo(
        { ...operativo, personal: conDepartamento(operativo, calculado) },
        operativo.formulario.roles,
      ).includes(departamento),
    );
    const editados = await this.repositorio.editadosDesde(
      suyos.map((o) => o.id),
      desde,
    );
    const cortos = new Map<number, string>();
    for (const registro of registros(calculado).values()) {
      for (const operativo of registro.operativos) {
        cortos.set(operativo.id, identificadorCorto(registro));
      }
    }
    return suyos
      .filter((o) => editados.has(o.id))
      .map((o) => ({
        operativoId: o.id,
        identificador: o.identificador,
        identificadorCorto: cortos.get(o.id) ?? corto(o.identificador),
      }));
  }

  /**
   * LOS OPERATIVOS COMPARTIDOS TRAS UNA APROBACIÓN (2026-11-19, entrega unificada). Por cada
   * registro con personal de este departamento que cambió de estado:
   *   · un evento de «Sistema» en el historial de cada departamento con Aprobador del registro
   *     («INECU-001 +2 · Aprobación parcial · 1 de 2», «OCECU-001 aprobado por todos»);
   *   · un aviso a sus Aprobadores y a la Dirección (aprobado por todos: también a quien llena),
   *     sin quien aprobó. Uno por operativo y persona: la clave reemplaza al «parcial» anterior.
   * Corre después de confirmar: si falla, se registra y la aprobación queda hecha.
   */
  private async anunciarCompartidos(
    fecha: Date,
    cuadroId: number,
    antes: ReadonlyMap<string, AprobacionOperativo>,
    departamento: RolDepartamental,
    usuario: UsuarioAutenticado,
  ): Promise<void> {
    try {
      const [calculado, contexto, aprobaciones, direccion] = await Promise.all([
        this.calcularCuadro(cuadroId),
        this.contextoDelCuadro(fecha),
        this.repositorio.delCuadro(cuadroId),
        this.repositorio.direccion(),
      ]);
      for (const [clave, registro] of registros(calculado)) {
        if (!registro.partes.some((p) => p.departamento === departamento)) {
          continue;
        }
        const ahora = aprobacionCompartida(registro.partes, contexto);
        if (!ahora || !cambioAnunciable(antes.get(clave), ahora)) continue;

        const completo = estaCompleto(ahora);
        const id = identificadorCorto(registro);
        const involucrados = ahora.detalle
          .filter((d) => d.estado !== 'NO_REQUIERE')
          .map((d) => d.departamento);
        for (const suyo of involucrados) {
          const fila = aprobaciones.find((a) => a.departamento === suyo);
          if (!fila) continue;
          await this.repositorio.registrarEventoSistema(
            fila.id,
            suyo,
            fila.estado,
            completo ? 'APROBADO_POR_TODOS' : 'APROBACION_PARCIAL',
            completo ? `${id} aprobado por todos` : `${id} · ${ahora.texto}`,
          );
        }
        const [aprobadores, quienes] = await Promise.all([
          Promise.all(
            involucrados.map((d) => this.repositorio.aprobadoresDe(d)),
          ),
          completo
            ? Promise.all(
                involucrados.map((d) => this.repositorio.quienesLlenan(d)),
              )
            : Promise.resolve([]),
        ]);
        await this.notificaciones.notificar(
          [...aprobadores.flat(), ...quienes.flat(), ...direccion].map(
            (p) => p.id,
          ),
          {
            texto: completo
              ? `Operativo ${id} aprobado por todos los departamentos`
              : `${id}: ${ahora.texto}`,
            detalle: completo
              ? `Jornada ${diaCorto(fecha)}`
              : `Falta ${ahora.faltan.join(', ')} · jornada ${diaCorto(fecha)}`,
            tipo: completo ? 'APROBADO' : 'PARCIAL',
            enlace: enlaceDeJornada(fecha, departamento),
            clave: `compartido:${fecha.toISOString().slice(0, 10)}:${clave}`,
            departamento,
            excluir: usuario.usuarioId,
            obsoletarDelActor: true,
          },
        );
      }
    } catch (error) {
      this.logger.error('No se pudo anunciar el estado de los compartidos', {
        fecha: fecha.toISOString().slice(0, 10),
        departamento,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  /**
   * EL BLOQUEO DE LAS ESCRITURAS. Lo llama `CuadroDiarioService.exigirEscritura` en cada
   * escritura de operativos y personal, con el rol activo de la petición (el que estrecharon las
   * guardas). Solo aplica a los departamentos sujetos al flujo:
   *   · EN_REVISION y APROBADO → 409 con el motivo de la pantalla;
   *   · si la ventana estaba cerrada y la guarda cedió por una devolución
   *     (`ventanaPorDevolucion`), solo se admite la jornada DEVUELTA.
   */
  async exigirEditable(cuadroId: number): Promise<void> {
    const contexto = obtenerContexto();
    const rol = contexto?.rolActivo ?? contexto?.rol;
    if (!rol || !(await this.enAlcance(rol))) return;

    const estado =
      (await this.repositorio.obtener(cuadroId, rol))?.estado ??
      EstadoAprobacion.BORRADOR;
    if (motivoDeBloqueo(estado)) throw errorDeBloqueo(estado);

    if (contexto?.ventanaPorDevolucion && estado !== 'DEVUELTO') {
      throw new VentanaCerradaError(
        'La ventana de carga está cerrada. Solo se puede corregir la jornada que el Aprobador devolvió.',
        { rol },
      );
    }
  }

  /**
   * Si la jornada del departamento que escribe está DEVUELTA en ese cuadro (2026-12-01). Es la
   * excepción al cierre por jornada: lo devuelto se corrige aunque el registro de esa fecha haya
   * cerrado. Mismo rol que `exigirEditable`.
   */
  async estaDevuelta(cuadroId: number): Promise<boolean> {
    const contexto = obtenerContexto();
    const rol = contexto?.rolActivo ?? contexto?.rol;
    if (!rol || !(await this.enAlcance(rol))) return false;

    return (
      (await this.repositorio.obtener(cuadroId, rol))?.estado ===
      EstadoAprobacion.DEVUELTO
    );
  }

  // ─────────────────────────── Apoyo ───────────────────────────

  /** Los operativos sin ninguna persona en los formularios del departamento (`personal-minimo.ts`). */
  private async sinPersonal(
    cuadroId: number,
    departamento: RolDepartamental,
  ): Promise<SinPersonalVista | null> {
    if (!DEPARTAMENTOS_CON_PERSONAL_MINIMO.has(departamento)) return null;
    return sinPersonalDe(
      await this.repositorio.candidatosDePersonalMinimo(cuadroId, departamento),
      departamento,
    );
  }

  /** Los aportes que faltan en la jornada del departamento (`aporte-faltante.ts`). */
  private async aporteFaltante(
    cuadroId: number,
    departamento: RolDepartamental,
  ): Promise<AporteFaltanteVista | null> {
    return aporteFaltanteDe(
      faltantesDeAporte(await this.repositorio.candidatosDeAporte(cuadroId)),
      departamento,
    );
  }

  private componerVista(
    departamento: RolDepartamental,
    aprobacion: AprobacionConObservaciones | null,
    aprobadores: { id: number; nombre: string }[],
    aporteFaltante: AporteFaltanteVista | null = null,
    envios: readonly Date[] = [],
  ): Promise<
    Omit<
      EstadoAprobacionVista,
      | 'enviadoEn'
      | 'devueltoPor'
      | 'parte'
      | 'situacion'
      | 'situacionNombre'
      | 'motivo'
      | 'envios'
      | 'editados'
      | 'sinPersonal'
    >
  > {
    const estado = aprobacion?.estado ?? EstadoAprobacion.BORRADOR;
    const observaciones = aprobacion?.observaciones ?? [];
    return this.repositorio
      .nombres([
        ...observaciones.map((o) => o.autor),
        ...(aprobacion?.aprobadoPor ? [aprobacion.aprobadoPor] : []),
      ])
      .then((nombres) => {
        const vista = (o: JornadaObservacion): ObservacionVista => ({
          id: o.id,
          operativoId: o.operativoId,
          funcionarioId: o.funcionarioId,
          texto: o.texto,
          autor: nombres.get(o.autor) ?? 'Aprobador',
          creadaEn: o.creadaEn.toISOString(),
          resuelta: o.resuelta,
          envio: envioEn(envios, o.creadaEn),
        });
        const porOperativo = observaciones.filter(
          (o) => o.operativoId !== null,
        );
        const generales = observaciones.filter((o) => o.operativoId === null);
        const ultimaGeneral = generales[generales.length - 1];
        return {
          departamento,
          departamentoNombre: NOMBRE_ROL[departamento],
          estado,
          estadoNombre: NOMBRE_ESTADO_APROBACION[estado],
          aprobadores: aprobadores.map((a) => a.nombre),
          aprobadoPor: aprobacion?.aprobadoPor
            ? (nombres.get(aprobacion.aprobadoPor) ?? null)
            : null,
          aprobadoEn: aprobacion?.aprobadoEn?.toISOString() ?? null,
          general:
            estado === EstadoAprobacion.DEVUELTO && ultimaGeneral
              ? {
                  ...vista(ultimaGeneral),
                  alertas: leerAlertas(ultimaGeneral.alertas),
                }
              : null,
          observaciones: porOperativo.map(vista),
          abiertas: porOperativo.filter((o) => !o.resuelta).length,
          motivoBloqueo: motivoDeBloqueo(estado),
          aporteFaltante,
        };
      });
  }

  /** El rol con el que actúa, o 403 si no le toca esa acción en ese departamento. */
  private exigirPapel(
    usuario: Pick<UsuarioAutenticado, 'roles'>,
    departamento: RolDepartamental,
    accion: AccionPedida,
  ): RolDepartamental {
    if (PAPEL_DE[accion] === 'APROBADOR') {
      // El Aprobador de ESE departamento (2026-11-13): el rol trae el departamento fijo.
      const rol = rolAprobadorDe(departamento);
      if (rol && usuario.roles.includes(rol)) return rol;
      throw new AutorizacionError(
        CODIGOS_ERROR.ROL_NO_AUTORIZADO,
        `Solo el Aprobador de ${NOMBRE_ROL[departamento]} puede aprobar, devolver, reabrir u observar esta jornada.`,
        { departamento },
      );
    }
    if (usuario.roles.includes(departamento)) return departamento;
    throw new AutorizacionError(
      CODIGOS_ERROR.ROL_NO_AUTORIZADO,
      `Solo ${NOMBRE_ROL[departamento]} envía o retira su jornada.`,
      { departamento },
    );
  }

  private async exigirAlcance(departamento: RolDepartamental): Promise<void> {
    if (!(await this.enAlcance(departamento))) {
      throw new ReglaNegocioError(
        CODIGOS_ERROR.TRANSICION_NO_PERMITIDA,
        `${NOMBRE_ROL[departamento]} no tiene un Aprobador configurado: su jornada no pasa por aprobación.`,
        { departamento },
      );
    }
  }

  private async exigirCuadro(fecha: Date) {
    const cuadro = await this.repositorio.cuadroPorFecha(fecha);
    if (!cuadro) {
      throw new RecursoNoEncontradoError(
        `No hay cuadro para el ${fechaCorta(fecha)}.`,
        { fecha: fecha.toISOString().slice(0, 10) },
      );
    }
    if (cuadro.estado === 'CERRADO') {
      throw new ReglaNegocioError(
        CODIGOS_ERROR.CUADRO_CERRADO,
        `El cuadro del ${fechaCorta(fecha)} ya fue cerrado por la Dirección.`,
        { fecha: fecha.toISOString().slice(0, 10) },
      );
    }
    return cuadro;
  }

  /**
   * LOS AVISOS DE LA CAMPANA (2026-11-12; destinatarios y tipos desde el 2026-11-19, entrega
   * unificada; ciclo de vida desde el 2026-11-19, `docs/PLAN-notificaciones-ciclo-de-vida.md`).
   * Nunca a quien hizo la acción. El enlace lleva la fecha, el departamento y el Historial abierto
   * (`enlaceDeJornada`); la clave agrupa la jornada y el departamento (`claveDeJornada`), así que
   * el aviso nuevo deja obsoletos los anteriores sin leer de cada destinatario:
   *   · envío, reenvío y retiro → los Aprobadores del departamento; el envío y el reenvío RESUELVEN
   *     antes las devueltas y reabiertas (de todos los que las recibieron, decisión D1); el retiro
   *     RESUELVE el envío y nace ya resuelto: nunca suma a la campana (2026-11-19, prototipo);
   *   · aprobar → quien llena, la Dirección y los Aprobadores de los departamentos que comparten
   *     operativos con él;
   *   · devolver y reabrir → quien llena y la Dirección;
   *   · aprobar y devolver RESUELVEN antes los envíos, también el del Aprobador que actuó, que lo
   *     sigue viendo como «Resuelta» (no recibe aviso de su propia acción).
   * PANEL COMPACTO (2026-11-23, `docs/PLAN-notificaciones-panel-compacto.md` D1 y D2): los demás
   * Aprobadores del mismo departamento ya no reciben la decisión (su envío les queda «Resuelta»), y
   * el aviso pide acción (`requiereAccionPara`) al Aprobador ante un envío y a quien llena ante una
   * devolución o reapertura; a la Dirección, nunca.
   */
  private async avisar(
    cuadroId: number,
    fecha: Date,
    departamento: RolDepartamental,
    accion: string,
    usuario: UsuarioAutenticado,
    comentario: string | null,
    parte: ParteDelDepartamento,
    observaciones = 0,
  ): Promise<void> {
    const enlace = enlaceDeJornada(fecha, departamento);
    const clave = claveDeJornada(fecha, departamento);
    const detalle = detalleDeAviso(
      fecha,
      departamento,
      comentario,
      accion === 'DEVOLVER' ? observaciones : 0,
    );
    const excluir = usuario.usuarioId;

    if (accion === 'ENVIAR' || accion === 'REENVIAR' || accion === 'RETIRAR') {
      await this.notificaciones.resolver(
        clave,
        accion === 'RETIRAR' ? ['ENVIO'] : ['DEVUELTO', 'REABIERTO'],
      );
      const [aprobadores, envios] = await Promise.all([
        this.repositorio.aprobadoresDe(departamento),
        accion === 'RETIRAR'
          ? Promise.resolve(0)
          : this.repositorio.cuantosEnvios(cuadroId, departamento),
      ]);
      await this.notificaciones.notificar(
        aprobadores.map((a) => a.id),
        {
          texto: textoAvisoAprobador(accion, departamento, envios),
          detalle,
          tipo: accion === 'RETIRAR' ? 'RETIRO' : 'ENVIO',
          enlace,
          clave,
          excluir,
          cerradaCon: accion === 'RETIRAR' ? 'RESUELTA' : null,
          requiereAccionPara:
            accion === 'RETIRAR' ? [] : aprobadores.map((a) => a.id),
        },
      );
      return;
    }

    if (accion === 'APROBAR' || accion === 'DEVOLVER') {
      await this.notificaciones.resolver(clave, ['ENVIO']);
    }
    const vecinos =
      accion === 'APROBAR'
        ? [
            ...new Set(
              parte.compartidos.flatMap((c) =>
                c.otros.map((o) => o.departamento),
              ),
            ),
          ]
        : [];
    const [quienes, direccion, deVecinos] = await Promise.all([
      this.repositorio.quienesLlenan(departamento),
      this.repositorio.direccion(),
      Promise.all(vecinos.map((d) => this.repositorio.aprobadoresDe(d))),
    ]);
    await this.notificaciones.notificar(
      [...quienes, ...direccion, ...deVecinos.flat()].map((p) => p.id),
      {
        texto: textoAvisoDecision(accion, usuario.nombre),
        detalle,
        tipo:
          accion === 'APROBAR'
            ? 'APROBADO'
            : accion === 'REABRIR'
              ? 'REABIERTO'
              : 'DEVUELTO',
        enlace,
        clave,
        excluir,
        requiereAccionPara:
          accion === 'APROBAR' ? [] : quienes.map((p) => p.id),
      },
    );
  }
}

/** «/cuadro/jornada?fecha=2026-11-14&departamento=DMIP_OPERATIVOS&historial=1». */
export function enlaceDeJornada(
  fecha: Date,
  departamento: RolDepartamental,
): string {
  return `${ENLACE_JORNADA}?fecha=${fecha.toISOString().slice(0, 10)}&departamento=${departamento}&historial=1`;
}

/**
 * «jornada:2026-11-20:DMIT_INSTRUCTOR»: agrupa en la campana los avisos de una jornada y un
 * departamento (2026-11-19). El nuevo deja obsoletos los anteriores sin leer de esa clave.
 */
export function claveDeJornada(
  fecha: Date,
  departamento: RolDepartamental,
): string {
  return `jornada:${fecha.toISOString().slice(0, 10)}:${departamento}`;
}

/**
 * El primer apellido de un nombre escrito apellidos primero (2026-11-19): «Salazar Villavicencio
 * Daniela Shantale» → «Salazar»; las partículas van con el apellido: «De La Guerra Portugal Lider
 * Franklin» → «De La Guerra». Sin nombre, «Alguien».
 */
export function primerApellido(nombre: string): string {
  const palabras = nombre.trim().split(/\s+/).filter(Boolean);
  if (palabras.length === 0) return 'Alguien';
  const tomadas: string[] = [];
  for (const palabra of palabras) {
    tomadas.push(palabra);
    if (!PARTICULAS.has(palabra.toLocaleLowerCase('es'))) break;
  }
  return tomadas.join(' ');
}

/**
 * El aviso al Aprobador (2026-11-19): «Operativos envió la jornada» (primer envío), «Operativos
 * reenvió la jornada · envío 3» (desde el segundo, también tras un retiro; N = envíos y reenvíos de
 * esa aprobación, este incluido) o «Operativos retiró el envío».
 */
export function textoAvisoAprobador(
  accion: string,
  departamento: RolDepartamental,
  envios = 1,
): string {
  const sujeto = SUJETO_DEPARTAMENTO[departamento] ?? NOMBRE_ROL[departamento];
  if (accion === 'RETIRAR') return `${sujeto} retiró el envío`;
  if (envios > 1) return `${sujeto} reenvió la jornada · envío ${envios}`;
  return `${sujeto} envió la jornada`;
}

/**
 * El aviso de una decisión del Aprobador, con su primer apellido (2026-11-19): «Salazar aprobó la
 * jornada», «… devolvió la jornada» o «… reabrió la jornada».
 */
export function textoAvisoDecision(accion: string, aprobador: string): string {
  const quien = primerApellido(aprobador);
  if (accion === 'APROBAR') return `${quien} aprobó la jornada`;
  if (accion === 'REABRIR') return `${quien} reabrió la jornada`;
  return `${quien} devolvió la jornada`;
}

/**
 * La segunda línea del aviso: «DMIT · Instrucción · jornada 20/11 · «motivo»». Sin motivo, la
 * cantidad de observaciones solo si es mayor que 0: nunca «0 observaciones» (2026-11-19).
 */
export function detalleDeAviso(
  fecha: Date,
  departamento: RolDepartamental,
  comentario: string | null,
  observaciones = 0,
): string {
  const base = `${NOMBRE_ROL[departamento]} · jornada ${diaCorto(fecha)}`;
  if (comentario) return `${base} · «${comentario}»`;
  if (observaciones > 0) {
    return `${base} · ${observaciones} ${observaciones === 1 ? 'observación' : 'observaciones'}`;
  }
  return base;
}

/**
 * La aprobación en una línea, para el encabezado del Excel: «Aprobado por Pablo Osorio · 09:40»,
 * «En revisión», «Devuelto» o «Borrador».
 */
export function textoDeAprobacion(
  vista: Pick<EstadoAprobacionVista, 'estado' | 'aprobadoPor' | 'aprobadoEn'>,
): string {
  return vista.estado === EstadoAprobacion.APROBADO &&
    vista.aprobadoPor &&
    vista.aprobadoEn
    ? `Aprobado por ${vista.aprobadoPor} · ${horaQuito(new Date(vista.aprobadoEn))}`
    : NOMBRE_ESTADO_APROBACION[vista.estado];
}

/** «Se editó OCECU-001-20-NOV-2026: su parte vuelve a revisión» (2026-11-19). */
export function textoAvisoCambioPosterior(
  operativos: readonly string[],
): string {
  return `Se editó ${operativos.join(', ')}: su parte vuelve a revisión`;
}

/** Las asignaciones con su departamento calculado, para `departamentosDelOperativo`. */
function conDepartamento(
  operativo: OperativoConPartes,
  calculado: CuadroCalculado,
): { departamento: RolDepartamental }[] {
  return operativo.personal.map((a) => ({
    departamento: (calculado.partes.get(a.id) as ParteCalculada).departamento,
  }));
}

/** El personal del departamento en el cuadro y los operativos que comparte con otros. */
function parteDe(
  calculado: CuadroCalculado,
  departamento: RolDepartamental,
  contexto: ContextoAprobacion = SIN_CONTEXTO,
): ParteDelDepartamento {
  const asignaciones: PersonaDeLaParte[] = [];
  const compartidos: CompartidoDeLaParte[] = [];
  let operativos = 0;
  for (const [, registro] of registros(calculado)) {
    const suyas = registro.partes.filter(
      (p) => p.departamento === departamento,
    );
    if (suyas.length === 0) continue;
    operativos += 1;
    const idCorto = identificadorCorto(registro);
    for (const p of suyas) {
      const operativo = registro.operativos.find((o) => o.id === p.operativoId);
      const asignacion = operativo?.personal.find(
        (a) => a.id === p.asignacionId,
      );
      asignaciones.push({
        asignacionId: p.asignacionId,
        operativoId: p.operativoId,
        identificador: operativo?.identificador ?? '',
        identificadorCorto: idCorto,
        formularioNumero: operativo?.formulario.numero ?? 0,
        formularioNombre: operativo?.formulario.nombre ?? '',
        funcionarioId: p.funcionarioId,
        nombre: asignacion
          ? `${asignacion.funcionario.apellidos} ${asignacion.funcionario.nombres}`
          : '',
        estado: p.parte?.estado ?? 'PENDIENTE',
      });
    }
    const otros = [
      ...new Set(
        registro.partes
          .map((p) => p.departamento)
          .filter((d) => d !== departamento),
      ),
    ];
    if (otros.length > 0) {
      compartidos.push({
        operativoId: registro.operativos[0].id,
        identificador: registro.identificador,
        identificadorCorto: idCorto,
        otros: otros.map((d) => ({ departamento: d, nombre: NOMBRE_ROL[d] })),
        ...simulaciones(registro.partes, departamento, contexto),
      });
    }
  }
  return { asignaciones, compartidos, operativos };
}

/**
 * El estado del registro hoy y el que tendría si este departamento aprueba, o si devuelve o
 * reabre (2026-11-19): la caja «Resultado al aprobar» y «Efecto en operativos compartidos». Lo
 * calcula el mismo `aprobacionDeOperativo`; nada se duplica en la pantalla.
 */
function simulaciones(
  partes: readonly ParteCalculada[],
  departamento: RolDepartamental,
  contexto: ContextoAprobacion,
): Pick<CompartidoDeLaParte, 'actual' | 'alAprobar' | 'alDevolver'> {
  const con = (
    parte: ParteCalculada['parte'],
    estado: EstadoAprobacion,
  ): AprobacionOperativo =>
    aprobacionDeOperativo(
      partes.map((p) =>
        p.departamento === departamento ? { ...p, parte } : p,
      ),
      null,
      {
        ...contexto,
        estados: new Map([...contexto.estados, [departamento, estado]]),
      },
    );
  return {
    actual: aprobacionDeOperativo(partes, null, contexto),
    alAprobar: con(
      { estado: 'APROBADA', fecha: new Date() },
      EstadoAprobacion.APROBADO,
    ),
    alDevolver: con(null, EstadoAprobacion.DEVUELTO),
  };
}

/** Los registros del cuadro (un operativo, o la patrulla entera) con sus partes. */
function registros(calculado: CuadroCalculado): Map<
  string,
  {
    identificador: string;
    operativos: OperativoConPartes[];
    partes: ParteCalculada[];
  }
> {
  const mapa = new Map<
    string,
    {
      identificador: string;
      operativos: OperativoConPartes[];
      partes: ParteCalculada[];
    }
  >();
  for (const operativo of calculado.operativos) {
    const clave = operativo.grupoRegistro;
    const registro = mapa.get(clave) ?? {
      identificador: '',
      operativos: [],
      partes: [],
    };
    registro.operativos.push(operativo);
    registro.partes.push(
      ...operativo.personal.map(
        (a) => calculado.partes.get(a.id) as ParteCalculada,
      ),
    );
    registro.identificador = registro.operativos
      .map((o) => o.identificador)
      .join(' · ');
    mapa.set(clave, registro);
  }
  return mapa;
}

/** El estado de cada registro compartido del cuadro, antes de una aprobación. */
function estadosCompartidos(
  calculado: CuadroCalculado,
  contexto: ContextoAprobacion,
): Map<string, AprobacionOperativo> {
  const mapa = new Map<string, AprobacionOperativo>();
  for (const [clave, registro] of registros(calculado)) {
    const compartida = aprobacionCompartida(registro.partes, contexto);
    if (compartida) mapa.set(clave, compartida);
  }
  return mapa;
}

/** ¿Hay algo que anunciar? Un parcial con más aprobados, o el registro recién completo. */
function cambioAnunciable(
  antes: AprobacionOperativo | undefined,
  ahora: AprobacionOperativo,
): boolean {
  if (ahora.estado !== 'PARCIAL' && !estaCompleto(ahora)) return false;
  return !antes || antes.aprobados !== ahora.aprobados;
}

/**
 * El título del Historial (2026-11-19): «Reenviada a aprobación (envío 2)», «Parte aprobada ·
 * DMIT · Instrucción», «Reabierta por Navarrete»; en los de sistema, su texto.
 */
function tituloDeEvento(
  evento: {
    accion: string;
    usuarioNombre: string;
    departamento: RolDepartamental;
    comentario: string | null;
  },
  envio: number | null,
): string {
  switch (evento.accion) {
    case 'REENVIAR':
      return `Reenviada a aprobación (envío ${envio ?? 1})`;
    case 'APROBAR':
      return `Parte aprobada · ${NOMBRE_ROL[evento.departamento]}`;
    case 'REABRIR':
      return `Reabierta por ${evento.usuarioNombre}`;
    default:
      return EVENTOS_DE_SISTEMA.has(evento.accion)
        ? (evento.comentario ?? TITULO_EVENTO[evento.accion])
        : TITULO_EVENTO[evento.accion];
  }
}

/** Cuántos operativos tiene cada departamento en el cuadro, por la atribución de su personal. */
function operativosPorDepartamento(
  calculado: CuadroCalculado,
): Map<RolDepartamental, number> {
  const cuenta = new Map<RolDepartamental, number>();
  for (const operativo of calculado.operativos) {
    for (const departamento of departamentosDelOperativo(
      { ...operativo, personal: conDepartamento(operativo, calculado) },
      operativo.formulario.roles,
    )) {
      cuenta.set(departamento, (cuenta.get(departamento) ?? 0) + 1);
    }
  }
  return cuenta;
}

/**
 * Los identificadores de los operativos con personal del departamento sin aprobar (sin parte
 * vigente o devuelta). El adicional no cuenta (regla 9).
 */
function operativosPendientes(
  calculado: CuadroCalculado,
  departamento: RolDepartamental,
): string[] {
  const adicionales = new Set(
    calculado.operativos.filter((o) => o.origenId !== null).map((o) => o.id),
  );
  const ids = new Set(
    [...calculado.partes.values()]
      .filter(
        (p) =>
          p.departamento === departamento &&
          !adicionales.has(p.operativoId) &&
          p.parte?.estado !== 'APROBADA',
      )
      .map((p) => p.operativoId),
  );
  return calculado.operativos
    .filter((o) => ids.has(o.id))
    .map((o) => o.identificador);
}

function tienePendientes(
  calculado: CuadroCalculado,
  departamento: RolDepartamental,
): boolean {
  return operativosPendientes(calculado, departamento).length > 0;
}

/** Las partes a guardar del departamento, con la huella de este momento. */
function partesAGuardar(
  parte: ParteDelDepartamento,
  calculado: CuadroCalculado,
): ParteAGuardar[] {
  return parte.asignaciones.map((a) => {
    const calculada = calculado.partes.get(a.asignacionId) as ParteCalculada;
    return {
      asignacionId: a.asignacionId,
      operativoId: a.operativoId,
      funcionarioId: a.funcionarioId,
      departamento: calculada.departamento,
      huella: calculada.huella,
    };
  });
}

function suyasIds(parte: ParteDelDepartamento): number[] {
  return parte.asignaciones.map((a) => a.asignacionId);
}

/**
 * La lista del modal debe ser EXACTAMENTE la parte del departamento: una asignación de otro
 * departamento es 403; una que ya no existe, una que falta o una repetida, 409 `PARTE_CAMBIO`.
 */
function exigirLaParte(
  pedidas: readonly number[],
  parte: ParteDelDepartamento,
  calculado: CuadroCalculado,
  departamento: RolDepartamental,
  accion: 'aprobar' | 'devolver',
): void {
  const propias = new Set(suyasIds(parte));
  const ajena = pedidas.find(
    (id) => !propias.has(id) && calculado.partes.has(id),
  );
  if (ajena !== undefined) {
    const suya = (calculado.partes.get(ajena) as ParteCalculada).departamento;
    throw new AutorizacionError(
      CODIGOS_ERROR.ROL_NO_AUTORIZADO,
      `Solo puede ${accion} al personal de ${NOMBRE_ROL[departamento]}: esa persona la aprueba ${NOMBRE_ROL[suya]}.`,
      { departamento, asignacionId: ajena },
    );
  }
  if (
    new Set(pedidas).size !== pedidas.length ||
    pedidas.length !== propias.size ||
    pedidas.some((id) => !propias.has(id))
  ) {
    throw new ReglaNegocioError(
      CODIGOS_ERROR.PARTE_CAMBIO,
      'El personal cambió mientras revisaba: vuelva a cargar la jornada.',
      { departamento },
    );
  }
}

/** Las observaciones por operativo sin resolver de la aprobación. */
function abiertasPorOperativo(
  aprobacion: AprobacionConObservaciones | null,
): number {
  return (aprobacion?.observaciones ?? []).filter(
    (o) => o.operativoId !== null && !o.resuelta,
  ).length;
}
