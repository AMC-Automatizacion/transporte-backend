/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Identidad y acceso
 * Archivo: identidad.guard.ts
 * Responsabilidad: Resolver quién realiza la petición y dejarlo en `request.user`.
 * Desarrollador: Steven Matute
 * Fecha: 2026-08-05
 *
 * ES EL ÚNICO PUNTO PROVISIONAL DEL SISTEMA. El microservicio de identidad contra
 * Active Directory está en desarrollo. Toda la cadena de autorización que viene
 * después —Roles, FormularioRol y VentanaCarga— está construida en su forma
 * definitiva y NO cambiará cuando llegue: lo único que cambia es cómo se llena
 * `request.user`. Ver docs/FASE4-arquitectura-tecnica.md §9.
 *
 * En E12 se implementa aquí el modo JWT y se retira `usuarios-prueba.ts`. Un archivo
 * y una variable de entorno. Esa es la medida del acierto del diseño.
 */

import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request } from 'express';

import { appConfig } from '../../../config/app.config';
import { registrarIdentidad } from '../../contexto/contexto-peticion';
import type { UsuarioAutenticado } from '../interfaces/usuario-autenticado.interface';
import { buscarPerfilPrueba } from '../usuarios-prueba';

/** Cabecera que transporta la identidad mientras el modo provisional esté activo. */
export const CABECERA_USUARIO_PRUEBA = 'x-usuario-prueba';

@Injectable()
export class IdentidadGuard implements CanActivate {
  canActivate(contexto: ExecutionContext): boolean {
    const peticion = contexto
      .switchToHttp()
      .getRequest<Request & { user?: UsuarioAutenticado }>();

    const usuario = this.resolver(peticion);

    if (!usuario) {
      throw new UnauthorizedException(
        'No se pudo identificar al usuario de la petición.',
      );
    }

    peticion.user = usuario;
    // Deja la identidad disponible para el registro y la auditoría sin que cada
    // servicio tenga que arrastrarla. Ver common/contexto/contexto-peticion.ts.
    registrarIdentidad(usuario.usuarioId, usuario.rol);

    return true;
  }

  private resolver(peticion: Request): UsuarioAutenticado | undefined {
    // La cabecera de pruebas se acepta ÚNICAMENTE con el modo provisional activo.
    // En producción la variable es falsa y la cabecera se ignora por completo.
    if (!appConfig.modoIdentidadProvisional) {
      return undefined;
    }

    const cabecera = peticion.headers[CABECERA_USUARIO_PRUEBA];
    const valor = Array.isArray(cabecera) ? cabecera[0] : cabecera;
    if (!valor) return undefined;

    const usuarioId = Number(valor);
    if (!Number.isInteger(usuarioId)) return undefined;

    return buscarPerfilPrueba(usuarioId);
  }
}
