/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Identidad y acceso
 * Archivo: formulario-rol.guard.ts
 * Responsabilidad: Verificar que el formulario de la petición pertenece al rol.
 * Desarrollador: Steven Matute
 * Fecha: 2026-08-05
 *
 * PER-01. Un departamento no puede escribir en formularios que no le pertenecen,
 * **ni siquiera manipulando la petición**.
 *
 * De ahí la regla dura de esta guarda: la petición solo indica QUÉ formulario se
 * pretende usar; quién es su dueño lo dice la tabla `t_formulario`. Si la guarda
 * confiara en un campo del cuerpo para decidir la propiedad, bastaría con alterar ese
 * campo para escribir en un formulario ajeno.
 */

import {
  CanActivate,
  ExecutionContext,
  Injectable,
  ForbiddenException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';

import { CODIGOS_ERROR } from '../../errors/codigos-error';
import { AutorizacionError } from '../../errors/errores-dominio';
import {
  FORMULARIO_DESDE_KEY,
  type UbicacionFormulario,
} from '../decorators/formulario-desde.decorator';
import type { UsuarioAutenticado } from '../interfaces/usuario-autenticado.interface';
import { FormularioAutorizacionRepository } from '../infrastructure/formulario-autorizacion.repository';

@Injectable()
export class FormularioRolGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly repositorio: FormularioAutorizacionRepository,
  ) {}

  async canActivate(contexto: ExecutionContext): Promise<boolean> {
    const ubicacion = this.reflector.getAllAndOverride<UbicacionFormulario>(
      FORMULARIO_DESDE_KEY,
      [contexto.getHandler(), contexto.getClass()],
    );

    // Sin decorador, el endpoint no trabaja sobre un formulario concreto.
    if (!ubicacion) return true;

    const peticion = contexto
      .switchToHttp()
      .getRequest<Request & { user?: UsuarioAutenticado }>();

    const usuario = peticion.user;
    if (!usuario) {
      throw new ForbiddenException('La identidad no está resuelta.');
    }

    const codigo = extraerCodigo(peticion, ubicacion);
    if (!codigo) {
      throw new AutorizacionError(
        CODIGOS_ERROR.FORMULARIO_NO_AUTORIZADO,
        'Debe indicar el formulario sobre el que desea trabajar.',
      );
    }

    const formulario = await this.repositorio.buscarPorCodigo(codigo);

    if (!formulario || !formulario.activo) {
      // Un formulario inexistente o dado de baja se responde como no autorizado y no
      // como no encontrado: así la respuesta no revela qué códigos existen.
      throw new AutorizacionError(
        CODIGOS_ERROR.FORMULARIO_NO_AUTORIZADO,
        'El formulario seleccionado no corresponde a su departamento.',
        { formularioCodigo: codigo },
      );
    }

    const esDueno = formulario.rolDueno === usuario.rol;
    const esCompartido = formulario.rolCompartido === usuario.rol;

    if (!esDueno && !esCompartido) {
      throw new AutorizacionError(
        CODIGOS_ERROR.FORMULARIO_NO_AUTORIZADO,
        `El formulario ${formulario.nombre} no corresponde a su departamento.`,
        { formularioCodigo: codigo, rol: usuario.rol },
      );
    }

    return true;
  }
}

/** Lee el código del formulario del lugar que indica el decorador. */
function extraerCodigo(
  peticion: Request,
  ubicacion: UbicacionFormulario,
): string | undefined {
  const contenedor = peticion[ubicacion.origen] as
    | Record<string, unknown>
    | undefined;
  const valor = contenedor?.[ubicacion.propiedad];
  return typeof valor === 'string' && valor.length > 0 ? valor : undefined;
}
