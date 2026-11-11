/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Reportes · generador
 * Archivo: acceso-reportes.spec.ts
 * Responsabilidad: Fijar que Reportes, por ahora, es solo de quien tiene el rol DIRECTOR.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-10
 */

import { RolDepartamental } from '@prisma/client';

import { rolDeReportes, tieneRolDeReportes } from './acceso-reportes';

describe('acceso a Reportes por rol', () => {
  it('la Dirección entra, también con un rol departamental', () => {
    const roles = [
      RolDepartamental.DMIP_INSPECCIONES,
      RolDepartamental.DIRECTOR,
    ];
    expect(tieneRolDeReportes([RolDepartamental.DIRECTOR])).toBe(true);
    expect(tieneRolDeReportes(roles)).toBe(true);
    expect(rolDeReportes(roles)).toBe(RolDepartamental.DIRECTOR);
  });

  it.each([
    RolDepartamental.DAF,
    RolDepartamental.DMIP_OPERATIVOS,
    RolDepartamental.DMIP_INSPECCIONES,
    RolDepartamental.DMIT_INSTRUCTOR,
    RolDepartamental.ADMINISTRADOR,
  ])('%s sin DIRECTOR no entra', (rol) => {
    expect(tieneRolDeReportes([rol])).toBe(false);
    expect(rolDeReportes([rol])).toBeUndefined();
  });
});
