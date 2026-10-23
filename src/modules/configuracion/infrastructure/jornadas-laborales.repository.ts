/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Jornada laboral
 * Archivo: jornadas-laborales.repository.ts
 * Responsabilidad: Leer y escribir el catálogo de jornadas laborales (t_jornada_laboral).
 * Desarrollador: Jose Sosa
 * Fecha: 2026-10-23
 *
 * Solo acceso a datos, por Prisma (sin SQL crudo). Las reglas —nombre único, días y horas válidos,
 * no desactivar sin avisar— viven en el servicio y en los CHECK de la migración 20261023100000.
 */

import { Injectable } from '@nestjs/common';
import type { JornadaLaboral, Prisma } from '@prisma/client';

import { RepositorioPrisma } from '../../../common/persistencia/repositorio-prisma';
import { PrismaService } from '../../../prisma/prisma.service';

/** Lo que se escribe de una jornada. */
export interface DatosJornadaLaboral {
  nombre: string;
  dias: number[];
  horaInicio: string | null;
  horaFin: string | null;
}

/** Una jornada con cuántas personas y conductores la tienen asignada. */
export type JornadaConUso = JornadaLaboral & {
  _count: { funcionarios: number; conductores: number };
};

@Injectable()
export class JornadasLaboralesRepository extends RepositorioPrisma {
  constructor(prisma: PrismaService) {
    super(prisma);
  }

  /** Todas, incluidas las inactivas, con su uso: la pantalla de administración las distingue. */
  async listar(): Promise<JornadaConUso[]> {
    return this.prisma.jornadaLaboral.findMany({
      include: {
        _count: { select: { funcionarios: true, conductores: true } },
      },
      orderBy: [{ activo: 'desc' }, { nombre: 'asc' }],
    });
  }

  async buscar(
    id: number,
    cliente: Prisma.TransactionClient = this.prisma,
  ): Promise<JornadaConUso | null> {
    return cliente.jornadaLaboral.findUnique({
      where: { id },
      include: {
        _count: { select: { funcionarios: true, conductores: true } },
      },
    });
  }

  /** La jornada con ese nombre, sin distinguir mayúsculas: dos «24/7» no pueden convivir. */
  async buscarPorNombre(nombre: string): Promise<JornadaLaboral | null> {
    return this.prisma.jornadaLaboral.findFirst({
      where: { nombre: { equals: nombre, mode: 'insensitive' } },
    });
  }

  async crear(
    datos: DatosJornadaLaboral,
    usuarioId: number,
    cliente: Prisma.TransactionClient,
  ): Promise<JornadaLaboral> {
    return cliente.jornadaLaboral.create({
      data: { ...datos, creadoPor: usuarioId, modificadoPor: usuarioId },
    });
  }

  async actualizar(
    id: number,
    cambios: Partial<DatosJornadaLaboral> & { activo?: boolean },
    usuarioId: number,
    cliente: Prisma.TransactionClient,
  ): Promise<JornadaLaboral> {
    return cliente.jornadaLaboral.update({
      where: { id },
      data: { ...cambios, modificadoPor: usuarioId },
    });
  }
}
