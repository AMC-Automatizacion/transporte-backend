/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Aprobación por persona
 * Archivo: atribucion.ts
 * Responsabilidad: Decir de qué departamento es cada asignación (operativo + persona) y, con eso,
 *   qué operativos entran en la jornada de un departamento.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-19
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 * EN UN FORMULARIO COMPARTIDO SE APRUEBA POR PERSONA (decisión del 2026-11-19).
 *
 * El 4 (Patrulla ECU diurna: DMIP Operativos + DMIT Instrucción) y el 6 (Patrulla ECU nocturna:
 * DMIP Inspecciones + DMIT Instrucción) los llenan dos departamentos. Hasta esta fecha el operativo
 * era de quien lo registró (`oper_creado_por_rol`), y Navarrete aprobó a Camila Ayala, de
 * Instrucción, en OCECU-001-20-NOV-2026.
 *
 * Ahora cada asignación es del departamento del ÁREA de la persona (`aper_departamento`, fijado al
 * asignarla). Si ese departamento no llena el formulario, de quien registró el operativo. En un
 * formulario de un solo departamento, de ese departamento, como siempre.
 *
 * La jornada de un departamento son sus formularios propios y las asignaciones de su personal en
 * los compartidos (aportes). Pura: la usan la Jornada, la Matriz, sus Excel y PDF, el cierre y
 * las acciones del Aprobador.
 * ═══════════════════════════════════════════════════════════════════════════════
 */

import type { RolDepartamental } from '@prisma/client';

type RolesDelFormulario = readonly { rol: RolDepartamental }[];

/** ¿El formulario lo llenan varios departamentos? */
export function esFormularioCompartido(roles: RolesDelFormulario): boolean {
  return new Set(roles.map((fila) => fila.rol)).size > 1;
}

/** El departamento de una asignación dentro de su operativo. */
export function departamentoDeLaAsignacion(
  asignacion: { departamento: RolDepartamental },
  operativo: { creadoPorRol: RolDepartamental },
  roles: RolesDelFormulario,
): RolDepartamental {
  const distintos = [...new Set(roles.map((fila) => fila.rol))];
  if (distintos.length > 1) {
    return distintos.includes(asignacion.departamento)
      ? asignacion.departamento
      : operativo.creadoPorRol;
  }
  return distintos[0] ?? operativo.creadoPorRol;
}

/**
 * Los departamentos con personal en el operativo, sin repetir y en orden de aparición. Sin
 * personal, el del que lo registró (o el único del formulario).
 */
export function departamentosDelOperativo(
  operativo: {
    creadoPorRol: RolDepartamental;
    personal: readonly { departamento: RolDepartamental }[];
  },
  roles: RolesDelFormulario,
): RolDepartamental[] {
  if (operativo.personal.length === 0) {
    return [
      departamentoDeLaAsignacion(
        { departamento: operativo.creadoPorRol },
        operativo,
        roles,
      ),
    ];
  }
  return [
    ...new Set(
      operativo.personal.map((asignacion) =>
        departamentoDeLaAsignacion(asignacion, operativo, roles),
      ),
    ),
  ];
}

/** ¿El operativo entra en la jornada del departamento (propio o con aporte de su personal)? */
export function esDelDepartamento(
  operativo: {
    creadoPorRol: RolDepartamental;
    personal: readonly { departamento: RolDepartamental }[];
  },
  departamento: RolDepartamental,
  roles: RolesDelFormulario,
): boolean {
  if (!roles.some((fila) => fila.rol === departamento)) return false;
  return departamentosDelOperativo(operativo, roles).includes(departamento);
}
