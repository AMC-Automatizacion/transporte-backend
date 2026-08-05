/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Maestro de personal
 * Archivo: funcionarios.repository.ts
 * Responsabilidad: Leer y escribir el maestro de funcionarios.
 * Desarrollador: Steven Matute
 * Fecha: 2026-08-05
 *
 * Único punto del submódulo que toca PrismaService para el personal.
 *
 * SIN ÍNDICES NUEVOS, y consta por qué: los dos que estas consultas necesitan ya
 * existen desde M-02, y además son PARCIALES, que es exactamente lo que hace falta.
 *
 *   idx_funcionario_area (func_area) WHERE func_activo = true
 *       cubre la consulta de personal elegible, que nunca pregunta por inactivos.
 *
 *   idx_disponibilidad_func (func_id, disp_desde, disp_hasta) WHERE func_id IS NOT NULL
 *       cubre la comprobación de ausencias, y deja fuera las filas de conductor y
 *       vehículo, que son las otras dos terceras partes de la tabla.
 *
 * Ver prisma/migrations/20260805134200_agrega_indices_parciales.
 */

import { Injectable } from '@nestjs/common';
import type {
  AreaPersonal,
  Funcionario,
  Prisma,
  RolDepartamental,
} from '@prisma/client';

import { PrismaService } from '../../../prisma/prisma.service';

/** Campos que la administración puede modificar de un funcionario. */
export interface CambiosFuncionario {
  cedula?: string;
  apellidos?: string;
  nombres?: string;
  telefono?: string | null;
  cargo?: string | null;
  area?: AreaPersonal;
  tipoContrato?: Funcionario['tipoContrato'];
  direccion?: RolDepartamental;
  activo?: boolean;
}

export interface FiltroPersonal {
  direccion?: RolDepartamental;
  area?: AreaPersonal;
  soloActivos?: boolean;
}

@Injectable()
export class FuncionariosRepository {
  constructor(private readonly prisma: PrismaService) {}

  async listar(filtro: FiltroPersonal = {}): Promise<Funcionario[]> {
    return this.prisma.funcionario.findMany({
      where: {
        direccion: filtro.direccion,
        area: filtro.area,
        activo: filtro.soloActivos === false ? undefined : true,
      },
      orderBy: [{ apellidos: 'asc' }, { nombres: 'asc' }],
    });
  }

  /**
   * Personal activo de las áreas indicadas.
   *
   * Recibe las áreas y no el formulario: el repositorio no sabe qué es un formulario,
   * y averiguarlo es del servicio, que lo pide al submódulo de configuración.
   */
  async listarPorAreas(areas: AreaPersonal[]): Promise<Funcionario[]> {
    if (areas.length === 0) return [];

    return this.prisma.funcionario.findMany({
      where: { activo: true, area: { in: areas } },
      orderBy: [{ apellidos: 'asc' }, { nombres: 'asc' }],
    });
  }

  async buscarPorId(id: number): Promise<Funcionario | null> {
    return this.prisma.funcionario.findUnique({ where: { id } });
  }

  async buscarPorCedula(cedula: string): Promise<Funcionario | null> {
    return this.prisma.funcionario.findUnique({ where: { cedula } });
  }

  async crear(
    datos: Prisma.FuncionarioCreateInput,
    cliente: Prisma.TransactionClient,
  ): Promise<Funcionario> {
    return cliente.funcionario.create({ data: datos });
  }

  async actualizar(
    id: number,
    cambios: CambiosFuncionario,
    cliente: Prisma.TransactionClient,
  ): Promise<Funcionario> {
    return cliente.funcionario.update({ where: { id }, data: cambios });
  }

  /** RF-055. Cuántos operativos históricos registran a esta persona. */
  async contarAsignaciones(funcionarioId: number): Promise<number> {
    return this.prisma.asignacionPersonal.count({ where: { funcionarioId } });
  }

  async ejecutarEnTransaccion<T>(
    operacion: (cliente: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    return this.prisma.$transaction(operacion);
  }
}
