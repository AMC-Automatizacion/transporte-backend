/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Reportes · generador
 * Archivo: acceso-reportes.ts
 * Responsabilidad: Decir quién entra a Reportes por su ROL, además del permiso.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-10
 *
 * POR AHORA LOS REPORTES SON DE LA DIRECCIÓN (decisión del negocio, 2026-11-10): hace falta el rol
 * DIRECTOR entre los de la sesión Y el permiso del reporte. Un permiso de reportes concedido a otro
 * rol desde «Permisos por rol» no abre nada mientras esta regla siga así.
 *
 * Para abrir los reportes a otro rol se cambia `ROLES_DE_REPORTES` (y su espejo del frontend,
 * `utils/reportes.util.ts`); el recorte del alcance por formularios ya está construido.
 */

import { RolDepartamental } from '@prisma/client';

export const ROLES_DE_REPORTES: readonly RolDepartamental[] = [
  RolDepartamental.DIRECTOR,
];

export const MENSAJE_SOLO_DIRECCION =
  'Por ahora los reportes son solo de la Dirección.';

/** ¿Alguno de los roles de la sesión puede usar Reportes? */
export const tieneRolDeReportes = (
  roles: readonly RolDepartamental[],
): boolean => roles.some((r) => ROLES_DE_REPORTES.includes(r));

/** El rol con que se firma la traza: el primero de los de reportes que tenga. */
export const rolDeReportes = (
  roles: readonly RolDepartamental[],
): RolDepartamental | undefined =>
  ROLES_DE_REPORTES.find((r) => roles.includes(r));
