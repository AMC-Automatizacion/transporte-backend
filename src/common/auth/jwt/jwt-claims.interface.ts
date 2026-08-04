/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: N/A
 * Archivo: jwt-claims.interface.ts
 * Responsabilidad: Ver la descripción del elemento exportado.
 * Desarrollador:
 * Fecha: 24/03/2026
 */

export interface JwtClaims {
  sub: string;
  email?: string;
  roles?: string[];
  permissions?: string[];
  iat?: number;
  exp?: number;
}
