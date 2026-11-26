/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Matriz consolidada
 * Archivo: matriz-acceso.guard.ts
 * Responsabilidad: Dejar ver y exportar la matriz solo a la Dirección, y fijar su rol activo.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-12
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 * LA MATRIZ ES SOLO DEL ROL DIRECTOR (decisión del 2026-11-13).
 *
 * El 2026-11-12 el Aprobador recibió `matriz:ver` con la matriz recortada a su departamento. El
 * negocio lo revirtió: el Aprobador solo ve la Jornada del Día, y la Matriz —el compilado completo
 * que circulaba por WhatsApp, el problema que originó el encargo— la ve solo la Dirección.
 *
 * El permiso `matriz:ver` se administra en «Permisos por rol» y podría concederse a otro rol por
 * error; esta guarda va en TODO `MatrizController` (consultar, PDF y Excel) y exige además el rol
 * DIRECTOR: cualquier otro recibe 403 aunque tenga el permiso. Mismo patrón que `DirectorGuard`
 * (órdenes) y `AlgunReporteGuard` (reportes).
 *
 * FIJA EL ROL ACTIVO: es el que el libro escribe en «Exportado por».
 * ═══════════════════════════════════════════════════════════════════════════════
 */

import {
  Injectable,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { RolDepartamental } from '@prisma/client';

import type { UsuarioAutenticado } from '../../../common/auth/interfaces/usuario-autenticado.interface';
import { CODIGOS_ERROR } from '../../../common/errors/codigos-error';
import { AutorizacionError } from '../../../common/errors/errores-dominio';

/** Los roles que ven la matriz consolidada. Espejo: `config/matriz.ts` del frontend. */
export const ROLES_DE_MATRIZ: readonly RolDepartamental[] = [
  RolDepartamental.DIRECTOR,
];

export const MENSAJE_SOLO_DIRECCION_MATRIZ =
  'Solo la Dirección ve la matriz consolidada.';

@Injectable()
export class MatrizAccesoGuard implements CanActivate {
  canActivate(contexto: ExecutionContext): boolean {
    const usuario = contexto
      .switchToHttp()
      .getRequest<{ user?: UsuarioAutenticado }>().user;
    const rol = usuario?.roles.find((uno) => ROLES_DE_MATRIZ.includes(uno));

    if (usuario && rol) {
      usuario.rol = rol;
      return true;
    }

    throw new AutorizacionError(
      CODIGOS_ERROR.ROL_NO_AUTORIZADO,
      MENSAJE_SOLO_DIRECCION_MATRIZ,
    );
  }
}
