/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Identidad y acceso
 * Archivo: formulario-autorizacion.repository.ts
 * Responsabilidad: Consultar en la base quién es dueño de cada formulario.
 * Desarrollador: Steven Matute
 * Fecha: 2026-08-05
 *
 * Único punto de la cadena de autorización que toca la persistencia.
 */

import { Injectable } from '@nestjs/common';
import type { RolDepartamental } from '@prisma/client';

import { PrismaService } from '../../../prisma/prisma.service';

export interface AutorizacionFormulario {
  codigo: string;
  nombre: string;
  rolDueno: RolDepartamental;
  rolCompartido: RolDepartamental | null;
  cupoCompartido: number | null;
  activo: boolean;
}

@Injectable()
export class FormularioAutorizacionRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** Devuelve la propiedad departamental del formulario, o null si no existe. */
  async buscarPorCodigo(
    codigo: string,
  ): Promise<AutorizacionFormulario | null> {
    return this.prisma.formulario.findUnique({
      where: { codigo },
      select: {
        codigo: true,
        nombre: true,
        rolDueno: true,
        rolCompartido: true,
        cupoCompartido: true,
        activo: true,
      },
    });
  }
}
