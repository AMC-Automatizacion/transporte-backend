/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Identidad y acceso (RBAC)
 * Archivo: matriz-permisos.ts
 * Responsabilidad: Documentar la semilla de la matriz rol<->permiso (fuente de verdad).
 * Desarrollador: Jose Sosa
 * Fecha: 2026-09-16
 *
 * ESPEJO DE LA SEMILLA SQL de `20260916180000_rbac_permisos`. La autoridad en runtime es la
 * tabla `t_rol_permiso` (la lee `PermisosService`); esta constante existe para las pruebas y
 * para leer de un vistazo qué otorga cada permiso. Ambas deben coincidir: la prueba de
 * integración `rbac.integracion-spec` verifica que la base y esta constante digan lo mismo.
 */

import { RolDepartamental as R } from '@prisma/client';

/** Permiso atómico -> roles que lo tienen en la semilla (paridad con los `@Roles` de origen). */
export const SEMILLA_ROL_PERMISO: Record<string, R[]> = {
  'operativos:leer': [
    R.DMIP_OPERATIVOS,
    R.DMIP_INSPECCIONES,
    R.DMIT_INSTRUCTOR,
    R.DAF,
    R.DIRECTOR,
  ],
  'operativos:registrar': [
    R.DMIP_OPERATIVOS,
    R.DMIP_INSPECCIONES,
    R.DMIT_INSTRUCTOR,
  ],
  'operativos:editar': [
    R.DMIP_OPERATIVOS,
    R.DMIP_INSPECCIONES,
    R.DMIT_INSTRUCTOR,
  ],
  'operativos:retirar': [
    R.DMIP_OPERATIVOS,
    R.DMIP_INSPECCIONES,
    R.DMIT_INSTRUCTOR,
  ],
  'operativos:personal:gestionar': [
    R.DMIP_OPERATIVOS,
    R.DMIP_INSPECCIONES,
    R.DMIT_INSTRUCTOR,
  ],
  'operativos:adicional:crear': [
    R.DMIP_OPERATIVOS,
    R.DMIP_INSPECCIONES,
    R.DMIT_INSTRUCTOR,
    R.DIRECTOR,
  ],
  'operativos:apoyo:solicitar': [
    R.DMIP_OPERATIVOS,
    R.DMIP_INSPECCIONES,
    R.DMIT_INSTRUCTOR,
  ],
  'operativos:apoyo:ver': [
    R.DMIP_OPERATIVOS,
    R.DMIP_INSPECCIONES,
    R.DMIT_INSTRUCTOR,
    R.DAF,
    R.DIRECTOR,
    R.ADMINISTRADOR_DMIP,
  ],
  'operativos:apoyo:bandeja': [
    R.DMIP_OPERATIVOS,
    R.DMIP_INSPECCIONES,
    R.DMIT_INSTRUCTOR,
    R.DIRECTOR,
    R.ADMINISTRADOR_DMIP,
  ],
  'cuadro:abrir': [R.ADMINISTRADOR_DMIP, R.ADMINISTRADOR],
  'cuadro:cerrar-reabrir': [R.DIRECTOR],
  'transporte:pendientes:ver': [R.DAF, R.DIRECTOR],
  'transporte:vehiculos:ver': [R.DAF, R.DIRECTOR, R.ADMINISTRADOR_DAF],
  'transporte:conductores:ver': [R.DAF, R.DIRECTOR],
  'transporte:destinos:ver': [R.DAF, R.DIRECTOR],
  'transporte:jornada:ver': [R.DAF],
  'transporte:asignar': [R.DAF],
  'transporte:destino:fijar': [R.DAF],
  'transporte:propios-medios': [R.DAF],
  'transporte:desasignar': [R.DAF],
  'flota:administrar': [R.ADMINISTRADOR_DAF, R.DAF, R.ADMINISTRADOR],
  'flota:mantenimiento': [R.ADMINISTRADOR_DAF, R.DAF, R.ADMINISTRADOR],
  // 2026-10-16 (migración 20261016120000): ausencias de conductores desde «Flota y garajes».
  'flota:ausencias': [R.ADMINISTRADOR_DAF, R.DAF, R.ADMINISTRADOR],
  'flota:capacidad:ver': [R.DAF, R.DIRECTOR],
  'flota:capacidad:declarar': [R.DAF, R.ADMINISTRADOR_DMIP, R.ADMINISTRADOR],
  // SOLO LA DIRECCIÓN (2026-11-13, migración 20261113120000): el Aprobador tuvo la matriz de su
  // departamento del 12 al 13-NOV; el negocio la retiró. Además del permiso, `MatrizAccesoGuard`
  // exige el rol DIRECTOR en todo el controlador.
  'matriz:ver': [R.DIRECTOR],
  'ordenes:gestionar': [R.DIRECTOR],
  // Los que llenan (editan su departamento), los Aprobadores (solo el suyo, en revisión) y, desde
  // el 2026-11-13, la Dirección (los nueve formularios, en lectura).
  'jornada:ver': [
    R.DMIP_OPERATIVOS,
    R.DMIP_INSPECCIONES,
    R.DMIT_INSTRUCTOR,
    R.DIRECTOR,
    R.APROBADOR_DMIP_OPERATIVOS,
    R.APROBADOR_DMIP_INSPECCIONES,
    R.APROBADOR_DMIT_INSTRUCCION,
  ],
  'jornada:aprobar': [
    R.APROBADOR_DMIP_OPERATIVOS,
    R.APROBADOR_DMIP_INSPECCIONES,
    R.APROBADOR_DMIT_INSTRUCCION,
  ],
  'personal:administrar': [
    R.ADMINISTRADOR_DMIP,
    R.ADMINISTRADOR_DMIT,
    R.ADMINISTRADOR,
  ],
  // La DAF y el Administrador DAF lo leen para dar de alta conductores desde Auth (2026-12-01).
  'personal:directorio:ver': [
    R.ADMINISTRADOR_DMIP,
    R.ADMINISTRADOR_DMIT,
    R.ADMINISTRADOR,
    R.DAF,
    R.ADMINISTRADOR_DAF,
  ],
  'catalogos:administrar': [R.ADMINISTRADOR_DMIP, R.ADMINISTRADOR],
  'usuarios:administrar': [R.ADMINISTRADOR_DMIP, R.ADMINISTRADOR],
  'ventanas:administrar': [R.ADMINISTRADOR_DMIP, R.ADMINISTRADOR],
  'roles-auth:administrar': [R.ADMINISTRADOR_DMIP, R.ADMINISTRADOR],
  'roles:ver': [R.ADMINISTRADOR_DMIP, R.ADMINISTRADOR],
  // + ADMINISTRADOR_DAF (2026-10-07): administra los parámetros DAF_ (los acota alcance-parametro).
  'parametros:administrar': [
    R.ADMINISTRADOR_DMIP,
    R.ADMINISTRADOR,
    R.ADMINISTRADOR_DMIT,
    R.ADMINISTRADOR_DAF,
  ],
  'permisos:administrar': [R.ADMINISTRADOR],
  // Carga inicial desde Excel (2026-10-07): opción oculta, solo del administrador general.
  'carga-inicial:administrar': [R.ADMINISTRADOR],
  // Reportes de solo lectura (2026-11-09). POR AHORA SOLO LA DIRECCIÓN (migración 20261109180000,
  // que los retira de los departamentales y de la DAF). Se conceden a otro rol desde «Permisos por
  // rol»; su ALCANCE ya lo recorta el servidor a los formularios que escribe o aporta.
  'reportes:operativos': [R.DIRECTOR],
  'reportes:personal': [R.DIRECTOR],
  'reportes:zonas': [R.DIRECTOR],
  'reportes:transporte': [R.DIRECTOR],
};
