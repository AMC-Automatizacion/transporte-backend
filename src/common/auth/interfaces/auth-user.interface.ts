/**
 * Microservicio: ModuloInstruccion Backend
 * Módulo: Instrucción
 * Feature: N/A
 * Archivo: auth-user.interface.ts
 * Responsabilidad: Implementar la lógica correspondiente al archivo dentro del microservicio backend de instrucción.
 * Desarrollador:
 * Fecha: 24/03/2026
 */

export interface AuthUser {
  id: string;
  email?: string;
  roles?: string[];
  permissions?: string[];
}
