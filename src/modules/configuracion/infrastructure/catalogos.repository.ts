/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Formularios y catálogos
 * Archivo: catalogos.repository.ts
 * Responsabilidad: Leer y administrar zonales, puntos, tipos de control e instituciones.
 * Desarrollador: Steven Matute
 * Fecha: 2026-08-05
 *
 * Único punto del submódulo que toca PrismaService para los catálogos.
 *
 * LA DELIMITACIÓN NO TIENE RESPALDO. RN-16 exige que cada formulario despliegue sus
 * propios catálogos, y eso se consulta por las tablas puente. Cuando un formulario no
 * tiene filas puente, la respuesta es vacía: devolver el catálogo completo «mientras
 * llega la delimitación» incumpliría RN-16 en silencio y ofrecería al funcionario
 * opciones de otro departamento. Ver M07_FORMULARIOS_CATALOGOS.md §4.
 */

import { Injectable } from '@nestjs/common';
import type {
  Institucion,
  Prisma,
  PuntoEncuentro,
  TipoControl,
  Zonal,
} from '@prisma/client';

import { PrismaService } from '../../../prisma/prisma.service';

/** Punto de encuentro acompañado de la zonal a la que pertenece. */
export type PuntoConZonal = Prisma.PuntoEncuentroGetPayload<{
  include: { zonal: true };
}>;

/** Catálogos delimitados de un formulario. */
export interface CatalogosDelimitados {
  puntos: PuntoConZonal[];
  tiposControl: TipoControl[];
  instituciones: Institucion[];
}

@Injectable()
export class CatalogosRepository {
  constructor(private readonly prisma: PrismaService) {}

  // ─────────────────────────── Lectura ───────────────────────────

  /**
   * RN-18. Las zonales se ofrecen siempre completas, sin filtrar por formulario.
   *
   * El modelo aprobado no tiene tabla puente entre formulario y zonal, y es coherente:
   * lo que delimita el formulario son los PUNTOS. Elegir una zonal ajena al formulario
   * devuelve una lista de puntos vacía, de modo que el filtro se aplica solo.
   */
  async listarZonales(): Promise<Zonal[]> {
    return this.prisma.zonal.findMany({
      where: { activo: true },
      orderBy: { orden: 'asc' },
    });
  }

  async buscarZonal(zonalId: number): Promise<Zonal | null> {
    return this.prisma.zonal.findUnique({ where: { id: zonalId } });
  }

  async catalogosDeFormulario(
    formularioId: number,
  ): Promise<CatalogosDelimitados> {
    const [puntos, tipos, instituciones] = await Promise.all([
      this.prisma.puntoEncuentro.findMany({
        where: { activo: true, formularios: { some: { formularioId } } },
        include: { zonal: true },
        orderBy: { nombre: 'asc' },
      }),
      this.prisma.tipoControl.findMany({
        where: { activo: true, formularios: { some: { formularioId } } },
        orderBy: { nombre: 'asc' },
      }),
      this.prisma.institucion.findMany({
        where: { activo: true, formularios: { some: { formularioId } } },
        orderBy: { sigla: 'asc' },
      }),
    ]);

    return { puntos, tiposControl: tipos, instituciones };
  }

  /** RN-17. El punto depende de la zonal, dentro de los del formulario. */
  async puntosDeFormularioYZonal(
    formularioId: number,
    zonalId: number,
  ): Promise<PuntoEncuentro[]> {
    return this.prisma.puntoEncuentro.findMany({
      where: {
        activo: true,
        zonalId,
        formularios: { some: { formularioId } },
      },
      orderBy: { nombre: 'asc' },
    });
  }

  // ───────────────── Denominaciones, para evitar duplicados ─────────────────

  async nombresDePuntosDeZonal(
    zonalId: number,
  ): Promise<{ id: number; nombre: string }[]> {
    return this.prisma.puntoEncuentro.findMany({
      where: { zonalId },
      select: { id: true, nombre: true },
    });
  }

  async nombresDeTiposControl(): Promise<{ id: number; nombre: string }[]> {
    return this.prisma.tipoControl.findMany({
      select: { id: true, nombre: true },
    });
  }

  async siglasDeInstituciones(): Promise<{ id: number; sigla: string }[]> {
    return this.prisma.institucion.findMany({
      select: { id: true, sigla: true },
    });
  }

  // ─────────────────────────── Escritura ───────────────────────────

  async crearPunto(
    datos: { nombre: string; zonalId: number },
    cliente: Prisma.TransactionClient,
  ): Promise<PuntoEncuentro> {
    return cliente.puntoEncuentro.create({ data: datos });
  }

  async actualizarPunto(
    id: number,
    datos: { nombre?: string; zonalId?: number; activo?: boolean },
    cliente: Prisma.TransactionClient,
  ): Promise<PuntoEncuentro> {
    return cliente.puntoEncuentro.update({ where: { id }, data: datos });
  }

  async buscarPunto(id: number): Promise<PuntoEncuentro | null> {
    return this.prisma.puntoEncuentro.findUnique({ where: { id } });
  }

  async crearTipoControl(
    nombre: string,
    cliente: Prisma.TransactionClient,
  ): Promise<TipoControl> {
    return cliente.tipoControl.create({ data: { nombre } });
  }

  async actualizarTipoControl(
    id: number,
    datos: { nombre?: string; activo?: boolean },
    cliente: Prisma.TransactionClient,
  ): Promise<TipoControl> {
    return cliente.tipoControl.update({ where: { id }, data: datos });
  }

  async buscarTipoControl(id: number): Promise<TipoControl | null> {
    return this.prisma.tipoControl.findUnique({ where: { id } });
  }

  async crearInstitucion(
    datos: { sigla: string; nombre: string },
    cliente: Prisma.TransactionClient,
  ): Promise<Institucion> {
    return cliente.institucion.create({ data: datos });
  }

  async actualizarInstitucion(
    id: number,
    datos: { sigla?: string; nombre?: string; activo?: boolean },
    cliente: Prisma.TransactionClient,
  ): Promise<Institucion> {
    return cliente.institucion.update({ where: { id }, data: datos });
  }

  async buscarInstitucion(id: number): Promise<Institucion | null> {
    return this.prisma.institucion.findUnique({ where: { id } });
  }

  // ──────────────────── Delimitación por formulario ────────────────────

  async vincularPunto(
    puntoId: number,
    formularioIds: number[],
    cliente: Prisma.TransactionClient,
  ): Promise<void> {
    if (formularioIds.length === 0) return;
    await cliente.formularioPunto.createMany({
      data: formularioIds.map((formularioId) => ({ formularioId, puntoId })),
      skipDuplicates: true,
    });
  }

  async vincularTipoControl(
    tipoId: number,
    formularioIds: number[],
    cliente: Prisma.TransactionClient,
  ): Promise<void> {
    if (formularioIds.length === 0) return;
    await cliente.formularioTipoControl.createMany({
      data: formularioIds.map((formularioId) => ({ formularioId, tipoId })),
      skipDuplicates: true,
    });
  }

  async vincularInstitucion(
    institucionId: number,
    formularioIds: number[],
    cliente: Prisma.TransactionClient,
  ): Promise<void> {
    if (formularioIds.length === 0) return;
    await cliente.formularioInstitucion.createMany({
      data: formularioIds.map((formularioId) => ({
        formularioId,
        institucionId,
      })),
      skipDuplicates: true,
    });
  }

  // ─────────────────────── Uso en cuadros históricos ───────────────────────

  /** RF-058. Cuántos operativos registran este punto de encuentro. */
  async contarOperativosConPunto(puntoId: number): Promise<number> {
    return this.prisma.operativo.count({
      where: { puntoEncuentroId: puntoId },
    });
  }

  async contarOperativosConTipoControl(tipoId: number): Promise<number> {
    return this.prisma.operativo.count({ where: { tipoControlId: tipoId } });
  }

  async contarOperativosConInstitucion(institucionId: number): Promise<number> {
    return this.prisma.operativoInstitucion.count({ where: { institucionId } });
  }

  /**
   * Ejecuta la operación dentro de una transacción.
   *
   * Mismo patrón que `ParametroPoliticaRepository`: solo la capa de infraestructura
   * puede tocar PrismaService. La extracción a una unidad de trabajo compartida está
   * registrada como refactor pendiente; no se hizo aquí para no modificar M-06, que
   * está a la espera de aprobación.
   */
  async ejecutarEnTransaccion<T>(
    operacion: (cliente: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    return this.prisma.$transaction(operacion);
  }
}
