/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Formularios y catálogos
 * Archivo: formularios.repository.ts
 * Responsabilidad: Leer la definición completa de los nueve formularios.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-08-05
 *
 * NO DUPLICA a `common/auth/infrastructure/formulario-autorizacion.repository.ts`.
 * Aquel lee cinco columnas —las que deciden la propiedad departamental— y existe para
 * que la cadena de autorización no dependa de un submódulo de negocio. Este lee la
 * definición completa: colores, política de vehículo, áreas admitidas y delimitación
 * de catálogos. Son dos lecturas distintas de la misma tabla, con dueños distintos.
 *
 * SIN ÍNDICES NUEVOS, y es una decisión, no un olvido. `t_formulario` tiene nueve
 * filas: `idx_formulario_orden` e `idx_formulario_rol_dueno` ya existen y el filtro
 * por `form_rol_compartido` recorre la tabla entera en menos tiempo del que costaría
 * consultar un índice. Ver M07_FORMULARIOS_CATALOGOS.md §3.
 */

import { Injectable } from '@nestjs/common';
import type { FormularioPrefijo, Prisma } from '@prisma/client';

import { PrismaService } from '../../../prisma/prisma.service';

/** Formulario con las áreas de personal que admite. */
export type FormularioConAreas = Prisma.FormularioGetPayload<{
  include: { areas: true; roles: true };
}>;

@Injectable()
export class FormulariosRepository {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Todos los formularios vigentes, en el orden de presentación del cuadro.
   *
   * Los dados de baja no se devuelven nunca: `FormularioRolGuard` tampoco los admite,
   * y ofrecer en la interfaz un formulario que la guarda rechazará al guardar es una
   * contradicción que el funcionario paga.
   */
  async listarActivos(): Promise<FormularioConAreas[]> {
    return this.prisma.formulario.findMany({
      where: { activo: true },
      include: { areas: true, roles: true },
      orderBy: { orden: 'asc' },
    });
  }

  async buscarPorCodigo(codigo: string): Promise<FormularioConAreas | null> {
    return this.prisma.formulario.findFirst({
      where: { codigo, activo: true },
      include: { areas: true, roles: true },
    });
  }

  /**
   * Prefijos de identificador del formulario. Agregado en M-14.
   *
   * `uq_formulario_prefijo_area` admite un prefijo por área, más uno sin área. El
   * predeterminado va primero para que quien elige no tenga que ordenarlos.
   */
  async prefijosDe(formularioId: number): Promise<FormularioPrefijo[]> {
    return this.prisma.formularioPrefijo.findMany({
      where: { formularioId },
      orderBy: [{ esPredeterminado: 'desc' }, { id: 'asc' }],
    });
  }

  /** Comprueba qué identificadores de la lista existen. Para validar la delimitación. */
  async filtrarExistentes(formularioIds: number[]): Promise<number[]> {
    if (formularioIds.length === 0) return [];

    const filas = await this.prisma.formulario.findMany({
      where: { id: { in: formularioIds } },
      select: { id: true },
    });
    return filas.map((fila) => fila.id);
  }
}
