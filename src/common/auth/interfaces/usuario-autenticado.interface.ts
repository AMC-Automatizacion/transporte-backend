/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Identidad y acceso
 * Archivo: usuario-autenticado.interface.ts
 * Responsabilidad: Declarar la identidad resuelta que viaja en la petición.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-08-05
 *
 * Extiende `AuthUser`, el contrato que ya consume el `RolesGuard` existente. Por eso
 * incluye `roles` como arreglo: permite reutilizar esa guarda **sin modificarla**,
 * conforme a docs/IMPLEMENTATION_GUIDE.md §0.2.
 */

import type { RolDepartamental } from '@prisma/client';

import type { AuthUser } from './auth-user.interface';

export interface UsuarioAutenticado extends AuthUser {
  /** Identificador numérico del usuario, que es el que audita la traza. */
  usuarioId: number;
  /** Rol departamental único del módulo. Es la fuente de toda autorización. */
  rol: RolDepartamental;
  nombre: string;
  /** Mismo rol en forma de arreglo, para el `RolesGuard` heredado. */
  roles: string[];
  /**
   * Usuario con el que Auth central acreditó la sesión.
   *
   * OBLIGATORIO desde la etapa 5. Era opcional mientras existía el modo provisional, que
   * fijaba la identidad con una cabecera y no tenía ninguno; retirado aquél, toda
   * identidad viene de un canje y siempre trae su usuario de Auth.
   *
   * Se usa para devolver el perfil en `GET /auth/session` y para la traza; **ninguna
   * decisión de autorización depende de este campo**, que sigue siendo `rol`.
   */
  usuarioAuth: string;
}
