/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Reportes · generador
 * Archivo: trabajador-reportes.service.ts
 * Responsabilidad: Atender la cola de reportes en segundo plano, de a uno, con su progreso.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-10
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 * SIN REDIS NI COLAS EXTERNAS (plan del 2026-11-10). La cola es `t_reporte_ejecucion`: cada 5 s se
 * reclama la más antigua con `FOR UPDATE SKIP LOCKED`, así que dos réplicas no se pisan. Corre en
 * este mismo proceso; `REPORTES_TRABAJADOR=false` lo apaga (las pruebas lo invocan a mano con
 * `procesarSiguiente`, y un contenedor que solo responda la API puede prescindir de él).
 *
 * AL ARRANCAR, lo que quedó GENERANDO por un reinicio vuelve a la cola (o falla tras dos intentos).
 *
 * REVALIDA EL PERMISO con los roles guardados contra «Permisos por rol»: si lo retiraron entre el
 * pedido y la generación, falla con «Ya no tiene acceso a este reporte.».
 *
 * EL PROGRESO se escribe cada 10 puntos como mucho: escribir uno por fila sería una consulta por fila.
 * ═══════════════════════════════════════════════════════════════════════════════
 */

import {
  Injectable,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import type { ReporteEjecucion } from '@prisma/client';

import { ApplicationError } from '../../../common/errors/application.error';
import { LoggerService } from '../../../common/logger/logger.service';
import { appConfig } from '../../../config/app.config';
import { AlmacenReportes } from '../infrastructure/almacen-reportes';
import { EjecucionesRepository } from '../infrastructure/ejecuciones.repository';
import {
  EjecucionesReportesService,
  filtrosDe,
} from './ejecuciones-reportes.service';
import { GeneradorReportesService } from './generador-reportes.service';
import {
  MOTIVO_GENERICO,
  MOTIVO_SIN_ACCESO,
  PROGRESO_CONSULTADO,
  caducidadDe,
  progresoDeEscritura,
} from './politicas/ejecucion-reporte';
import { deFormatoPrisma, deTipoPrisma } from './politicas/enumerados-reporte';

/** Cada cuánto se mira la cola. */
const INTERVALO_MS = 5000;
/** Cada cuántos puntos de progreso se escribe. */
const PASO_PROGRESO = 10;

@Injectable()
export class TrabajadorReportesService
  implements OnModuleInit, OnModuleDestroy
{
  private temporizador: NodeJS.Timeout | null = null;
  private enCurso: Promise<unknown> | null = null;
  private apagando = false;

  constructor(
    private readonly repositorio: EjecucionesRepository,
    private readonly generador: GeneradorReportesService,
    private readonly ejecuciones: EjecucionesReportesService,
    private readonly almacen: AlmacenReportes,
    private readonly logger: LoggerService,
  ) {}

  async onModuleInit(): Promise<void> {
    if (!appConfig.reportes.trabajador) return;
    const recuperadas = await this.repositorio.recuperarInterrumpidas();
    if (recuperadas.reencoladas || recuperadas.fallidas) {
      this.logger.warn('Reportes interrumpidos por un reinicio', recuperadas);
    }
    this.temporizador = setInterval(() => void this.vuelta(), INTERVALO_MS);
  }

  async onModuleDestroy(): Promise<void> {
    this.apagando = true;
    if (this.temporizador) clearInterval(this.temporizador);
    // Deja terminar la que está en curso: cortarla dejaría un temporal y una fila GENERANDO.
    await this.enCurso;
  }

  /** Una vuelta del temporizador: si no hay otra en curso, vacía la cola de a uno. */
  private async vuelta(): Promise<void> {
    if (this.enCurso || this.apagando) return;
    const trabajo = (async () => {
      while (!this.apagando && (await this.procesarSiguiente())) {
        // Sigue mientras haya trabajos en cola.
      }
    })();
    this.enCurso = trabajo;
    try {
      await trabajo;
    } catch (error) {
      this.logger.error('Falló la vuelta del trabajador de reportes', {
        error: (error as Error).message,
      });
    } finally {
      this.enCurso = null;
    }
  }

  /** Toma y genera el siguiente en cola. Devuelve si había alguno. */
  async procesarSiguiente(): Promise<boolean> {
    const ejecucion = await this.repositorio.reclamarSiguiente();
    if (!ejecucion) return false;
    await this.generar(ejecucion);
    return true;
  }

  private async generar(ejecucion: ReporteEjecucion): Promise<void> {
    const tipo = deTipoPrisma(ejecucion.tipo);
    if (!(await this.ejecuciones.tienePermiso(tipo, ejecucion.roles))) {
      await this.repositorio.fallar(ejecucion.id, MOTIVO_SIN_ACCESO);
      return;
    }
    let escritura: Awaited<
      ReturnType<AlmacenReportes['abrirEscritura']>
    > | null = null;
    try {
      escritura = await this.almacen.abrirEscritura(ejecucion.id);
      let ultimo = 0;
      const { filas } = await this.generador.generar(
        {
          tipo,
          formato: deFormatoPrisma(ejecucion.formato),
          filtros: filtrosDe(ejecucion),
          columnas: ejecucion.columnas,
          roles: ejecucion.roles,
        },
        escritura.destino,
        (fraccion) => {
          const progreso =
            fraccion === 0
              ? PROGRESO_CONSULTADO
              : progresoDeEscritura(fraccion);
          if (progreso - ultimo < PASO_PROGRESO) return;
          ultimo = progreso;
          void this.repositorio.progreso(ejecucion.id, progreso);
        },
      );
      const { ruta, bytes } = await escritura.terminar();
      const terminadoEn = new Date();
      const { caducidadDias } = await this.generador.limites();
      const cerrada = await this.repositorio.completar(ejecucion.id, {
        filas,
        tamanoBytes: bytes,
        ruta,
        terminadoEn,
        caducaEn: caducidadDe(terminadoEn, caducidadDias),
      });
      if (!cerrada) {
        // La cancelaron mientras se generaba: el archivo sobra.
        await this.almacen.borrar(ruta);
        return;
      }
      const lista = await this.repositorio.buscar(ejecucion.id);
      if (lista) await this.ejecuciones.trazarEmision(lista);
    } catch (error) {
      await escritura?.descartar();
      const conocido =
        error instanceof ApplicationError && error.statusCode < 500;
      if (!conocido) {
        this.logger.error('No se pudo generar un reporte', {
          ejecucion: ejecucion.id,
          error: (error as Error).message,
        });
      }
      // Un 400 o 403 (periodo, alcance) se le dice tal cual; lo demás, con un texto genérico.
      await this.repositorio.fallar(
        ejecucion.id,
        conocido ? error.message.slice(0, 300) : MOTIVO_GENERICO,
      );
    }
  }
}
