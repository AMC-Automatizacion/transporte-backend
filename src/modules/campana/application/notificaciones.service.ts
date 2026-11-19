/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Campana de notificaciones
 * Archivo: notificaciones.service.ts
 * Responsabilidad: Emitir avisos a usuarios, cerrarlos cuando ya no piden acción y servirlos a la
 *   campana de la barra superior.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-12
 *
 * LA CAMPANA DEJA DE ESTAR VACÍA (2026-11-12). Los canales NOT-01 a NOT-07 siguen pendientes de
 * definición; el primero que llega es la aprobación de la Jornada del Día. Cada aviso es de UN
 * usuario —no de un rol—: lo que uno lee no se marca leído para los demás.
 *
 * CICLO DE VIDA (2026-11-19, `docs/PLAN-notificaciones-ciclo-de-vida.md`):
 *   · leída: el clic o «Marcar todas» guarda `leidaEn` (motivo LEIDA); no se borra;
 *   · obsoleta: un aviso nuevo con la misma clave deja obsoletos los anteriores sin leer de ese
 *     usuario (solo queda sin leer el más reciente); en el panel van bajo el nuevo como «anteriores»;
 *   · resuelta: `resolver` cierra los que ya no piden acción (la devuelta al reenviar, el envío al
 *     aprobar o devolver);
 *   · retención: el panel muestra 7 días (máx. 50), «Ver todas» pagina el resto y el job de
 *     `RetencionNotificacionesService` borra lo de más de 90 días.
 *
 * Emitir no debe tumbar la acción que lo origina: quien llama lo hace DESPUÉS de confirmar su
 * transacción, y un fallo aquí se registra y se sigue.
 */

import { Injectable } from '@nestjs/common';
import type {
  MotivoCierreNotificacion,
  Notificacion,
  Prisma,
  TipoNotificacion,
} from '@prisma/client';

import { LoggerService } from '../../../common/logger/logger.service';
import { NotificacionesRepository } from '../infrastructure/notificaciones.repository';

/** Días que muestra el panel de la campana. */
export const DIAS_DEL_PANEL = 7;
/** Avisos que muestra el panel, como mucho. */
export const LIMITE_DEL_PANEL = 50;
/** Avisos por página de «Ver todas», como mucho. */
export const TAMANO_MAXIMO_PAGINA = 50;

const UN_DIA_MS = 24 * 60 * 60 * 1000;

/** Un aviso anterior de la misma clave, ya obsoleto, bajo el aviso que lo reemplazó. */
export interface AvisoAnterior {
  id: number;
  texto: string;
  tipo: TipoNotificacion | null;
  creadaEn: string;
}

/** Un aviso de la campana, tal como lo lee la pantalla. */
export interface AvisoCampana {
  id: number;
  texto: string;
  enlace: string | null;
  /** `leidaEn !== null`. */
  leida: boolean;
  leidaEn: string | null;
  /** Por qué dejó de estar sin leer (2026-11-19); `null` si sigue sin leer. */
  motivoCierre: MotivoCierreNotificacion | null;
  creadaEn: string;
  /** El icono y el color (2026-11-19); `null` en los avisos anteriores. */
  tipo: TipoNotificacion | null;
  /** La segunda línea: «DMIT · Instrucción · jornada 20/11 · «motivo»». */
  detalle: string | null;
  /** Solo en el panel: los obsoletos de la misma clave, del más reciente al más antiguo. */
  anteriores: AvisoAnterior[];
}

/** `GET /campana`: los avisos de 7 días, cuántos sin leer y cuántos más antiguos. */
export interface PanelCampana {
  avisos: AvisoCampana[];
  sinLeer: number;
  masAntiguas: number;
}

/** `GET /campana/todas`: una página de todos los avisos del usuario. */
export interface PaginaCampana {
  items: AvisoCampana[];
  total: number;
  pagina: number;
  paginas: number;
}

/**
 * Un aviso nuevo (2026-11-19). `excluir`: quien hizo la acción no recibe su propio aviso. `clave`:
 * agrupa los avisos de una jornada y departamento («jornada:<fecha>:<dep>») o de un operativo
 * compartido; el nuevo deja obsoletos los anteriores sin leer de esa clave, también los de quien
 * hizo la acción.
 */
export interface AvisoNuevo {
  texto: string;
  enlace?: string | null;
  tipo?: TipoNotificacion | null;
  detalle?: string | null;
  clave?: string | null;
  excluir?: number | null;
  /**
   * Con `clave` y `excluir`: el anterior de esa clave de quien hizo la acción también queda
   * obsoleto aunque no reciba el nuevo (el «parcial» de quien completó el operativo compartido).
   * En la jornada NO se usa: el envío que el Aprobador resolvió debe seguir a la vista como «Resuelta».
   */
  obsoletarDelActor?: boolean;
  /** Nace cerrado con este motivo: el retiro nace RESUELTO y nunca suma a la campana (2026-11-19). */
  cerradaCon?: MotivoCierreNotificacion | null;
}

/** El instante desde el que cuenta el panel. */
export function inicioDelPanel(ahora: Date): Date {
  return new Date(ahora.getTime() - DIAS_DEL_PANEL * UN_DIA_MS);
}

/**
 * Cada obsoleto va bajo el aviso más antiguo del panel, de su misma clave, creado después que él:
 * el que lo reemplazó, o uno posterior si ese también quedó obsoleto. Pura.
 */
export function anterioresPorAviso(
  panel: readonly Pick<Notificacion, 'id' | 'clave' | 'creadaEn'>[],
  obsoletos: readonly Notificacion[],
): Map<number, Notificacion[]> {
  const resultado = new Map<number, Notificacion[]>();
  for (const obsoleto of obsoletos) {
    const destino = panel
      .filter(
        (aviso) =>
          aviso.clave === obsoleto.clave &&
          (aviso.creadaEn.getTime() > obsoleto.creadaEn.getTime() ||
            (aviso.creadaEn.getTime() === obsoleto.creadaEn.getTime() &&
              aviso.id > obsoleto.id)),
      )
      .sort(
        (a, b) => a.creadaEn.getTime() - b.creadaEn.getTime() || a.id - b.id,
      )[0];
    if (!destino) continue;
    resultado.set(destino.id, [...(resultado.get(destino.id) ?? []), obsoleto]);
  }
  return resultado;
}

function aAviso(
  fila: Notificacion,
  anteriores: readonly Notificacion[] = [],
): AvisoCampana {
  return {
    id: fila.id,
    texto: fila.texto,
    enlace: fila.enlace,
    leida: fila.leidaEn !== null,
    leidaEn: fila.leidaEn?.toISOString() ?? null,
    motivoCierre: fila.motivoCierre ?? null,
    creadaEn: fila.creadaEn.toISOString(),
    tipo: fila.tipo ?? null,
    detalle: fila.detalle ?? null,
    anteriores: anteriores.map((a) => ({
      id: a.id,
      texto: a.texto,
      tipo: a.tipo ?? null,
      creadaEn: a.creadaEn.toISOString(),
    })),
  };
}

@Injectable()
export class NotificacionesService {
  constructor(
    private readonly repositorio: NotificacionesRepository,
    private readonly logger: LoggerService,
  ) {}

  /** Un mismo aviso a varios usuarios (sin repetir y sin quien hizo la acción). */
  async notificar(
    usuarioIds: readonly number[],
    aviso: AvisoNuevo | string,
    enlace: string | null = null,
    cliente?: Prisma.TransactionClient,
  ): Promise<void> {
    const datos: AvisoNuevo =
      typeof aviso === 'string' ? { texto: aviso, enlace } : aviso;
    const texto = datos.texto;
    const unicos = [...new Set(usuarioIds)].filter(
      (id) => id !== datos.excluir,
    );
    try {
      // Quien hizo la acción no recibe el aviso nuevo; con `obsoletarDelActor`, su anterior con la
      // misma clave ya no corresponde: Salazar completó el operativo y su «parcial» queda obsoleto.
      const delActor =
        datos.obsoletarDelActor && datos.clave && datos.excluir != null
          ? { clave: datos.clave, usuarioIds: [datos.excluir] }
          : null;
      await this.repositorio.crear(
        unicos.map((usuarioId) => ({
          usuarioId,
          texto,
          enlace: datos.enlace ?? null,
          tipo: datos.tipo ?? null,
          detalle: datos.detalle ?? null,
          clave: datos.clave ?? null,
          cerradaCon: datos.cerradaCon ?? null,
        })),
        cliente,
        delActor,
      );
    } catch (error) {
      this.logger.error('No se pudo emitir el aviso de la campana', {
        texto,
        destinatarios: unicos.length,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  /**
   * Cierra como RESUELTOS los avisos de esa clave y esos tipos que siguen sin leer o solo leídos, de
   * todos los usuarios: ya no piden acción (la devuelta al reenviar; el envío al retirar, aprobar o
   * devolver). Como emitir, un fallo se registra y no tumba la acción.
   */
  async resolver(
    clave: string,
    tipos: readonly TipoNotificacion[],
  ): Promise<void> {
    try {
      await this.repositorio.resolver(clave, tipos);
    } catch (error) {
      this.logger.error('No se pudieron resolver los avisos de la campana', {
        clave,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  /** El panel: 7 días, como mucho 50, sin obsoletos sueltos (van como `anteriores`). */
  async listar(usuarioId: number, ahora = new Date()): Promise<PanelCampana> {
    const desde = inicioDelPanel(ahora);
    const [filas, sinLeer, masAntiguas] = await Promise.all([
      this.repositorio.panel(usuarioId, desde, LIMITE_DEL_PANEL),
      this.repositorio.contarSinLeer(usuarioId, desde),
      this.repositorio.contarAnteriores(usuarioId, desde),
    ]);
    const claves = [
      ...new Set(filas.map((f) => f.clave).filter((c): c is string => !!c)),
    ];
    const obsoletos = await this.repositorio.obsoletosDe(usuarioId, claves);
    const anteriores = anterioresPorAviso(filas, obsoletos);
    return {
      avisos: filas.map((fila) => aAviso(fila, anteriores.get(fila.id))),
      sinLeer,
      masAntiguas,
    };
  }

  /** «Ver todas»: una página de todos los avisos (90 días), con su estado. */
  async todas(
    usuarioId: number,
    pagina = 1,
    tamano = TAMANO_MAXIMO_PAGINA,
  ): Promise<PaginaCampana> {
    const porPagina = Math.min(Math.max(1, tamano), TAMANO_MAXIMO_PAGINA);
    const numero = Math.max(1, pagina);
    const { filas, total } = await this.repositorio.pagina(
      usuarioId,
      (numero - 1) * porPagina,
      porPagina,
    );
    return {
      items: filas.map((fila) => aAviso(fila)),
      total,
      pagina: numero,
      paginas: Math.max(1, Math.ceil(total / porPagina)),
    };
  }

  /** Todas las del usuario, o solo `ids` (de las suyas) si llegan (2026-11-13). */
  async marcarLeidas(
    usuarioId: number,
    ids?: readonly number[],
  ): Promise<{ marcadas: number }> {
    return { marcadas: await this.repositorio.marcarLeidas(usuarioId, ids) };
  }
}
