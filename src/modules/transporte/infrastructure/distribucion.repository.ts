/**
 * App: Transporte
 * Módulo: Transporte (DAF)
 * Feature: Planificar el día · Reporte de distribución
 * Archivo: distribucion.repository.ts
 * Responsabilidad: Leer y escribir las notas y citas de taller de una jornada (`t_nota_distribucion`).
 * Desarrollador: Jose Sosa
 * Fecha: 2026-12-02
 */

import { Injectable } from '@nestjs/common';
import type { NotaDistribucion, Prisma } from '@prisma/client';

import { RepositorioPrisma } from '../../../common/persistencia/repositorio-prisma';
import { PrismaService } from '../../../prisma/prisma.service';

@Injectable()
export class DistribucionRepository extends RepositorioPrisma {
  constructor(prisma: PrismaService) {
    super(prisma);
  }

  async notasDe(fecha: Date): Promise<NotaDistribucion[]> {
    return this.prisma.notaDistribucion.findMany({
      where: { fecha },
      orderBy: [{ tipo: 'asc' }, { id: 'asc' }],
    });
  }

  async nota(id: number): Promise<NotaDistribucion | null> {
    return this.prisma.notaDistribucion.findUnique({ where: { id } });
  }

  async crearNota(
    datos: {
      fecha: Date;
      tipo: 'NOTA' | 'CITA';
      conductor: string | null;
      placa: string | null;
      detalle: string;
      registradoPor: number;
    },
    cliente: Prisma.TransactionClient,
  ): Promise<NotaDistribucion> {
    return cliente.notaDistribucion.create({ data: datos });
  }

  async borrarNota(
    id: number,
    cliente: Prisma.TransactionClient,
  ): Promise<void> {
    await cliente.notaDistribucion.delete({ where: { id } });
  }
}
