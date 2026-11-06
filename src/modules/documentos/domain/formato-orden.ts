/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Órdenes de servicio
 * Archivo: formato-orden.ts
 * Responsabilidad: Decidir en UN solo sitio quién emite órdenes de servicio y con qué formato sale la
 *                  orden de cada persona.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-10-27
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 * QUIÉN EMITE (2026-10-27, decisión del negocio): «por el momento», solo la Dirección. Ampliarlo a
 * otro rol es agregarlo a `ROLES_QUE_EMITEN_ORDENES` y darle el permiso `ordenes:gestionar`; lo leen
 * `DirectorGuard` y `OrdenServicioService.emitir`, nadie más.
 *
 * UN FORMATO POR DEPARTAMENTO, ELEGIDO POR EL ÁREA DE LA PERSONA, no por el formulario: en la patrulla
 * del 6 el inspector sale con el de Inspecciones y la persona de Instrucción con el de Instrucción. El
 * área → departamento es el organigrama (`ROL_DEL_AREA`). Un área cuyo departamento no tiene formato
 * no recibe orden: se avisa y las demás se emiten.
 * ═══════════════════════════════════════════════════════════════════════════════
 */

import { AreaPersonal, RolDepartamental } from '@prisma/client';

import { NOMBRE_ROL } from '../../../common/roles/catalogo-roles';
import { ROL_DEL_AREA } from '../../talento-operativo/domain/areas-del-rol';

/** Los roles que generan, emiten y administran las órdenes y sus formatos. */
export const ROLES_QUE_EMITEN_ORDENES: readonly RolDepartamental[] = [
  RolDepartamental.DIRECTOR,
];

/** El 403 de toda acción de la Dirección sobre órdenes de servicio. */
export const MENSAJE_SOLO_DIRECCION =
  'Solo la Dirección emite órdenes de servicio.';

/** ¿Alguno de estos roles emite órdenes? */
export const emiteOrdenes = (roles: readonly RolDepartamental[]): boolean =>
  roles.some((rol) => ROLES_QUE_EMITEN_ORDENES.includes(rol));

/** Los tres departamentos con formato de orden propio, en el orden en que se muestran. */
export const DEPARTAMENTOS_CON_FORMATO = [
  RolDepartamental.DMIT_INSTRUCTOR,
  RolDepartamental.DMIP_OPERATIVOS,
  RolDepartamental.DMIP_INSPECCIONES,
] as const;

export type DepartamentoFormato = (typeof DEPARTAMENTOS_CON_FORMATO)[number];

export const esDepartamentoFormato = (
  valor: string,
): valor is DepartamentoFormato =>
  (DEPARTAMENTOS_CON_FORMATO as readonly string[]).includes(valor);

/** El departamento cuyo formato usa la orden de una persona de esta área. */
export const formatoDelArea = (area: AreaPersonal): RolDepartamental =>
  ROL_DEL_AREA[area];

/** El nombre del formato, como lo lee la Dirección («DMIT · Instrucción»). */
export const nombreDeFormato = (departamento: RolDepartamental): string =>
  NOMBRE_ROL[departamento];

/** El aviso de una persona cuya área no tiene formato configurado. */
export const avisoSinFormato = (area: AreaPersonal): string =>
  `No hay formato de orden para ${nombreDeFormato(formatoDelArea(area))}. Configúrelo en Editar plantilla.`;
