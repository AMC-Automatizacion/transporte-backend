/**
 * Microservicio: ModuloInstruccion Backend
 * Módulo: Instrucción
 * Feature: N/A
 * Archivo: permissions.decorator.ts
 * Responsabilidad: Implementar la lógica correspondiente al archivo dentro del microservicio backend de instrucción.
 * Desarrollador:
 * Fecha: 24/03/2026
 */

import { SetMetadata } from '@nestjs/common';

export const PERMISSIONS_KEY = 'permissions';
export const Permissions = (...permissions: string[]) =>
  SetMetadata(PERMISSIONS_KEY, permissions);
