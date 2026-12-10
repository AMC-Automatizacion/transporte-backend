/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Aprobación de la Jornada del Día
 * Archivo: aprobacion.repository.ts
 * Responsabilidad: Leer y escribir la aprobación, sus observaciones y su historial.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-12
 *
 * No consulta `CuadroDiarioService` a propósito: el módulo de cuadros depende de éste para cerrar
 * (los departamentos sin aprobar), y al revés sería una dependencia circular. Aquí solo se lee
 * el cuadro por su fecha.
 */

import { Injectable } from '@nestjs/common';
import {
  RolDepartamental,
  type AccionAprobacion,
  type EstadoParte,
  type CuadroDiario,
  type EstadoAprobacion,
  type JornadaAprobacion,
  type JornadaAprobacionEvento,
  type JornadaObservacion,
  type Prisma,
} from '@prisma/client';

import { RepositorioPrisma } from '../../../common/persistencia/repositorio-prisma';
import type { CandidatoAporte } from '../../cuadro-diario/domain/aporte-compartido';
import type { CandidatoPersonalMinimo } from '../domain/personal-minimo';
import {
  DEPARTAMENTO_QUE_APRUEBA,
  ROLES_APROBADOR,
  rolAprobadorDe,
} from '../../../common/roles/catalogo-roles';
import { PrismaService } from '../../../prisma/prisma.service';

type Cliente = Prisma.TransactionClient | PrismaService;

/** La aprobación con sus observaciones, como la leen la pantalla y la política. */
export type AprobacionConObservaciones = JornadaAprobacion & {
  observaciones: JornadaObservacion[];
};

/** Una persona, para nombrarla y para avisarle. */
export interface Persona {
  id: number;
  nombre: string;
}

/**
 * Un operativo vigente del cuadro con lo que la aprobación por persona lee (2026-11-19): los datos
 * comunes de la huella, su formulario con los roles y el personal con su parte.
 */
const SELECCION_OPERATIVO_PARTES = {
  id: true,
  identificador: true,
  grupoRegistro: true,
  origenId: true,
  creadoPorRol: true,
  formularioId: true,
  horaInicio: true,
  horaFin: true,
  puntoEncuentroId: true,
  puntoLibre: true,
  tipoControlId: true,
  tipoLibre: true,
  tipoTransporte: true,
  esMacrooperativo: true,
  zonales: { select: { zonalId: true } },
  instituciones: { select: { institucionId: true } },
  tiposControl: { select: { tipoId: true } },
  formulario: {
    select: { numero: true, nombre: true, roles: { select: { rol: true } } },
  },
  personal: {
    select: {
      id: true,
      funcionarioId: true,
      horaInicio: true,
      horaFin: true,
      departamento: true,
      funcionario: { select: { apellidos: true, nombres: true } },
      aprobacionParte: {
        select: { estado: true, fecha: true, huella: true },
      },
    },
    orderBy: [{ esResponsable: 'desc' }, { id: 'asc' }],
  },
} satisfies Prisma.OperativoSelect;

export type OperativoConPartes = Prisma.OperativoGetPayload<{
  select: typeof SELECCION_OPERATIVO_PARTES;
}>;

/** Una parte que se guarda: la asignación, su departamento y la huella de lo aprobado. */
export interface ParteAGuardar {
  asignacionId: number;
  operativoId: number;
  funcionarioId: number;
  departamento: RolDepartamental;
  huella: string;
}

@Injectable()
export class AprobacionRepository extends RepositorioPrisma {
  constructor(prisma: PrismaService) {
    super(prisma);
  }

  async cuadroPorFecha(fecha: Date): Promise<CuadroDiario | null> {
    return this.prisma.cuadroDiario.findUnique({ where: { fecha } });
  }

  /** Los departamentos con al menos un Aprobador activo: los únicos sujetos al flujo. */
  async departamentosConAprobador(): Promise<Set<RolDepartamental>> {
    const filas = await this.prisma.usuarioRol.findMany({
      where: { rol: { in: ROLES_APROBADOR }, usuario: { activo: true } },
      select: { rol: true },
      distinct: ['rol'],
    });
    return new Set(
      filas
        .map((fila) => DEPARTAMENTO_QUE_APRUEBA[fila.rol])
        .filter((d): d is RolDepartamental => d !== undefined),
    );
  }

  /** Los Aprobadores activos de un departamento. */
  async aprobadoresDe(departamento: RolDepartamental): Promise<Persona[]> {
    const rol = rolAprobadorDe(departamento);
    if (!rol) return [];
    return this.prisma.usuario.findMany({
      where: { activo: true, roles: { some: { rol } } },
      select: { id: true, nombre: true },
      orderBy: { nombre: 'asc' },
    });
  }

  /**
   * Los Aprobadores activos de cada departamento, en UNA consulta (2026-11-18): las pestañas de la
   * Jornada dicen a quién se enviará cada una.
   */
  async aprobadoresPorDepartamento(): Promise<
    Map<RolDepartamental, Persona[]>
  > {
    const filas = await this.prisma.usuarioRol.findMany({
      where: { rol: { in: ROLES_APROBADOR }, usuario: { activo: true } },
      select: { rol: true, usuario: { select: { id: true, nombre: true } } },
      orderBy: { usuario: { nombre: 'asc' } },
    });
    const porDepartamento = new Map<RolDepartamental, Persona[]>();
    for (const fila of filas) {
      const departamento = DEPARTAMENTO_QUE_APRUEBA[fila.rol];
      if (!departamento) continue;
      porDepartamento.set(departamento, [
        ...(porDepartamento.get(departamento) ?? []),
        fila.usuario,
      ]);
    }
    return porDepartamento;
  }

  /**
   * Los envíos, devoluciones y reaperturas de esas aprobaciones, el más reciente primero
   * (2026-11-18): de ahí salen «En revisión desde HH:MM» y «Devuelta por …».
   */
  async ultimosEventos(
    aprobacionIds: readonly number[],
  ): Promise<JornadaAprobacionEvento[]> {
    if (aprobacionIds.length === 0) return [];
    return this.prisma.jornadaAprobacionEvento.findMany({
      where: {
        aprobacionId: { in: [...aprobacionIds] },
        accion: { in: ['ENVIAR', 'REENVIAR', 'DEVOLVER', 'REABRIR'] },
      },
      orderBy: { momento: 'desc' },
    });
  }

  /** Cuántas veces se envió (o reenvió) la jornada del departamento: el «envío N» del aviso. */
  async cuantosEnvios(
    cuadroId: number,
    departamento: RolDepartamental,
  ): Promise<number> {
    return this.prisma.jornadaAprobacionEvento.count({
      where: {
        accion: { in: ['ENVIAR', 'REENVIAR'] },
        aprobacion: { cuadroId, departamento },
      },
    });
  }

  /** Quienes llenan la jornada del departamento: las cuentas activas con ese rol. */
  async quienesLlenan(departamento: RolDepartamental): Promise<Persona[]> {
    return this.prisma.usuario.findMany({
      where: { activo: true, roles: { some: { rol: departamento } } },
      select: { id: true, nombre: true },
    });
  }

  /** La Dirección: los usuarios activos con el rol DIRECTOR (avisos de la campana, 2026-11-19). */
  async direccion(): Promise<Persona[]> {
    return this.quienesLlenan(RolDepartamental.DIRECTOR);
  }

  async nombres(ids: readonly number[]): Promise<Map<number, string>> {
    if (ids.length === 0) return new Map();
    const filas = await this.prisma.usuario.findMany({
      where: { id: { in: [...new Set(ids)] } },
      select: { id: true, nombre: true },
    });
    return new Map(filas.map((fila) => [fila.id, fila.nombre]));
  }

  async obtener(
    cuadroId: number,
    departamento: RolDepartamental,
    cliente: Cliente = this.prisma,
  ): Promise<AprobacionConObservaciones | null> {
    return cliente.jornadaAprobacion.findUnique({
      where: { cuadroId_departamento: { cuadroId, departamento } },
      include: { observaciones: { orderBy: { creadaEn: 'asc' } } },
    });
  }

  /** Las aprobaciones de un cuadro, una por departamento que tenga fila. */
  async delCuadro(cuadroId: number): Promise<JornadaAprobacion[]> {
    return this.prisma.jornadaAprobacion.findMany({ where: { cuadroId } });
  }

  /** ¿El departamento tiene alguna jornada DEVUELTA en un cuadro todavía abierto? */
  async hayDevueltaAbierta(departamento: RolDepartamental): Promise<boolean> {
    const fila = await this.prisma.jornadaAprobacion.findFirst({
      where: {
        departamento,
        estado: 'DEVUELTO',
        cuadro: { estado: { not: 'CERRADO' } },
      },
      select: { id: true },
    });
    return fila !== null;
  }

  /**
   * Aplica una transición: el estado, el evento del historial y, al devolver, la observación
   * general. Todo en la misma transacción que la auditoría.
   */
  async transicionar(
    cliente: Prisma.TransactionClient,
    datos: {
      cuadroId: number;
      departamento: RolDepartamental;
      anterior: EstadoAprobacion;
      nuevo: EstadoAprobacion;
      accion: AccionAprobacion;
      usuarioId: number;
      usuarioNombre: string;
      rol: RolDepartamental;
      comentario: string | null;
      observacionGeneral: string | null;
      /** Las alertas del panel incluidas al devolver (2026-12-09), con la observación general. */
      alertasDevolucion?: { tipo: string; operativos: string[] }[] | null;
    },
  ): Promise<JornadaAprobacion> {
    const aprobado = datos.nuevo === 'APROBADO';
    const aprobacion = await cliente.jornadaAprobacion.upsert({
      where: {
        cuadroId_departamento: {
          cuadroId: datos.cuadroId,
          departamento: datos.departamento,
        },
      },
      create: {
        cuadroId: datos.cuadroId,
        departamento: datos.departamento,
        estado: datos.nuevo,
      },
      update: {
        estado: datos.nuevo,
        aprobadoPor: aprobado ? datos.usuarioId : null,
        aprobadoEn: aprobado ? new Date() : null,
      },
    });

    await cliente.jornadaAprobacionEvento.create({
      data: {
        aprobacionId: aprobacion.id,
        accion: datos.accion,
        estadoAnterior: datos.anterior,
        estadoNuevo: datos.nuevo,
        usuarioId: datos.usuarioId,
        usuarioNombre: datos.usuarioNombre,
        rol: datos.rol,
        departamento: datos.departamento,
        comentario: datos.comentario,
      },
    });

    if (datos.observacionGeneral) {
      await cliente.jornadaObservacion.create({
        data: {
          aprobacionId: aprobacion.id,
          operativoId: null,
          autor: datos.usuarioId,
          texto: datos.observacionGeneral,
          ...(datos.alertasDevolucion
            ? { alertas: datos.alertasDevolucion }
            : {}),
        },
      });
    }

    return aprobacion;
  }

  /** La aprobación EN BORRADOR, creada si no existía: las observaciones cuelgan de ella. */
  async asegurar(
    cuadroId: number,
    departamento: RolDepartamental,
  ): Promise<JornadaAprobacion> {
    return this.prisma.jornadaAprobacion.upsert({
      where: { cuadroId_departamento: { cuadroId, departamento } },
      create: { cuadroId, departamento },
      update: {},
    });
  }

  /**
   * Los operativos vigentes del cuadro con su personal y su parte (2026-11-19). UNA consulta: la
   * atribución, la huella y el estado compartido se calculan en memoria (`partes-vigentes.ts`).
   */
  async operativosConPartes(
    cuadroId: number,
    cliente: Cliente = this.prisma,
  ): Promise<OperativoConPartes[]> {
    return cliente.operativo.findMany({
      where: { cuadroId, activo: true },
      select: SELECCION_OPERATIVO_PARTES,
      orderBy: { identificador: 'asc' },
    });
  }

  /**
   * Guarda las partes de un departamento con un estado (aprobar o devolver): reemplaza las filas
   * de esas asignaciones. En la transacción de la transición.
   */
  async guardarPartes(
    cliente: Prisma.TransactionClient,
    aprobacionId: number,
    partes: readonly ParteAGuardar[],
    estado: EstadoParte,
    usuarioId: number,
  ): Promise<void> {
    if (partes.length === 0) return;
    await cliente.jornadaAprobacionAsignacion.deleteMany({
      where: { asignacionId: { in: partes.map((p) => p.asignacionId) } },
    });
    await cliente.jornadaAprobacionAsignacion.createMany({
      data: partes.map((p) => ({ ...p, aprobacionId, estado, usuarioId })),
    });
  }

  /** Borra las partes de la aprobación (todas, o solo las de un estado): vuelven a pendiente. */
  async borrarPartes(
    cliente: Prisma.TransactionClient,
    aprobacionId: number,
    estado?: EstadoParte,
  ): Promise<void> {
    await cliente.jornadaAprobacionAsignacion.deleteMany({
      where: { aprobacionId, ...(estado ? { estado } : {}) },
    });
  }

  /** Borra las partes vencidas (su huella cambió): la reconciliación. */
  async borrarPartesDe(
    cliente: Prisma.TransactionClient,
    asignacionIds: readonly number[],
  ): Promise<void> {
    if (asignacionIds.length === 0) return;
    await cliente.jornadaAprobacionAsignacion.deleteMany({
      where: { asignacionId: { in: [...asignacionIds] } },
    });
  }

  /** Pone la huella actual a las partes que la migración creó sin ella. */
  async completarHuellas(
    cliente: Prisma.TransactionClient,
    huellas: readonly { asignacionId: number; huella: string }[],
  ): Promise<void> {
    for (const { asignacionId, huella } of huellas) {
      await cliente.jornadaAprobacionAsignacion.updateMany({
        where: { asignacionId, huella: null },
        data: { huella },
      });
    }
  }

  /**
   * Los cuadros abiertos desde `desde` con algo que reconciliar: una jornada APROBADA o partes
   * guardadas (2026-11-19).
   */
  async cuadrosPorReconciliar(
    desde: Date,
  ): Promise<{ id: number; fecha: Date }[]> {
    return this.prisma.cuadroDiario.findMany({
      where: {
        fecha: { gte: desde },
        estado: { not: 'CERRADO' },
        aprobaciones: {
          some: { OR: [{ estado: 'APROBADO' }, { partes: { some: {} } }] },
        },
      },
      select: { id: true, fecha: true },
    });
  }

  /**
   * La transición que hace el sistema, no una persona: una parte aprobada volvió a pendiente.
   * Estado y evento CAMBIO_POSTERIOR con usuario 0 «Sistema», en la transacción del llamador.
   */
  async volverARevision(
    cliente: Prisma.TransactionClient,
    aprobacionId: number,
    departamento: RolDepartamental,
    comentario: string,
  ): Promise<void> {
    await cliente.jornadaAprobacion.update({
      where: { id: aprobacionId },
      data: { estado: 'EN_REVISION', aprobadoPor: null, aprobadoEn: null },
    });
    await cliente.jornadaAprobacionEvento.create({
      data: {
        aprobacionId,
        accion: 'CAMBIO_POSTERIOR',
        estadoAnterior: 'APROBADO',
        estadoNuevo: 'EN_REVISION',
        usuarioId: 0,
        usuarioNombre: 'Sistema',
        rol: departamento,
        departamento,
        comentario,
      },
    });
  }

  /**
   * Los operativos del cuadro en formularios con un departamento que APORTA, con lo justo para
   * `faltantesDeAporte` (2026-11-16). Es la misma lectura que el cierre del cuadro
   * (`CuadroDiarioRepository.operativosSinAporteCompartido`), por cuadro y no por fecha.
   */
  /**
   * PERSONAL MÍNIMO (2026-12-08): los operativos vigentes del cuadro en los formularios que posee
   * `departamento`, con cuántas personas tienen. Una consulta; la regla es `personal-minimo.ts`.
   */
  async candidatosDePersonalMinimo(
    cuadroId: number,
    departamento: RolDepartamental,
  ): Promise<CandidatoPersonalMinimo[]> {
    const filas = await this.prisma.operativo.findMany({
      where: { activo: true, cuadroId, formulario: { rolDueno: departamento } },
      select: {
        identificador: true,
        grupoRegistro: true,
        origenId: true,
        formulario: { select: { variosPorPersona: true, rolDueno: true } },
        _count: { select: { personal: true } },
      },
      orderBy: { identificador: 'asc' },
    });
    return filas.map(({ _count, ...operativo }) => ({
      ...operativo,
      personas: _count.personal,
    }));
  }

  async candidatosDeAporte(
    cuadroId: number,
  ): Promise<CandidatoAporte<RolDepartamental>[]> {
    return this.prisma.operativo.findMany({
      where: {
        activo: true,
        cuadroId,
        formulario: { roles: { some: { acceso: 'APORTA' } } },
      },
      select: {
        identificador: true,
        grupoRegistro: true,
        origenId: true,
        creadoPorRol: true,
        formulario: {
          select: {
            nombre: true,
            variosPorPersona: true,
            roles: { where: { acceso: 'APORTA' }, select: { rol: true } },
          },
        },
        personal: { select: { asignadoPorRol: true } },
      },
      orderBy: { identificador: 'asc' },
    });
  }

  async crearObservacion(datos: {
    aprobacionId: number;
    operativoId: number;
    funcionarioId: number | null;
    autor: number;
    texto: string;
  }): Promise<JornadaObservacion> {
    return this.prisma.jornadaObservacion.create({ data: datos });
  }

  async observacion(
    id: number,
  ): Promise<(JornadaObservacion & { aprobacion: JornadaAprobacion }) | null> {
    return this.prisma.jornadaObservacion.findUnique({
      where: { id },
      include: { aprobacion: true },
    });
  }

  async resolverObservacion(
    id: number,
    usuarioId: number,
  ): Promise<JornadaObservacion> {
    return this.prisma.jornadaObservacion.update({
      where: { id },
      data: { resuelta: true, resueltaPor: usuarioId, resueltaEn: new Date() },
    });
  }

  /** Quién hizo el último envío (o reenvío) de la jornada: la separación de funciones lo mira. */
  async ultimoEnvio(aprobacionId: number): Promise<number | null> {
    const evento = await this.prisma.jornadaAprobacionEvento.findFirst({
      where: { aprobacionId, accion: { in: ['ENVIAR', 'REENVIAR'] } },
      orderBy: { momento: 'desc' },
      select: { usuarioId: true },
    });
    return evento?.usuarioId ?? null;
  }

  /**
   * Los operativos con alguna escritura en `t_auditoria` después de `desde` (2026-11-19): los
   * «editados» desde la última devolución o reapertura. Usa `idx_auditoria_operativo`.
   */
  async editadosDesde(
    operativoIds: readonly number[],
    desde: Date,
  ): Promise<Set<number>> {
    if (operativoIds.length === 0) return new Set();
    const filas = await this.prisma.auditoria.findMany({
      where: { operativoId: { in: [...operativoIds] }, momento: { gt: desde } },
      select: { operativoId: true },
      distinct: ['operativoId'],
    });
    return new Set(
      filas
        .map((fila) => fila.operativoId)
        .filter((id): id is number => id !== null),
    );
  }

  /**
   * Un evento de «Sistema» en el historial del departamento (2026-11-19): un operativo compartido
   * quedó con aprobación parcial o aprobado por todos. No cambia el estado de la jornada.
   */
  async registrarEventoSistema(
    aprobacionId: number,
    departamento: RolDepartamental,
    estado: EstadoAprobacion,
    accion: 'APROBACION_PARCIAL' | 'APROBADO_POR_TODOS',
    comentario: string,
  ): Promise<void> {
    await this.prisma.jornadaAprobacionEvento.create({
      data: {
        aprobacionId,
        accion,
        estadoAnterior: estado,
        estadoNuevo: estado,
        usuarioId: 0,
        usuarioNombre: 'Sistema',
        rol: departamento,
        departamento,
        comentario,
      },
    });
  }

  async eventos(aprobacionId: number): Promise<JornadaAprobacionEvento[]> {
    return this.prisma.jornadaAprobacionEvento.findMany({
      where: { aprobacionId },
      orderBy: { momento: 'desc' },
    });
  }
}
