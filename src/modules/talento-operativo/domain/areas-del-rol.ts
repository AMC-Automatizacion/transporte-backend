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
 * Las áreas de las que dispone ese rol. Vacío si no le corresponde ninguna.
 *
 * DEVUELVE VACÍO Y NO «TODAS» para los roles que no registran —DAF, Dirección,
 * Administrador—. Ninguno llama a esta consulta hoy, y si alguno llegara a hacerlo, una
 * lista vacía se ve y se pregunta; una lista completa pasaría por buena.
 */
export function areasDelRol(rol: RolDepartamental): AreaPersonal[] {
  return (Object.keys(ROL_DEL_AREA) as AreaPersonal[]).filter(
    (area) => ROL_DEL_AREA[area] === rol,
  );
}
