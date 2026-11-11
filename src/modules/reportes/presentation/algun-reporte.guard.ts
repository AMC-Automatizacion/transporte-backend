/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Reportes · generador
 * Archivo: algun-reporte.guard.ts
 * Responsabilidad: Abrir Reportes (generador, centro de descargas y exportaciones) a quien tenga el
 *                  rol de reportes y AL MENOS UN permiso de reporte.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-10
 *
 * `@RequierePermiso` exige TODOS los permisos que lista; aquí basta uno de los cuatro. Qué reporte
 * puntual puede pedir lo vuelve a decidir el servicio con el permiso de ese tipo.
 *
 * POR ROL, ADEMÁS DEL PERMISO (2026-11-10): sin DIRECTOR entre sus roles, 403
 * `ROL_NO_AUTORIZADO` aunque «Permisos por rol» le haya concedido un reporte
 * (`acceso-reportes.ts`). La traza se firma con ese rol.
 */

import {
  Injectable,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';

import { PermisosService } from '../../../common/auth/application/permisos.service';
import type { UsuarioAutenticado } from '../../../common/auth/interfaces/usuario-autenticado.interface';
import { CODIGOS_ERROR } from '../../../common/errors/codigos-error';
import { AutorizacionError } from '../../../common/errors/errores-dominio';
import {
  MENSAJE_SOLO_DIRECCION,
  rolDeReportes,
} from '../application/politicas/acceso-reportes';
import { TIPOS_REPORTE } from '../application/politicas/alcance-reporte';

export const PERMISOS_DE_REPORTES = TIPOS_REPORTE.map((t) => `reportes:${t}`);

@Injectable()
export class AlgunReporteGuard implements CanActivate {
  constructor(private readonly permisos: PermisosService) {}

  async canActivate(contexto: ExecutionContext): Promise<boolean> {
    const usuario = contexto
      .switchToHttp()
      .getRequest<{ user?: UsuarioAutenticado }>().user;
    if (!usuario) return false;
    const roles = usuario.roles ?? [];
    const rol = rolDeReportes(roles);
    if (rol === undefined) {
      throw new AutorizacionError(
        CODIGOS_ERROR.ROL_NO_AUTORIZADO,
        MENSAJE_SOLO_DIRECCION,
      );
    }
    const suyos = await this.permisos.permisosDeRoles([rol]);
    if (PERMISOS_DE_REPORTES.some((p) => suyos.has(p))) {
      // El «sombrero» de la traza: el rol de reportes.
      usuario.rol = rol;
      return true;
    }
    throw new AutorizacionError(
      CODIGOS_ERROR.PERMISO_INSUFICIENTE,
      'Su perfil no tiene el permiso necesario para realizar esta acción.',
      { permisos: PERMISOS_DE_REPORTES },
    );
  }
}
