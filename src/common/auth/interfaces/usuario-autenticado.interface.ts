/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Identidad y acceso
 * Archivo: usuario-autenticado.interface.ts
 * Responsabilidad: Declarar la identidad resuelta que viaja en la petición.
 * Desarrollador: Steven Matute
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
}
