/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Catálogo de roles
 * Archivo: catalogo-roles.ts
 * Responsabilidad: Nombrar los roles del módulo y decir cuáles se pueden asignar.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-09-01
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 * HABÍA TRES COPIAS DEL MISMO MAPA, Y NINGUNA ERA LA FUENTE.
 *
 * `documentos/application/reglas-matriz.ts` nombraba los roles para la fila de evidencia
 * del PDF; `operativos/application/solicitud-apoyo.service.ts` los nombraba para sus
 * mensajes de rechazo; y el frontend tenía la suya en `utils/parametro.util.ts`, de la que
 * salía además la lista del desplegable de P-11.
 *
 * Tres listas del mismo hecho **se separan**, y ya se separaron una vez: al ampliar el
 * enumerado el 2026-09-01 el compilador obligó a completar la de `solicitud-apoyo`
 * —está tipada `Record<RolDepartamental, string>`— pero **no** la de `reglas-matriz`, que
 * es `Record<string, string>` con `?? rol` de respaldo. Sin completarla a mano, la matriz
 * habría impreso `ADMINISTRADOR_DMIP` en crudo dentro de un documento oficial y nada
 * habría fallado.
 *
 * ESTA ES LA FUENTE. Está tipada `Record<RolDepartamental, string>` **a propósito**: el
 * día que el enumerado crezca, el compilador señala este archivo y solo este.
 * ═══════════════════════════════════════════════════════════════════════════════
 */

import { RolDepartamental } from '@prisma/client';

/** Nombre del rol en las palabras del organigrama. */
export const NOMBRE_ROL: Record<RolDepartamental, string> = {
  DMIP_OPERATIVOS: 'DMIP · Unidad de Operativos',
  DMIP_INSPECCIONES: 'DMIP · Inspecciones Técnicas y Generales',
  DMIT_INSTRUCTOR: 'DMIT · Instrucción',
  DAF: 'DAF · Transportes',
  DIRECTOR: 'Dirección',
  FUNCIONARIO: 'Funcionario (rol retirado)',
  ADMINISTRADOR_DMIP: 'Administración · DMIP',
  ADMINISTRADOR_DMIT: 'Administración · DMIT',
  ADMINISTRADOR_DAF: 'Administración · DAF',
  ADMINISTRADOR: 'Administración del sistema',
  // Retirado el 2026-11-13: lo reemplazan los tres de abajo. Se nombra por el historial.
  APROBADOR: 'Aprobador (rol retirado)',
  // Un Aprobador por departamento, con el departamento en el nombre (2026-11-13).
  APROBADOR_DMIP_OPERATIVOS: 'Aprobador · DMIP · Unidad de Operativos',
  APROBADOR_DMIP_INSPECCIONES:
    'Aprobador · DMIP · Inspecciones Técnicas y Generales',
  APROBADOR_DMIT_INSTRUCCION: 'Aprobador · DMIT · Instrucción',
};

/**
 * El nombre corto de los departamentos que llenan la Jornada: el sujeto de los avisos de la campana
 * («Operativos envió la jornada», 2026-11-19) y su fila compacta («20/11 · Operativos», 2026-11-23).
 */
export const SUJETO_DEPARTAMENTO: Partial<Record<RolDepartamental, string>> = {
  DMIP_OPERATIVOS: 'Operativos',
  DMIP_INSPECCIONES: 'Inspecciones',
  DMIT_INSTRUCTOR: 'Instrucción',
};

/**
 * ═══════════════════════════════════════════════════════════════════════════════
 * CADA APROBADOR TRAE SU DEPARTAMENTO FIJO (2026-11-13).
 *
 * Hasta ese día había un solo rol `APROBADOR` y el departamento iba en una columna aparte de la
 * cuenta; como la clave de `t_usuario_rol` es (usuario, rol), nadie podía aprobar dos
 * departamentos. Ahora el departamento ES el rol: este mapa lo dice para las guardas, sin leer la
 * base en cada petición, y `t_rol.rol_departamento` lo repite para el catálogo (migración
 * `20261113111000`; la prueba `catalogo-roles.spec.ts` vigila que digan lo mismo).
 * ═══════════════════════════════════════════════════════════════════════════════
 */
export const DEPARTAMENTO_QUE_APRUEBA: Partial<
  Record<RolDepartamental, RolDepartamental>
> = {
  APROBADOR_DMIP_OPERATIVOS: RolDepartamental.DMIP_OPERATIVOS,
  APROBADOR_DMIP_INSPECCIONES: RolDepartamental.DMIP_INSPECCIONES,
  APROBADOR_DMIT_INSTRUCCION: RolDepartamental.DMIT_INSTRUCTOR,
};

/** Los tres roles de Aprobador. */
export const ROLES_APROBADOR = Object.keys(
  DEPARTAMENTO_QUE_APRUEBA,
) as RolDepartamental[];

/** ¿Es uno de los tres Aprobadores? */
export function esRolAprobador(rol: RolDepartamental): boolean {
  return DEPARTAMENTO_QUE_APRUEBA[rol] !== undefined;
}

/** El rol de Aprobador de un departamento, o `null` si ese departamento no tiene. */
export function rolAprobadorDe(
  departamento: RolDepartamental,
): RolDepartamental | null {
  return (
    ROLES_APROBADOR.find(
      (rol) => DEPARTAMENTO_QUE_APRUEBA[rol] === departamento,
    ) ?? null
  );
}

/**
 * Los departamentos que llenan la jornada (2026-11-18): los que pueden tener un Aprobador, en el
 * orden del catálogo (Operativos, Inspecciones, Instrucción).
 */
export const DEPARTAMENTOS_QUE_LLENAN: readonly RolDepartamental[] = [
  ...new Set(Object.values(DEPARTAMENTO_QUE_APRUEBA)),
] as RolDepartamental[];

/** Los departamentos cuya jornada llena quien tiene estos roles, en el orden del catálogo. */
export function departamentosQueLlena(
  roles: readonly RolDepartamental[],
): RolDepartamental[] {
  return DEPARTAMENTOS_QUE_LLENAN.filter((departamento) =>
    roles.includes(departamento),
  );
}

/** Los departamentos cuya jornada aprueba quien tiene estos roles, en el orden del catálogo. */
export function departamentosQueAprueba(
  roles: readonly RolDepartamental[],
): RolDepartamental[] {
  return ROLES_APROBADOR.filter((rol) => roles.includes(rol)).map(
    (rol) => DEPARTAMENTO_QUE_APRUEBA[rol] as RolDepartamental,
  );
}

/**
 * ═══════════════════════════════════════════════════════════════════════════════
 * SE PUEDE NOMBRAR TODO; NO SE PUEDE ASIGNAR TODO.
 *
 * `FUNCIONARIO` se retiró el 2026-09-10: el personal de campo ya no inicia sesión —sus
 * órdenes se generan para él desde la Dirección (P-05) y se entregan por otro canal—, así
 * que ofrecerlo en «Cuentas del cuadro» dejaría crear cuentas que entran y **no pueden
 * hacer nada** (además nunca tuvo rol en Auth: la incidencia F-01). El valor sobrevive en
 * el enumerado solo porque PostgreSQL no admite retirar un valor sin recrear el tipo.
 *
 * Se sigue **nombrando** porque hay filas de auditoría e histórico que lo llevan, y un rol
 * que no se sepa nombrar sale en crudo en pantalla. Es el mismo trato que ya recibía el
 * retirado `ADMINISTRADOR`, que desde el 2026-09-10 **vuelve a estar activo** como
 * administrador general del sistema y por eso ya no está aquí.
 * ═══════════════════════════════════════════════════════════════════════════════
 */
const NO_ASIGNABLES: RolDepartamental[] = [
  RolDepartamental.FUNCIONARIO,
  // El Aprobador genérico, retirado el 2026-11-13.
  RolDepartamental.APROBADOR,
];

/** Un rol del módulo, tal como lo consume una pantalla. */
export interface RolDelCatalogo {
  codigo: RolDepartamental;
  nombre: string;
  /** Si se puede otorgar a una cuenta nueva. Todos se pueden **nombrar**. */
  asignable: boolean;
  /** `APROBADOR` para los tres Aprobadores (y el genérico retirado); `OPERACION` los demás. */
  tipo: 'OPERACION' | 'APROBADOR';
  /** Solo un Aprobador: el departamento cuya jornada aprueba. */
  departamento: RolDepartamental | null;
}

/**
 * El catálogo entero, en el orden del organigrama.
 *
 * SE DERIVA DE `NOMBRE_ROL` Y NO SE ESCRIBE APARTE: es la misma pregunta —«qué roles
 * hay»— y dos listas separadas volverían al problema que este archivo viene a cerrar.
 * El orden de las claves del mapa es el orden en que se ofrecen.
 */
export function catalogoDeRoles(): RolDelCatalogo[] {
  return (Object.keys(NOMBRE_ROL) as RolDepartamental[]).map((codigo) => ({
    codigo,
    nombre: NOMBRE_ROL[codigo],
    asignable: !NO_ASIGNABLES.includes(codigo),
    tipo:
      esRolAprobador(codigo) || codigo === RolDepartamental.APROBADOR
        ? 'APROBADOR'
        : 'OPERACION',
    departamento: DEPARTAMENTO_QUE_APRUEBA[codigo] ?? null,
  }));
}
