/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Reportes · generador
 * Archivo: ejecuciones.repository.ts
 * Responsabilidad: Leer y escribir `t_reporte_ejecucion`, que es a la vez la cola y el centro de descargas.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-10
 *
 * LA COLA ES ESTA TABLA. `reclamarSiguiente` toma la más antigua EN_COLA con
 * `FOR UPDATE SKIP LOCKED`: dos trabajadores (o dos réplicas) nunca toman la misma.
 *
 * LAS ESCRITURAS DEL TRABAJADOR SON CONDICIONALES (`WHERE estado = 'GENERANDO'`): si la persona
 * canceló mientras se generaba, el progreso y el cierre no pisan su cancelación, y quien cierra se
 * entera (cuenta 0) para borrar el archivo.
 */

import { Injectable } from '@nestjs/common';
import {
  EstadoEjecucionReporte,
  Prisma,
  type ReporteEjecucion,
} from '@prisma/client';

import { PrismaService } from '../../../prisma/prisma.service';
import {
  INTENTOS_MAXIMOS,
  MOTIVO_INTERRUMPIDO,
} from '../application/politicas/ejecucion-reporte';

/** Lo que se guarda al terminar bien. */
export interface CierreEjecucion {
  filas: number;
  tamanoBytes: number;
  ruta: string;
  terminadoEn: Date;
  caducaEn: Date;
}

@Injectable()
export class EjecucionesRepository {
  constructor(private readonly prisma: PrismaService) {}

  crear(
    datos: Prisma.ReporteEjecucionUncheckedCreateInput,
  ): Promise<ReporteEjecucion> {
    return this.prisma.reporteEjecucion.create({ data: datos });
  }

  buscar(id: string): Promise<ReporteEjecucion | null> {
    return this.prisma.reporteEjecucion.findUnique({ where: { id } });
  }

  /** Las del usuario que no quitó, de la más reciente a la más antigua. */
  listarDe(usuarioId: number): Promise<ReporteEjecucion[]> {
    return this.prisma.reporteEjecucion.findMany({
      where: { usuarioId, quitadoEn: null },
      orderBy: { solicitadoEn: 'desc' },
      take: 200,
    });
  }

  /** La lista más reciente de la persona con esa huella que todavía no caduca. */
  buscarListaPorHuella(
    usuarioId: number,
    huella: string,
    ahora: Date,
  ): Promise<ReporteEjecucion | null> {
    return this.prisma.reporteEjecucion.findFirst({
      where: {
        usuarioId,
        huella,
        estado: EstadoEjecucionReporte.LISTO,
        quitadoEn: null,
        caducaEn: { gt: ahora },
      },
      orderBy: { solicitadoEn: 'desc' },
    });
  }

  contarEnCurso(usuarioId: number): Promise<number> {
    return this.prisma.reporteEjecucion.count({
      where: {
        usuarioId,
        estado: {
          in: [
            EstadoEjecucionReporte.EN_COLA,
            EstadoEjecucionReporte.GENERANDO,
          ],
        },
      },
    });
  }

  /** Toma la más antigua en cola y la pasa a GENERANDO, en una sola sentencia. */
  async reclamarSiguiente(): Promise<ReporteEjecucion | null> {
    const [fila] = await this.prisma.$queryRaw<{ id: string }[]>`
      UPDATE public.t_reporte_ejecucion
         SET reej_estado = 'GENERANDO',
             reej_progreso = 0,
             reej_iniciado_en = now(),
             reej_intentos = reej_intentos + 1
       WHERE reej_id = (
               SELECT reej_id FROM public.t_reporte_ejecucion
                WHERE reej_estado = 'EN_COLA'
                ORDER BY reej_solicitado_en
                FOR UPDATE SKIP LOCKED
                LIMIT 1)
      RETURNING reej_id::text AS id`;
    return fila ? this.buscar(fila.id) : null;
  }

  /** Cambia la fila solo si sigue en uno de `estados`. Devuelve si cambió. */
  async actualizarSi(
    id: string,
    estados: readonly EstadoEjecucionReporte[],
    datos: Prisma.ReporteEjecucionUpdateManyMutationInput,
  ): Promise<boolean> {
    const { count } = await this.prisma.reporteEjecucion.updateMany({
      where: { id, estado: { in: [...estados] } },
      data: datos,
    });
    return count > 0;
  }

  progreso(id: string, progreso: number): Promise<boolean> {
    return this.actualizarSi(id, [EstadoEjecucionReporte.GENERANDO], {
      progreso,
    });
  }

  completar(id: string, cierre: CierreEjecucion): Promise<boolean> {
    return this.actualizarSi(id, [EstadoEjecucionReporte.GENERANDO], {
      ...cierre,
      estado: EstadoEjecucionReporte.LISTO,
      progreso: 100,
      motivoFallo: null,
    });
  }

  fallar(id: string, motivo: string): Promise<boolean> {
    return this.actualizarSi(id, [EstadoEjecucionReporte.GENERANDO], {
      estado: EstadoEjecucionReporte.FALLIDO,
      motivoFallo: motivo,
      terminadoEn: new Date(),
    });
  }

  /**
   * Al arrancar: lo que quedó GENERANDO por un reinicio vuelve a la cola si le quedan intentos, o
   * falla con su motivo.
   */
  async recuperarInterrumpidas(): Promise<{
    reencoladas: number;
    fallidas: number;
  }> {
    const [reencoladas, fallidas] = await this.prisma.$transaction([
      this.prisma.reporteEjecucion.updateMany({
        where: {
          estado: EstadoEjecucionReporte.GENERANDO,
          intentos: { lt: INTENTOS_MAXIMOS },
        },
        data: { estado: EstadoEjecucionReporte.EN_COLA, progreso: 0 },
      }),
      this.prisma.reporteEjecucion.updateMany({
        where: {
          estado: EstadoEjecucionReporte.GENERANDO,
          intentos: { gte: INTENTOS_MAXIMOS },
        },
        data: {
          estado: EstadoEjecucionReporte.FALLIDO,
          motivoFallo: MOTIVO_INTERRUMPIDO,
          terminadoEn: new Date(),
        },
      }),
    ]);
    return { reencoladas: reencoladas.count, fallidas: fallidas.count };
  }

  /** Las listas que ya vencieron. */
  vencidas(ahora: Date): Promise<ReporteEjecucion[]> {
    return this.prisma.reporteEjecucion.findMany({
      where: { estado: EstadoEjecucionReporte.LISTO, caducaEn: { lte: ahora } },
    });
  }

  async marcarVistas(usuarioId: number): Promise<number> {
    const { count } = await this.prisma.reporteEjecucion.updateMany({
      where: {
        usuarioId,
        estado: EstadoEjecucionReporte.LISTO,
        vistoEn: null,
        quitadoEn: null,
      },
      data: { vistoEn: new Date() },
    });
    return count;
  }

  async quitarCaducadas(usuarioId: number): Promise<number> {
    const { count } = await this.prisma.reporteEjecucion.updateMany({
      where: {
        usuarioId,
        estado: EstadoEjecucionReporte.CADUCADO,
        quitadoEn: null,
      },
      data: { quitadoEn: new Date() },
    });
    return count;
  }
}
