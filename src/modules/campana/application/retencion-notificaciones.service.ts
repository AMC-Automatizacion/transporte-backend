/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Campana de notificaciones
 * Archivo: retencion-notificaciones.service.ts
 * Responsabilidad: La tarea diaria que borra los avisos de la campana con más de 90 días.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-19
 *
 * RETENCIÓN (plan `docs/PLAN-notificaciones-ciclo-de-vida.md` §3). El panel muestra 7 días y «Ver
 * todas» el resto; pasados 90 días el aviso se borra. Corre a las 03:00 de Quito y al arrancar (por
 * si el servidor estuvo apagado a esa hora), con el mismo patrón que la caducidad de reportes: un
 * `setTimeout` hasta la próxima corrida y luego cada 24 h, sin dependencias nuevas. El borrado es
 * idempotente, así que puede correr en todas las instancias.
 */

import {
  Injectable,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';

import { LoggerService } from '../../../common/logger/logger.service';
import {
  hastaLaProximaCorrida,
  UN_DIA_MS,
} from '../../../common/utilidades/proxima-corrida';
import { NotificacionesRepository } from '../infrastructure/notificaciones.repository';

/** Días que se conserva un aviso. */
export const DIAS_DE_RETENCION = 90;
/** Hora de Quito a la que corre. */
export const HORA_DE_RETENCION = 3;

/** El instante antes del cual un aviso ya se borra. */
export function limiteDeRetencion(ahora: Date): Date {
  return new Date(ahora.getTime() - DIAS_DE_RETENCION * UN_DIA_MS);
}

@Injectable()
export class RetencionNotificacionesService
  implements OnModuleInit, OnModuleDestroy
{
  private temporizador: NodeJS.Timeout | null = null;

  constructor(
    private readonly repositorio: NotificacionesRepository,
    private readonly logger: LoggerService,
  ) {}

  async onModuleInit(): Promise<void> {
    await this.correr();
    this.temporizador = setTimeout(
      () => {
        void this.correr();
        this.temporizador = setInterval(() => void this.correr(), UN_DIA_MS);
      },
      hastaLaProximaCorrida(new Date(), HORA_DE_RETENCION),
    );
  }

  onModuleDestroy(): void {
    if (this.temporizador) clearTimeout(this.temporizador);
  }

  /** Borra los avisos con más de 90 días. Devuelve cuántos. */
  async borrarVencidas(ahora = new Date()): Promise<number> {
    return this.repositorio.borrarAnterioresA(limiteDeRetencion(ahora));
  }

  private async correr(): Promise<void> {
    try {
      const borradas = await this.borrarVencidas();
      if (borradas) {
        this.logger.log('Avisos de la campana borrados por retención', {
          borradas,
        });
      }
    } catch (error) {
      this.logger.error('Falló la retención de avisos de la campana', {
        error: (error as Error).message,
      });
    }
  }
}
