/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Reportes · generador
 * Archivo: plantillas.repository.ts
 * Responsabilidad: Leer y escribir `t_reporte_plantilla`, siempre acotado a su dueño.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-10
 *
 * Toda lectura y escritura lleva `usuarioId`: una plantilla ajena no existe para quien pregunta.
 * Quitar es lógico (`activo = false`): libera el nombre (el índice único es parcial).
 */

import { Injectable } from '@nestjs/common';
import type { Prisma, ReportePlantilla } from '@prisma/client';

import { PrismaService } from '../../../prisma/prisma.service';

@Injectable()
export class PlantillasRepository {
  constructor(private readonly prisma: PrismaService) {}

  listarDe(usuarioId: number): Promise<ReportePlantilla[]> {
    return this.prisma.reportePlantilla.findMany({
      where: { usuarioId, activo: true },
      orderBy: { nombre: 'asc' },
    });
  }

  buscarDe(id: number, usuarioId: number): Promise<ReportePlantilla | null> {
    return this.prisma.reportePlantilla.findFirst({
      where: { id, usuarioId, activo: true },
    });
  }

  crear(
    datos: Prisma.ReportePlantillaUncheckedCreateInput,
  ): Promise<ReportePlantilla> {
    return this.prisma.reportePlantilla.create({ data: datos });
  }

  actualizar(
    id: number,
    datos: Prisma.ReportePlantillaUncheckedUpdateInput,
  ): Promise<ReportePlantilla> {
    return this.prisma.reportePlantilla.update({ where: { id }, data: datos });
  }
}
