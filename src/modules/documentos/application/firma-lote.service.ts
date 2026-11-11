/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Órdenes de servicio · firma en lote
 * Archivo: firma-lote.service.ts
 * Responsabilidad: Firmar en segundo plano las órdenes pendientes de una jornada y dar su avance.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-11
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 * LA CLAVE VIVE SOLO EN LA MEMORIA DEL PROCESO MIENTRAS DURA EL LOTE.
 *
 *   · No va a la base, ni al lote, ni a la auditoría, ni a la bitácora (el campo se llama
 *     `contrasena`, que la bitácora suprime). Al terminar el lote se descarta.
 *   · Si el servidor se reinicia a mitad del lote, la clave se pierde con él: lo que quedó en cola
 *     pasa a FALLIDA con «Se interrumpió: vuelva a intentar.» y la Dirección reintenta.
 *   · Un lote por firmante a la vez. Pensado para una sola instancia del backend.
 *
 * CADA ORDEN ES INDEPENDIENTE: se firma y guarda en su propia transacción (`firmarUna`). Una falla
 * no revierte las demás. Una clave incorrecta o una firma caducada valen para todas: detienen el
 * lote y lo que falta queda FALLIDA con ese motivo.
 *
 * IDEMPOTENTE: cada orden se relee justo antes de firmarla; si ya está firmada queda YA_FIRMADA y no
 * se vuelve a firmar.
 * ═══════════════════════════════════════════════════════════════════════════════
 */

import { Injectable, type OnModuleInit } from '@nestjs/common';
import type { EstadoFirmaLoteItem } from '@prisma/client';

import { CODIGOS_ERROR } from '../../../common/errors/codigos-error';
import {
  RecursoNoEncontradoError,
  ReglaNegocioError,
} from '../../../common/errors/errores-dominio';
import { LoggerService } from '../../../common/logger/logger.service';
import { pideVehiculoDaf } from '../../operativos/domain/tipo-transporte';
import { nombreDeFormato } from '../domain/formato-orden';
import { FirmaLoteRepository } from '../infrastructure/firma-lote.repository';
import {
  FirmaRechazadaError,
  type SesionDeFirma,
} from '../infrastructure/firma-digital.client';
import {
  OrdenServicioRepository,
  type OrdenConOperativo,
} from '../infrastructure/orden-servicio.repository';
import { formatearNumeroOrden } from './estado-orden';
import { OrdenServicioService } from './orden-servicio.service';

/** Tope de órdenes por lote: una jornada grande cabe holgada. */
export const MAXIMO_ORDENES_POR_LOTE = 300;

export const MOTIVO_INTERRUMPIDO = 'Se interrumpió: vuelva a intentar.';
const MOTIVO_YA_FIRMADA = 'Esta orden ya está firmada.';
const MOTIVO_NO_EXISTE = 'Esta orden ya no existe.';
const MOTIVO_GENERICO = 'No se pudo firmar esta orden. Inténtelo de nuevo.';

/** Una orden pendiente de firma de la jornada: alimenta el botón, el filtro y el modal. */
export interface OrdenPendienteDeFirma {
  ordenId: number;
  codigo: string;
  numeroOrden: string | null;
  funcionario: string;
  operativoId: number;
  operativo: string;
  /** «DMIT · Instrucción»… El formato con que se emitió; «Sin formato» para las de antes. */
  formato: string;
  /** Con conductor y vehículo (o sin pedirlos a la DAF). Sin ellos sale «Por asignar». */
  conTransporte: boolean;
}

export interface ItemDeLote {
  ordenId: number;
  codigo: string;
  numeroOrden: string | null;
  funcionario: string;
  operativoId: number;
  operativo: string;
  estado: EstadoFirmaLoteItem;
  motivo: string | null;
}

export interface AvanceDeLote {
  loteId: string;
  total: number;
  /** Las que ya terminaron (firmadas, ya firmadas o fallidas): «7 de 12». */
  procesadas: number;
  firmadas: number;
  fallidas: number;
  omitidas: number;
  terminado: boolean;
  items: ItemDeLote[];
}

const nombreDe = (persona: { apellidos: string; nombres: string }) =>
  `${persona.apellidos} ${persona.nombres}`;

@Injectable()
export class FirmaLoteService implements OnModuleInit {
  constructor(
    private readonly lotes: FirmaLoteRepository,
    private readonly repositorioOrdenes: OrdenServicioRepository,
    private readonly ordenes: OrdenServicioService,
    private readonly logger: LoggerService,
  ) {}

  /** Lo que quedó a medias por un reinicio se cierra como interrumpido. */
  async onModuleInit(): Promise<void> {
    const cerrados = await this.lotes.cerrarInterrumpidos(MOTIVO_INTERRUMPIDO);
    if (cerrados > 0) {
      this.logger.warn('Lotes de firma interrumpidos por un reinicio.', {
        lotes: cerrados,
      });
    }
  }

  /** Las órdenes de la jornada que ESTE firmante puede firmar ahora. */
  async pendientes(
    fecha: Date,
    usuarioId: number,
  ): Promise<OrdenPendienteDeFirma[]> {
    const candidatas =
      await this.repositorioOrdenes.vigentesSinFirmaEnFecha(fecha);
    const faltantes = await this.ordenes.faltantesPorCodigo(candidatas);
    return candidatas
      .filter(
        (orden) =>
          this.ordenes.motivoParaNoFirmar(
            orden,
            faltantes.get(orden.codigo) ?? [],
            usuarioId,
          ) === null,
      )
      .map((orden) => ({
        ordenId: orden.id,
        codigo: orden.codigo,
        numeroOrden: formatearNumeroOrden(
          orden.numeroAnio,
          orden.numeroSecuencial,
        ),
        funcionario: nombreDe(orden.funcionario),
        operativoId: orden.operativoId,
        operativo: orden.operativo.identificador,
        formato: orden.plantilla?.departamento
          ? nombreDeFormato(orden.plantilla.departamento)
          : 'Sin formato',
        conTransporte: tieneTransporte(orden),
      }));
  }

  /**
   * Abre la sesión de firma (el `.p12`) AHORA, para que un problema de Auth o de la firma responda
   * de inmediato; crea el lote y firma en segundo plano. Devuelve el lote para consultar su avance.
   */
  async iniciar(
    ordenIds: number[],
    contrasena: string,
    usuario: { usuarioId: number; tokenAuth: string | null },
  ): Promise<{ loteId: string; total: number }> {
    if (await this.lotes.loteEnCurso(usuario.usuarioId)) {
      throw new ReglaNegocioError(
        CODIGOS_ERROR.FIRMA_LOTE_EN_CURSO,
        'Ya hay un lote de órdenes firmándose. Espere a que termine.',
      );
    }
    const unicas = [...new Set(ordenIds)];
    const sesion = await this.ordenes.sesionDeFirma(usuario.tokenAuth);
    const loteId = await this.lotes.crear(usuario.usuarioId, unicas);

    // En segundo plano, con el contexto de la petición (la auditoría toma de ahí el rol).
    void this.procesar(
      loteId,
      unicas,
      sesion,
      contrasena,
      usuario.usuarioId,
    ).catch((error: unknown) => {
      this.logger.error('El lote de firma terminó con un error inesperado.', {
        loteId,
        error: error instanceof Error ? error.message : String(error),
      });
    });
    return { loteId, total: unicas.length };
  }

  /** El avance de un lote. Solo lo ve quien lo firma: para los demás no existe (404). */
  async avance(loteId: string, usuarioId: number): Promise<AvanceDeLote> {
    const lote = await this.lotes.buscar(loteId);
    if (!lote || lote.usuarioId !== usuarioId) {
      throw new RecursoNoEncontradoError('No existe ese lote de firma.', {
        loteId,
      });
    }
    const cuenta = (estado: EstadoFirmaLoteItem) =>
      lote.items.filter((item) => item.estado === estado).length;
    const firmadas = cuenta('FIRMADA');
    const fallidas = cuenta('FALLIDA');
    const omitidas = cuenta('YA_FIRMADA');
    return {
      loteId: lote.id,
      total: lote.total,
      procesadas: firmadas + fallidas + omitidas,
      firmadas,
      fallidas,
      omitidas,
      terminado: lote.terminadoEn !== null,
      items: lote.items.map((item) => ({
        ordenId: item.ordenId,
        codigo: item.orden.codigo,
        numeroOrden: formatearNumeroOrden(
          item.orden.numeroAnio,
          item.orden.numeroSecuencial,
        ),
        funcionario: nombreDe(item.orden.funcionario),
        operativoId: item.orden.operativoId,
        operativo: item.orden.operativo.identificador,
        estado: item.estado,
        motivo: item.motivo,
      })),
    };
  }

  /** Firma una a una. Público para las pruebas; la API entra por `iniciar`. */
  async procesar(
    loteId: string,
    ordenIds: number[],
    sesion: SesionDeFirma,
    contrasena: string,
    usuarioId: number,
  ): Promise<void> {
    try {
      for (const [indice, ordenId] of ordenIds.entries()) {
        const detener = await this.firmarItem(
          loteId,
          ordenId,
          sesion,
          contrasena,
          usuarioId,
        );
        if (detener) {
          for (const restante of ordenIds.slice(indice + 1)) {
            await this.lotes.marcarItem(loteId, restante, 'FALLIDA', detener);
          }
          break;
        }
      }
    } finally {
      await this.lotes.cerrar(loteId);
    }
  }

  /** Una orden del lote. Devuelve el motivo si el lote entero debe detenerse; si no, `null`. */
  private async firmarItem(
    loteId: string,
    ordenId: number,
    sesion: SesionDeFirma,
    contrasena: string,
    usuarioId: number,
  ): Promise<string | null> {
    // Se relee ahora: pudo firmarse desde el cajón o editarse mientras el lote avanzaba.
    const [orden] = await this.repositorioOrdenes.buscarPorIds([ordenId]);
    if (!orden) {
      await this.lotes.marcarItem(loteId, ordenId, 'FALLIDA', MOTIVO_NO_EXISTE);
      return null;
    }
    if (orden.firma) {
      await this.lotes.marcarItem(
        loteId,
        ordenId,
        'YA_FIRMADA',
        MOTIVO_YA_FIRMADA,
      );
      return null;
    }
    const faltantes = await this.ordenes.faltantesPorCodigo([orden]);
    const motivo = this.ordenes.motivoParaNoFirmar(
      orden,
      faltantes.get(orden.codigo) ?? [],
      usuarioId,
    );
    if (motivo) {
      await this.lotes.marcarItem(loteId, ordenId, 'FALLIDA', motivo);
      return null;
    }

    await this.lotes.marcarItem(loteId, ordenId, 'FIRMANDO');
    try {
      await this.ordenes.firmarUna(
        orden,
        sesion,
        contrasena,
        usuarioId,
        loteId,
      );
      await this.lotes.marcarItem(loteId, ordenId, 'FIRMADA');
      return null;
    } catch (error) {
      const rechazo = error instanceof FirmaRechazadaError ? error : null;
      if (!rechazo) {
        this.logger.error('No se pudo firmar una orden del lote.', {
          loteId,
          codigo: orden.codigo,
          error: error instanceof Error ? error.message : String(error),
        });
      }
      await this.lotes.marcarItem(
        loteId,
        ordenId,
        'FALLIDA',
        rechazo?.message ?? MOTIVO_GENERICO,
      );
      // Clave incorrecta o firma caducada (400): vale para todas, se detiene el lote.
      return rechazo?.statusCode === 400 ? rechazo.message : null;
    }
  }
}

/** ¿La orden saldrá con conductor y placa? Sin pedir vehículo a la DAF, no le falta nada. */
function tieneTransporte(orden: OrdenConOperativo): boolean {
  const operativo = orden.operativo;
  if (!pideVehiculoDaf(operativo.tipoTransporte)) return true;
  return operativo.conductorId !== null && operativo.vehiculoId !== null;
}
