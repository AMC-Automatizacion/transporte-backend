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
 *   · obsoleta: un aviso nuevo con la misma clave deja obsoletos los anteriores de ese usuario (solo
 *     queda a la vista el más reciente); en el panel cuentan como sus eventos (×N);
 *   · resuelta: `resolver` cierra los que ya no piden acción (la devuelta al reenviar, el envío al
 *     aprobar o devolver).
 *
 * PANEL COMPACTO (2026-11-23, `docs/PLAN-notificaciones-panel-compacto.md`):
 *   · cada aviso guarda si pide algo a SU destinatario (`requiereAccionPara`), su jornada y su
 *     departamento (de la clave, o explícito);
 *   · el panel (`listar`) tiene tres secciones y como mucho 15 filas (`armarPanel`);
 *   · «Ver todas» (`todas`) agrupa por semana, filtra y pagina (`armarPagina`) sobre lo que conserva
 *     la retención (`NOTIFICACIONES_RETENCION_DIAS`, siembra 30);
 *   · `marcarLeida` marca un aviso del usuario (404 si no es suyo).
 *
 * Emitir no debe tumbar la acción que lo origina: quien llama lo hace DESPUÉS de confirmar su
 * transacción, y un fallo aquí se registra y se sigue.
 */

import { Injectable } from '@nestjs/common';
import type {
  MotivoCierreNotificacion,
  Prisma,
  RolDepartamental,
  TipoNotificacion,
} from '@prisma/client';

import { RecursoNoEncontradoError } from '../../../common/errors/errores-dominio';
import { LoggerService } from '../../../common/logger/logger.service';
import { ParametroPoliticaService } from '../../configuracion/application/parametro-politica.service';
import { NotificacionesRepository } from '../infrastructure/notificaciones.repository';
import {
  armarPagina,
  armarPanel,
  datosDeClave,
  type FiltrosCampana,
  type PaginaCampana,
  type PanelCampana,
} from './agrupacion-campana';

/** Días que muestra el panel de la campana. */
export const DIAS_DEL_PANEL = 7;
/** Avisos por página de «Ver todas», como mucho. */
export const TAMANO_MAXIMO_PAGINA = 50;
/** El parámetro de la retención (2026-11-23). */
export const CLAVE_RETENCION = 'NOTIFICACIONES_RETENCION_DIAS';
/** Su valor de siembra: rige si el parámetro aún no existe. */
export const RETENCION_POR_DEFECTO = 30;

const UN_DIA_MS = 24 * 60 * 60 * 1000;

/**
 * Un aviso nuevo (2026-11-19). `excluir`: quien hizo la acción no recibe su propio aviso. `clave`:
 * agrupa los avisos de una jornada y departamento («jornada:<fecha>:<dep>») o de un operativo
 * compartido; el nuevo deja obsoletos los anteriores de esa clave del mismo usuario.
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
  /**
   * Los destinatarios a quienes el aviso les pide algo (2026-11-23): el Aprobador ante un envío,
   * quien llena ante una devolución. Para ellos va en «Requiere su atención».
   */
  requiereAccionPara?: readonly number[];
  /** El departamento, si la clave no lo dice (el aviso de un operativo compartido). */
  departamento?: RolDepartamental | null;
}

/** El instante desde el que cuenta el panel. */
export function inicioDelPanel(ahora: Date): Date {
  return new Date(ahora.getTime() - DIAS_DEL_PANEL * UN_DIA_MS);
}

@Injectable()
export class NotificacionesService {
  constructor(
    private readonly repositorio: NotificacionesRepository,
    private readonly parametros: ParametroPoliticaService,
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
    const piden = new Set(datos.requiereAccionPara ?? []);
    const deClave = datosDeClave(datos.clave);
    const fechaJornada = deClave.fechaJornada
      ? new Date(`${deClave.fechaJornada}T00:00:00.000Z`)
      : null;
    const departamento = datos.departamento ?? deClave.departamento;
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
          requiereAccion: !datos.cerradaCon && piden.has(usuarioId),
          fechaJornada,
          departamento,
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

  /** El panel: «Requiere su atención», «Hoy» y «Anteriores», como mucho 15 filas. */
  async listar(usuarioId: number, ahora = new Date()): Promise<PanelCampana> {
    const filas = await this.repositorio.panel(
      usuarioId,
      inicioDelPanel(ahora),
    );
    const claves = [
      ...new Set(filas.map((f) => f.clave).filter((c): c is string => !!c)),
    ];
    const obsoletos = await this.repositorio.obsoletosDe(usuarioId, claves);
    return armarPanel(filas, obsoletos, ahora, DIAS_DEL_PANEL);
  }

  /** «Ver todas»: lo que conserva la retención, por semana, con filtros y de 50 en 50. */
  async todas(
    usuarioId: number,
    filtros: FiltrosCampana = {},
    pagina = 1,
    tamano = TAMANO_MAXIMO_PAGINA,
    ahora = new Date(),
  ): Promise<PaginaCampana> {
    const retencionDias = await this.retencionDias();
    const filas = await this.repositorio.historial(
      usuarioId,
      new Date(ahora.getTime() - retencionDias * UN_DIA_MS),
    );
    const porPagina = Math.min(Math.max(1, tamano), TAMANO_MAXIMO_PAGINA);
    return armarPagina(filas, filtros, pagina, porPagina, retencionDias);
  }

  /** Marca un aviso del usuario. Uno ajeno o inexistente responde 404 (2026-11-23). */
  async marcarLeida(
    usuarioId: number,
    id: number,
  ): Promise<{ marcadas: number }> {
    const aviso = await this.repositorio.delUsuario(usuarioId, id);
    if (!aviso) {
      throw new RecursoNoEncontradoError('La notificación no existe.', { id });
    }
    return this.marcarLeidas(usuarioId, [id]);
  }

  /** Todas las del usuario, o solo `ids` (de las suyas) si llegan (2026-11-13). */
  async marcarLeidas(
    usuarioId: number,
    ids?: readonly number[],
  ): Promise<{ marcadas: number }> {
    return { marcadas: await this.repositorio.marcarLeidas(usuarioId, ids) };
  }

  /** Los días que se conserva un aviso cerrado (`NOTIFICACIONES_RETENCION_DIAS`). */
  async retencionDias(): Promise<number> {
    try {
      return await this.parametros.obtenerEntero(CLAVE_RETENCION);
    } catch {
      // Sin la migración aplicada el parámetro no existe: rige su valor de siembra.
      return RETENCION_POR_DEFECTO;
    }
  }
}
