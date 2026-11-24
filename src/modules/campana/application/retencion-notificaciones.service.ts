/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Campana de notificaciones
 * Archivo: retencion-notificaciones.service.ts
 * Responsabilidad: La tarea diaria que borra los avisos cerrados de la campana pasada la retención.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-19
 *
 * RETENCIÓN (plan `docs/PLAN-notificaciones-ciclo-de-vida.md` §3). El panel muestra 7 días y «Ver
 * todas» el resto; pasada la retención el aviso se borra. Corre a las 03:00 de Quito y al arrancar (por
 * si el servidor estuvo apagado a esa hora), con el mismo patrón que la caducidad de reportes: un
 * `setTimeout` hasta la próxima corrida y luego cada 24 h, sin dependencias nuevas. El borrado es
 * idempotente, así que puede correr en todas las instancias.
 *
 * 30 DÍAS Y SIN PENDIENTES (2026-11-23, `docs/PLAN-notificaciones-panel-compacto.md` §2.6): los días
 * salen del parámetro `NOTIFICACIONES_RETENCION_DIAS` (siembra 30), leído en cada corrida, y nunca se
 * borra un aviso sin leer que pide una acción: sigue en «Requiere su atención» hasta resolverse. El
 * Historial de la jornada (`t_jornada_aprobacion_evento`) es la auditoría y no se toca.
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
import { NotificacionesService } from './notificaciones.service';

/** Hora de Quito a la que corre. */
export const HORA_DE_RETENCION = 3;

/** El instante antes del cual un aviso cerrado ya se borra. */
export function limiteDeRetencion(ahora: Date, dias: number): Date {
  return new Date(ahora.getTime() - dias * UN_DIA_MS);
}

@Injectable()
export class RetencionNotificacionesService
  implements OnModuleInit, OnModuleDestroy
{
  private temporizador: NodeJS.Timeout | null = null;

  constructor(
    private readonly repositorio: NotificacionesRepository,
    private readonly notificaciones: NotificacionesService,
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

  /** Borra los avisos cerrados pasada la retención. Devuelve cuántos. */
  async borrarVencidas(ahora = new Date()): Promise<number> {
    const dias = await this.notificaciones.retencionDias();
    return this.repositorio.borrarVencidas(limiteDeRetencion(ahora, dias));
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
