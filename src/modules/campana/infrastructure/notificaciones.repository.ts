/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Campana de notificaciones
 * Archivo: notificaciones.repository.ts
 * Responsabilidad: Leer y escribir los avisos de la campana (`t_notificacion`).
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-12
 *
 * CICLO DE VIDA (2026-11-19, `docs/PLAN-notificaciones-ciclo-de-vida.md`). Un aviso no se borra al
 * leerlo: guarda `leidaEn` y el motivo (LEIDA, RESUELTA u OBSOLETA). Solo lo borra la retención de
 * 90 días (`borrarAnterioresA`).
 *
 * AJUSTE AL PROTOTIPO (2026-11-19, `docs/PLAN-notificaciones-prototipo-operativos.md`): el aviso
 * nuevo deja obsoletos TODOS los anteriores de su clave y usuario (leídos y resueltos incluidos, D2),
 * cada uno con `reemplazadaPorId`; resolver alcanza también a los ya leídos; y un aviso puede nacer
 * cerrado (el retiro nace RESUELTO y nunca suma a la campana).
 *
 * PANEL COMPACTO (2026-11-23, `docs/PLAN-notificaciones-panel-compacto.md`): cada aviso guarda si pide
 * algo a su destinatario (`requiereAccion`), su jornada y su departamento. El panel lee los 7 días
 * MÁS los pendientes de acción de cualquier antigüedad; «Ver todas», lo que conserva la retención; y
 * la retención (`borrarVencidas`) nunca borra un pendiente de acción.
 */

import { Injectable } from '@nestjs/common';
import {
  MotivoCierreNotificacion,
  type Notificacion,
  type Prisma,
  type RolDepartamental,
  type TipoNotificacion,
} from '@prisma/client';

import { RepositorioPrisma } from '../../../common/persistencia/repositorio-prisma';
import { PrismaService } from '../../../prisma/prisma.service';

type Cliente = Prisma.TransactionClient | PrismaService;

/** Un aviso por crear. */
export interface FilaAvisoNuevo {
  usuarioId: number;
  texto: string;
  enlace: string | null;
  tipo?: TipoNotificacion | null;
  detalle?: string | null;
  clave?: string | null;
  /** Nace cerrado con este motivo (el retiro: RESUELTA). */
  cerradaCon?: MotivoCierreNotificacion | null;
  /** Pide algo a este destinatario (2026-11-23). */
  requiereAccion?: boolean;
  fechaJornada?: Date | null;
  departamento?: RolDepartamental | null;
}

/** Lo que sigue pidiendo una acción: sin leer y con `requiereAccion` (2026-11-23). */
const PENDIENTE_DE_ACCION: Prisma.NotificacionWhereInput = {
  requiereAccion: true,
  leidaEn: null,
};

/** Lo que no es obsoleto: sin motivo (sin leer) o leído / resuelto. */
const NO_OBSOLETA: Prisma.NotificacionWhereInput = {
  OR: [
    { motivoCierre: null },
    { motivoCierre: { not: MotivoCierreNotificacion.OBSOLETA } },
  ],
};

@Injectable()
export class NotificacionesRepository extends RepositorioPrisma {
  constructor(prisma: PrismaService) {
    super(prisma);
  }

  /**
   * Crea los avisos y deja OBSOLETOS los anteriores de esa clave de cada destinatario, apuntando al
   * nuevo (`reemplazadaPorId`): solo queda visible el más reciente de la jornada (o del operativo
   * compartido). `obsoletarDelActor`: quien hizo la acción no recibe el nuevo, pero su anterior de
   * esa clave ya no corresponde (el «parcial» de quien completó el operativo). Todo en una transacción.
   */
  async crear(
    filas: FilaAvisoNuevo[],
    cliente?: Prisma.TransactionClient,
    obsoletarDelActor: {
      clave: string;
      usuarioIds: readonly number[];
    } | null = null,
  ): Promise<void> {
    if (filas.length === 0 && !obsoletarDelActor) return;
    const escribir = async (tx: Cliente): Promise<void> => {
      if (obsoletarDelActor) {
        await this.obsoletarAnteriores(
          tx,
          obsoletarDelActor.clave,
          obsoletarDelActor.usuarioIds,
          null,
        );
      }
      if (filas.length === 0) return;
      const ahora = new Date();
      const creadas = await tx.notificacion.createManyAndReturn({
        data: filas.map(({ cerradaCon, ...fila }) => ({
          ...fila,
          ...(cerradaCon ? { leidaEn: ahora, motivoCierre: cerradaCon } : {}),
        })),
        select: { id: true, usuarioId: true, clave: true },
      });
      for (const nueva of creadas) {
        if (!nueva.clave) continue;
        await this.obsoletarAnteriores(
          tx,
          nueva.clave,
          [nueva.usuarioId],
          nueva.id,
        );
      }
    };
    if (cliente) return escribir(cliente);
    await this.prisma.$transaction((tx) => escribir(tx));
  }

  /**
   * Los avisos de esa clave y usuarios, anteriores a `nuevaId` (o todos, sin ella) y no obsoletos,
   * pasan a OBSOLETOS: los sin leer toman `leidaEn` ahora; los ya leídos conservan su fecha.
   */
  private async obsoletarAnteriores(
    cliente: Cliente,
    clave: string,
    usuarioIds: readonly number[],
    nuevaId: number | null,
  ): Promise<void> {
    if (usuarioIds.length === 0) return;
    const donde: Prisma.NotificacionWhereInput = {
      clave,
      usuarioId: { in: [...usuarioIds] },
      ...(nuevaId !== null ? { id: { lt: nuevaId } } : {}),
      ...NO_OBSOLETA,
    };
    await cliente.notificacion.updateMany({
      where: { ...donde, leidaEn: null },
      data: { leidaEn: new Date() },
    });
    await cliente.notificacion.updateMany({
      where: donde,
      data: {
        motivoCierre: MotivoCierreNotificacion.OBSOLETA,
        reemplazadaPorId: nuevaId,
      },
    });
  }

  /**
   * Los avisos de esa clave y esos tipos, de cualquier usuario, que siguen sin leer o solo leídos,
   * pasan a RESUELTOS (ya no piden acción). Los sin leer toman `leidaEn` ahora.
   */
  async resolver(
    clave: string,
    tipos: readonly TipoNotificacion[],
    cliente: Cliente = this.prisma,
  ): Promise<number> {
    if (tipos.length === 0) return 0;
    const donde: Prisma.NotificacionWhereInput = {
      clave,
      tipo: { in: [...tipos] },
      OR: [
        { motivoCierre: null },
        { motivoCierre: MotivoCierreNotificacion.LEIDA },
      ],
    };
    await cliente.notificacion.updateMany({
      where: { ...donde, leidaEn: null },
      data: { leidaEn: new Date() },
    });
    const { count } = await cliente.notificacion.updateMany({
      where: donde,
      data: { motivoCierre: MotivoCierreNotificacion.RESUELTA },
    });
    return count;
  }

  /**
   * El panel: lo no obsoleto desde `desde` y los pendientes de acción de cualquier antigüedad
   * (2026-11-23), los más recientes primero. Sin tope: el servicio arma las secciones y corta.
   */
  async panel(usuarioId: number, desde: Date): Promise<Notificacion[]> {
    return this.prisma.notificacion.findMany({
      where: {
        usuarioId,
        AND: [
          NO_OBSOLETA,
          { OR: [{ creadaEn: { gte: desde } }, PENDIENTE_DE_ACCION] },
        ],
      },
      orderBy: [{ creadaEn: 'desc' }, { id: 'desc' }],
    });
  }

  /** Los obsoletos del usuario con esas claves: los «anteriores» de cada aviso del panel. */
  async obsoletosDe(
    usuarioId: number,
    claves: readonly string[],
  ): Promise<Notificacion[]> {
    if (claves.length === 0) return [];
    return this.prisma.notificacion.findMany({
      where: {
        usuarioId,
        clave: { in: [...claves] },
        motivoCierre: MotivoCierreNotificacion.OBSOLETA,
      },
      orderBy: [{ creadaEn: 'desc' }, { id: 'desc' }],
    });
  }

  /**
   * «Ver todas» (2026-11-23): todo lo del usuario desde `desde` (lo que conserva la retención) más
   * los pendientes de acción más antiguos, obsoletos incluidos. El servicio agrupa, filtra y pagina.
   */
  async historial(usuarioId: number, desde: Date): Promise<Notificacion[]> {
    return this.prisma.notificacion.findMany({
      where: {
        usuarioId,
        OR: [{ creadaEn: { gte: desde } }, PENDIENTE_DE_ACCION],
      },
      orderBy: [{ creadaEn: 'desc' }, { id: 'desc' }],
    });
  }

  /** Un aviso del usuario; `null` si no existe o es de otro. */
  async delUsuario(
    usuarioId: number,
    id: number,
  ): Promise<Notificacion | null> {
    const [fila] = await this.prisma.notificacion.findMany({
      where: { id, usuarioId },
      take: 1,
    });
    return fila ?? null;
  }

  /** Las sin leer del usuario; con `ids`, solo esas (y siempre suyas: un id ajeno no se toca). */
  async marcarLeidas(
    usuarioId: number,
    ids?: readonly number[],
  ): Promise<number> {
    const { count } = await this.prisma.notificacion.updateMany({
      where: {
        usuarioId,
        leidaEn: null,
        ...(ids ? { id: { in: [...ids] } } : {}),
      },
      data: {
        leidaEn: new Date(),
        motivoCierre: MotivoCierreNotificacion.LEIDA,
      },
    });
    return count;
  }

  /**
   * Retención (2026-11-23): borra lo creado antes de `limite` salvo los pendientes de acción, que
   * siguen hasta resolverse. No toca el Historial de la jornada (otra tabla, sin FK a esta).
   */
  async borrarVencidas(limite: Date): Promise<number> {
    const { count } = await this.prisma.notificacion.deleteMany({
      where: {
        creadaEn: { lt: limite },
        OR: [{ requiereAccion: false }, { leidaEn: { not: null } }],
      },
    });
    return count;
  }
}
