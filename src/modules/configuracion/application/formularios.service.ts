/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Formularios y catálogos
 * Archivo: formularios.service.ts
 * Responsabilidad: Publicar la definición de los nueve formularios y su acceso por rol.
 * Desarrollador: Steven Matute
 * Fecha: 2026-08-05
 *
 * ES EL SERVICIO QUE `operativos` CONSUMIRÁ POR CONTRATO. La comunicación entre
 * submódulos es por servicio publicado: ningún otro submódulo consultará
 * `FormulariosRepository`. Ver docs/IMPLEMENTATION_GUIDE.md §6.
 *
 * LOS COLORES SALEN DE AQUÍ. El frontend no los define ni los interpreta: son dato
 * institucional del Excel aprobado y viajan en la respuesta. Ver FASE5 §10.2.
 */

import { Injectable } from '@nestjs/common';
import type { RolDepartamental } from '@prisma/client';

import { RecursoNoEncontradoError } from '../../../common/errors/errores-dominio';
import {
  FormulariosRepository,
  type FormularioConAreas,
} from '../infrastructure/formularios.repository';
import {
  accesoDe,
  leCorresponde,
  type AccesoFormulario,
} from './reglas-formulario';

export interface FormularioConAcceso {
  formulario: FormularioConAreas;
  acceso: AccesoFormulario;
}

@Injectable()
export class FormulariosService {
  constructor(private readonly repositorio: FormulariosRepository) {}

  /**
   * PER-01. Los formularios que el rol puede abrir, con el acceso que tiene sobre
   * cada uno. La lista NO se filtra en el cliente: llega ya filtrada.
   */
  async obtenerPermitidos(
    rol: RolDepartamental,
  ): Promise<FormularioConAcceso[]> {
    const formularios = await this.repositorio.listarActivos();

    return formularios
      .filter((formulario) => leCorresponde(formulario, rol))
      .map((formulario) => ({
        formulario,
        acceso: accesoDe(formulario, rol),
      }));
  }

  /**
   * Definición completa de un formulario vigente.
   *
   * Un código inexistente o dado de baja produce 404. A diferencia de
   * `FormularioRolGuard` —que responde «no autorizado» para no revelar qué códigos
   * existen— aquí el rol ya está autenticado y consulta el catálogo institucional:
   * ocultar la inexistencia solo dificultaría el diagnóstico.
   */
  async obtenerDefinicion(codigo: string): Promise<FormularioConAreas> {
    const formulario = await this.repositorio.buscarPorCodigo(codigo);

    if (!formulario) {
      throw new RecursoNoEncontradoError(
        `No existe un formulario vigente con el código ${codigo}.`,
        { codigo },
      );
    }
    return formulario;
  }

  /** Valida que los formularios a los que se quiere vincular un valor existan. */
  async verificarExisten(formularioIds: number[]): Promise<number[]> {
    const existentes = await this.repositorio.filtrarExistentes(formularioIds);
    return formularioIds.filter((id) => !existentes.includes(id));
  }
}
