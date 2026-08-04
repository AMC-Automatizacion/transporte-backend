/**
 * Microservicio: ModuloInstruccion Backend
 * Módulo: Instrucción
 * Feature: N/A
 * Archivo: roles.decorator.ts
 * Responsabilidad: Implementar la lógica correspondiente al archivo dentro del microservicio backend de instrucción.
 * Desarrollador:
 * Fecha: 24/03/2026
 */

import { SetMetadata } from '@nestjs/common';

export const ROLES_KEY = 'roles';
export const Roles = (...roles: string[]) => SetMetadata(ROLES_KEY, roles);
