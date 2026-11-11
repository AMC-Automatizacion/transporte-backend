/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Reportes · generador
 * Archivo: caducidad-reportes.service.ts
 * Responsabilidad: La tarea diaria que marca CADUCADOS los reportes vencidos y borra sus archivos.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-10
 *
 * CORRE A LAS 02:00 DE QUITO y también al arrancar (por si el servidor estuvo apagado a esa hora).
 * Sin `@nestjs/schedule`: un `setTimeout` hasta la próxima 02:00 y luego cada 24 h. Quito no cambia
 * de hora en el año, así que «cada 24 h» no se desfasa.
 *
 * La fila queda como historial (CADUCADO, sin ruta); el archivo cifrado se borra. Solo corre donde
 * corre el trabajador (`REPORTES_TRABAJADOR`).
 */

import {
  Injectable,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { EstadoEjecucionReporte } from '@prisma/client';

import { LoggerService } from '../../../common/logger/logger.service';
import { appConfig } from '../../../config/app.config';
import { AlmacenReportes } from '../infrastructure/almacen-reportes';
import { EjecucionesRepository } from '../infrastructure/ejecuciones.repository';

const UN_DIA_MS = 24 * 60 * 60 * 1000;
/** Quito: UTC−5 todo el año. */
const DESFASE_QUITO_MS = -5 * 60 * 60 * 1000;
const HORA_DE_CORRIDA = 2;

/** Milisegundos desde `ahora` hasta la próxima 02:00 de Quito. */
export function hastaLaProximaCorrida(ahora: Date): number {
  const enQuito = new Date(ahora.getTime() + DESFASE_QUITO_MS);
  const objetivo = new Date(enQuito);
  objetivo.setUTCHours(HORA_DE_CORRIDA, 0, 0, 0);
  if (objetivo.getTime() <= enQuito.getTime()) {
    objetivo.setUTCDate(objetivo.getUTCDate() + 1);
  }
  return objetivo.getTime() - enQuito.getTime();
}

@Injectable()
export class CaducidadReportesService implements OnModuleInit, OnModuleDestroy {
  private temporizador: NodeJS.Timeout | null = null;

  constructor(
    private readonly repositorio: EjecucionesRepository,
    private readonly almacen: AlmacenReportes,
    private readonly logger: LoggerService,
  ) {}

  async onModuleInit(): Promise<void> {
    if (!appConfig.reportes.trabajador) return;
    await this.correr();
    this.temporizador = setTimeout(() => {
      void this.correr();
      this.temporizador = setInterval(() => void this.correr(), UN_DIA_MS);
    }, hastaLaProximaCorrida(new Date()));
  }

  onModuleDestroy(): void {
    if (this.temporizador) clearTimeout(this.temporizador);
  }

  /** Marca CADUCADO lo vencido y borra sus archivos. Devuelve cuántos caducaron. */
  async caducarVencidos(ahora = new Date()): Promise<number> {
    const vencidas = await this.repositorio.vencidas(ahora);
    let caducadas = 0;
    for (const ejecucion of vencidas) {
      if (ejecucion.ruta) await this.almacen.borrar(ejecucion.ruta);
      const cambio = await this.repositorio.actualizarSi(
        ejecucion.id,
        [EstadoEjecucionReporte.LISTO],
        { estado: EstadoEjecucionReporte.CADUCADO, ruta: null },
      );
      if (cambio) caducadas += 1;
    }
    return caducadas;
  }

  private async correr(): Promise<void> {
    try {
      const caducadas = await this.caducarVencidos();
      if (caducadas) this.logger.log('Reportes caducados', { caducadas });
    } catch (error) {
      this.logger.error('Falló la caducidad de reportes', {
        error: (error as Error).message,
      });
    }
  }
}
