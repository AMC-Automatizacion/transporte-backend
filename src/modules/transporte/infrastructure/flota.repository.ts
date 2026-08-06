/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Asignación de transporte
 * Archivo: flota.repository.ts
 * Responsabilidad: Leer y administrar el catálogo de conductores y vehículos.
 * Desarrollador: Steven Matute
 * Fecha: 2026-08-06
 *
 * UN SOLO REPOSITORIO PARA LAS DOS TABLAS, y no dos como sugiere el plan. `t_conductor`
 * y `t_vehiculo` no se consultan por separado casi nunca: el conductor viaja con su
 * vehículo habitual —de ahí sale la placa que se propone (caso 9)— y la administración
 * de la flota los mantiene juntos. Partirlo obligaría a que el servicio compusiera esa
 * relación a mano en cada consulta.
 *
 * LEE `t_disponibilidad` PARA LOS DOS. Es la misma tabla que usa el personal, con la
 * referencia puesta en `cond_id` o en `vehi_id`. RN-45 excluye del desplegable a quien
 * está ausente, y `MANTENIMIENTO` existe en el enumerado exactamente para el vehículo.
 */

import { Injectable } from '@nestjs/common';
import {
  EstadoDisponibilidad,
  type Conductor,
  type Prisma,
  type Vehiculo,
} from '@prisma/client';

import { RepositorioPrisma } from '../../../common/persistencia/repositorio-prisma';
import { PrismaService } from '../../../prisma/prisma.service';

/** Conductor con el vehículo que conduce habitualmente. Caso 9 del plan. */
export type ConductorConVehiculo = Prisma.ConductorGetPayload<{
  include: { vehiculoHabitual: true };
}>;

export interface DatosConductor {
  cedula: string;
  nombreCompleto: string;
  telefono?: string | null;
  licenciaTipo?: string | null;
  vehiculoHabitualId?: number | null;
}

export interface CambiosConductor {
  nombreCompleto?: string;
  telefono?: string | null;
  licenciaTipo?: string | null;
  vehiculoHabitualId?: number | null;
  activo?: boolean;
}

export interface DatosVehiculo {
  placa: string;
  descripcion?: string | null;
}

export interface CambiosVehiculo {
  placa?: string;
  descripcion?: string | null;
  activo?: boolean;
}

@Injectable()
export class FlotaRepository extends RepositorioPrisma {
  constructor(prisma: PrismaService) {
    super(prisma);
  }

  // ─────────────────────────── Conductores ───────────────────────────

  async listarConductores(soloActivos = true): Promise<ConductorConVehiculo[]> {
    return this.prisma.conductor.findMany({
      where: soloActivos ? { activo: true } : {},
      include: { vehiculoHabitual: true },
      orderBy: { nombreCompleto: 'asc' },
    });
  }

  async buscarConductor(id: number): Promise<ConductorConVehiculo | null> {
    return this.prisma.conductor.findUnique({
      where: { id },
      include: { vehiculoHabitual: true },
    });
  }

  async buscarConductorPorCedula(cedula: string): Promise<Conductor | null> {
    return this.prisma.conductor.findUnique({ where: { cedula } });
  }

  async crearConductor(
    datos: DatosConductor,
    cliente: Prisma.TransactionClient,
  ): Promise<Conductor> {
    return cliente.conductor.create({ data: datos });
  }

  async actualizarConductor(
    id: number,
    cambios: CambiosConductor,
    cliente: Prisma.TransactionClient,
  ): Promise<Conductor> {
    return cliente.conductor.update({ where: { id }, data: cambios });
  }

  // ─────────────────────────── Vehículos ───────────────────────────

  async listarVehiculos(soloActivos = true): Promise<Vehiculo[]> {
    return this.prisma.vehiculo.findMany({
      where: soloActivos ? { activo: true } : {},
      orderBy: { placa: 'asc' },
    });
  }

  async buscarVehiculo(id: number): Promise<Vehiculo | null> {
    return this.prisma.vehiculo.findUnique({ where: { id } });
  }

  async buscarVehiculoPorPlaca(placa: string): Promise<Vehiculo | null> {
    return this.prisma.vehiculo.findUnique({ where: { placa } });
  }

  async crearVehiculo(
    datos: DatosVehiculo,
    cliente: Prisma.TransactionClient,
  ): Promise<Vehiculo> {
    return cliente.vehiculo.create({ data: datos });
  }

  async actualizarVehiculo(
    id: number,
    cambios: CambiosVehiculo,
    cliente: Prisma.TransactionClient,
  ): Promise<Vehiculo> {
    return cliente.vehiculo.update({ where: { id }, data: cambios });
  }

  // ─────────────────────────── Disponibilidad ───────────────────────────

  /**
   * RN-45. Identificadores de los conductores ausentes en la fecha.
   *
   * Se devuelve el conjunto de los EXCLUIDOS y no el de los disponibles: la lista
   * completa ya la tiene quien pregunta, y así una consulta sirve para filtrar cualquier
   * grupo sin repetir la comparación.
   */
  async conductoresAusentes(fecha: Date): Promise<Set<number>> {
    const filas = await this.prisma.disponibilidad.findMany({
      where: {
        conductorId: { not: null },
        desde: { lte: fecha },
        hasta: { gte: fecha },
        estado: { not: EstadoDisponibilidad.DISPONIBLE },
      },
      select: { conductorId: true },
    });

    return new Set(
      filas
        .map((fila) => fila.conductorId)
        .filter((id): id is number => id !== null),
    );
  }

  /** Ausencia del vehículo en la fecha. `MANTENIMIENTO` es la suya. */
  async ausenciaDeVehiculo(
    vehiculoId: number,
    fecha: Date,
  ): Promise<{ estado: EstadoDisponibilidad; hasta: Date } | null> {
    return this.prisma.disponibilidad.findFirst({
      where: {
        vehiculoId,
        desde: { lte: fecha },
        hasta: { gte: fecha },
        estado: { not: EstadoDisponibilidad.DISPONIBLE },
      },
      select: { estado: true, hasta: true },
      orderBy: { hasta: 'desc' },
    });
  }

  /** Cuántos operativos usan al conductor o al vehículo. Para la baja lógica. */
  async contarOperativosDeConductor(conductorId: number): Promise<number> {
    return this.prisma.operativo.count({ where: { conductorId } });
  }

  async contarOperativosDeVehiculo(vehiculoId: number): Promise<number> {
    return this.prisma.operativo.count({ where: { vehiculoId } });
  }
}
