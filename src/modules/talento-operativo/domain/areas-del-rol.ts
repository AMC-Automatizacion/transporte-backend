/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Personal y disponibilidad
 * Archivo: areas-del-rol.ts
 * Responsabilidad: Decir de qué áreas de personal dispone cada departamento.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-08-27
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 * ES EL ORGANIGRAMA, Y POR ESO ES CÓDIGO Y NO UNA TABLA.
 *
 * Un área pertenece a un departamento y esa pertenencia no es configuración: es cómo
 * está organizada la institución. `TECNICO` y `GENERAL` son los dos cuerpos de
 * inspectores de la DMIP, `INSTRUCCION` es del DMIT y `OPERATIVOS` de la Unidad de
 * Operativos. Cambiar eso no es marcar una casilla, es una reorganización.
 *
 * Lo que **sí** es configuración —qué áreas admite cada formulario— vive en
 * `t_formulario_area` y se administra desde P-08. Son dos ejes distintos y conviene no
 * confundirlos: uno dice de quién es cada persona, el otro qué personas caben en cada
 * formulario.
 * ═══════════════════════════════════════════════════════════════════════════════
 *
 * `Record` COMPLETO Y NO UN MAPA PARCIAL: si mañana entra un área nueva en el enumerado,
 * el compilador exige decir de quién es. Con un `Partial` se quedaría sin dueño y el
 * filtro la descartaría en silencio para todo el mundo.
 */

import { AreaPersonal, RolDepartamental } from '@prisma/client';

/** El departamento al que pertenece cada área de personal. */
export const ROL_DEL_AREA: Record<AreaPersonal, RolDepartamental> = {
  [AreaPersonal.OPERATIVOS]: RolDepartamental.DMIP_OPERATIVOS,
  [AreaPersonal.INSTRUCCION]: RolDepartamental.DMIT_INSTRUCTOR,
  [AreaPersonal.TECNICO]: RolDepartamental.DMIP_INSPECCIONES,
  [AreaPersonal.GENERAL]: RolDepartamental.DMIP_INSPECCIONES,
};

/**
 * ═══════════════════════════════════════════════════════════════════════════════
 * RECIBE **TODOS** LOS ROLES DE LA PERSONA, NO UNO. Corregido el 2026-08-27.
 *
 * Nació tomando un solo rol —`usuario.rol`, el que la cadena de guardas estrecha— y eso
 * fue un defecto en producción: **`/personal/elegible` no declara `@Roles`**, así que
 * `RolesGuard` sale por su `return true` sin estrechar nada y `usuario.rol` se queda en
 * `sesion.roles[0]`, el primero que devolvió Auth y sin ningún criterio.
 *
 * A quien tiene DMIT Instrucción **y** Administrador le llegaba a veces el segundo, que no
 * tiene área propia: la intersección salía vacía y **el selector de personal aparecía sin
 * nadie**, sin decir por qué.
 *
 * La unión es además lo que este sistema hace con las personas de varios roles en todas
 * partes: «ve la unión de lo que cada uno abre».
 * ═══════════════════════════════════════════════════════════════════════════════
 *
 * DEVUELVE VACÍO Y NO «TODAS» cuando ninguno de sus roles tiene área —DAF, Dirección,
 * Administrador a secas—. Una lista vacía se ve y se pregunta; una lista completa pasaría
 * por buena.
 */
export function areasDeLosRoles(
  roles: readonly RolDepartamental[],
): AreaPersonal[] {
  return (Object.keys(ROL_DEL_AREA) as AreaPersonal[]).filter((area) =>
    roles.includes(ROL_DEL_AREA[area]),
  );
}

/**
 * Los tres departamentos que tienen personal propio.
 *
 * Se derivan de `ROL_DEL_AREA` y no se escriben a mano: es la misma pregunta —«quién
 * tiene gente»— y dos listas separadas se desincronizarían el día que entre un área
 * nueva. DAF, Dirección y Administrador no aparecen porque no tienen área propia.
 */
export const DIRECCIONES_CON_PERSONAL: readonly RolDepartamental[] = [
  ...new Set(Object.values(ROL_DEL_AREA)),
];

/**
 * ═══════════════════════════════════════════════════════════════════════════════
 * DE QUÉ DEPARTAMENTOS PUEDE VER EL MAESTRO QUIEN CONSULTA. PER-09, 2026-08-27.
 *
 * VA POR `func_direccion` Y NO POR `func_area`, y la diferencia importa aunque hoy los dos
 * ejes coincidan en todas las fichas. `exigirSuDepartamento` ya decide **por dirección**
 * quién puede anotarle una ausencia a quién. Si la lectura se acotara por área, una
 * persona con `area = OPERATIVOS` y `direccion = DMIT_INSTRUCTOR` le aparecería a DMIP
 * Operativos en la tabla y el servidor le rechazaría la ausencia al intentarlo. **Leer y
 * escribir se acotan con la misma vara.**
 *
 * DEVUELVE VACÍO PARA QUIEN NO ES DEPARTAMENTAL, y quien llama debe tratarlo como «no ve
 * a nadie», nunca como «no filtrar». El único perfil que ve el maestro entero es el
 * Administrador, y eso se decide antes de llamar aquí: convertir «vacío» en «todos»
 * dentro de esta función haría que un rol nuevo sin área abriera el maestro por omisión,
 * que es exactamente la forma en que estas cosas se escapan.
 * ═══════════════════════════════════════════════════════════════════════════════
 */
export function direccionesDeLosRoles(
  roles: readonly RolDepartamental[],
): RolDepartamental[] {
  return DIRECCIONES_CON_PERSONAL.filter((direccion) =>
    roles.includes(direccion),
  );
}
