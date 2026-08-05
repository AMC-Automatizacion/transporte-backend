/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Parámetros de política
 * Archivo: parametro-politica.repository.ts
 * Responsabilidad: Leer y escribir los umbrales de política institucional.
 * Desarrollador: Steven Matute
 * Fecha: 2026-08-05
 *
 * Único punto del submódulo que toca PrismaService. Ver docs/IMPLEMENTATION_GUIDE.md §13.3.
 */

import { Injectable } from '@nestjs/common';
import type { ParametroPolitica, Prisma } from '@prisma/client';

import { PrismaService } from '../../../prisma/prisma.service';

@Injectable()
export class ParametroPoliticaRepository {
  constructor(private readonly prisma: PrismaService) {}

  async listar(): Promise<ParametroPolitica[]> {
    return this.prisma.parametroPolitica.findMany({ orderBy: { id: 'asc' } });
  }

  async buscarPorClave(clave: string): Promise<ParametroPolitica | null> {
    return this.prisma.parametroPolitica.findUnique({ where: { clave } });
  }

  async actualizarValor(
    clave: string,
    valor: string,
    modificadoPor: number,
    cliente: Prisma.TransactionClient,
  ): Promise<ParametroPolitica> {
    return cliente.parametroPolitica.update({
      where: { clave },
      data: { valor, modificadoPor },
    });
  }

  /**
   * Ejecuta la operación dentro de una transacción.
   *
   * Vive aquí y no en el servicio porque solo la capa de infraestructura puede tocar
   * PrismaService. Cuando un servicio necesite abarcar VARIOS repositorios en una
   * misma transacción —el registro de un operativo escribe cinco tablas— convendrá
   * extraer una unidad de trabajo compartida en lugar de repetir esto.
   */
  async ejecutarEnTransaccion<T>(
    operacion: (cliente: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    return this.prisma.$transaction(operacion);
  }
}
