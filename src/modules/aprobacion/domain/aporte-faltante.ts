/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Aprobación de la Jornada del Día
 * Archivo: aporte-faltante.ts
 * Responsabilidad: Decir a cada Aprobador qué aportes de formulario compartido faltan en SU
 *   jornada, con el texto de la observación con que la devuelve.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-16
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 * EL APROBADOR NO APRUEBA LO QUE LA DIRECCIÓN NO PODRÁ FIRMAR (decisión del 2026-11-16).
 *
 * El cierre del cuadro exige el aporte del otro departamento en los formularios compartidos
 * (`faltantesDeAporte`, `cuadro-diario/domain/aporte-compartido.ts`). Ahora lo ve antes el
 * Aprobador de cada departamento: con aportes pendientes no se aprueba (409) y la jornada se
 * DEVUELVE con esta observación.
 *
 * A QUIÉN Y CON QUÉ DETALLE (RN-48):
 *   · Al departamento DUEÑO del operativo (el que registró sus códigos): con los códigos, que
 *     son suyos.
 *   · Al departamento que APORTA: solo el formulario y cuántos operativos esperan su aporte. Su
 *     Aprobador no ve los operativos que registró otro departamento (`operativos-del-departamento.ts`)
 *     y no se los nombramos aquí.
 *
 * Cuenta REGISTROS, no códigos: la patrulla IGNECU + ITNECU es un operativo. Pura.
 * ═══════════════════════════════════════════════════════════════════════════════
 */

import type { RolDepartamental } from '@prisma/client';

import { NOMBRE_ROL } from '../../../common/roles/catalogo-roles';
import type { FaltaDeAporte } from '../../cuadro-diario/domain/aporte-compartido';

/** Lo que pinta la barra de aprobación y lo que propone el modal de «Devolver». */
export interface AporteFaltanteVista {
  /** La observación, lista para devolver la jornada con ella. */
  texto: string;
  /** Cuántos operativos (registros) esperan el aporte. */
  operativos: number;
  /**
   * Lo mismo por departamento y formulario (2026-12-09), para el subtítulo corto del modal de
   * «Devolver»: «<departamento> · <formulario> (<ids>)». Al que aporta no se le nombran los
   * códigos ajenos (RN-48): `identificadores` llega vacío y `operativos` dice cuántos.
   */
  detalle: AporteFaltanteDetalle[];
}

/** Un departamento que debe aportar en un formulario compartido. */
export interface AporteFaltanteDetalle {
  /** El nombre del departamento que debe aportar. */
  departamento: string;
  formulario: string;
  /** Los códigos del registro, solo para el dueño. */
  identificadores: string[];
  operativos: number;
}

/** «1 operativo» / «2 operativos». */
const operativos = (cantidad: number): string =>
  cantidad === 1 ? '1 operativo' : `${cantidad} operativos`;

/** Agrupa por una clave conservando el orden de llegada. */
function agrupar<T>(filas: readonly T[], clave: (fila: T) => string) {
  const grupos = new Map<string, T[]>();
  for (const fila of filas) {
    grupos.set(clave(fila), [...(grupos.get(clave(fila)) ?? []), fila]);
  }
  return grupos;
}

/**
 * La observación para el Aprobador de `departamento`, o `null` si en su jornada no falta ningún
 * aporte.
 */
export function aporteFaltanteDe(
  faltantes: readonly FaltaDeAporte<RolDepartamental>[],
  departamento: RolDepartamental,
): AporteFaltanteVista | null {
  const partes: string[] = [];
  const detalleTotal: AporteFaltanteDetalle[] = [];
  let total = 0;

  // Como DUEÑO: sus códigos, por el departamento que debe aportar.
  const propios = faltantes.filter(
    (falta) =>
      falta.creadoPorRol === departamento &&
      falta.rolCompartido !== departamento,
  );
  for (const [rol, delRol] of agrupar(propios, (f) => f.rolCompartido)) {
    const registros = [...agrupar(delRol, (f) => f.registro).values()];
    total += registros.length;
    const detalle = registros
      .map(
        (codigos) =>
          `${codigos.map((c) => c.identificador).join(', ')} (${codigos[0].formularioNombre})`,
      )
      .join('; ');
    for (const [formulario, filas] of agrupar(
      delRol,
      (f) => f.formularioNombre,
    )) {
      detalleTotal.push({
        departamento: NOMBRE_ROL[rol as RolDepartamental],
        formulario,
        identificadores: filas.map((f) => f.identificador),
        operativos: new Set(filas.map((f) => f.registro)).size,
      });
    }
    partes.push(
      `Falta el personal que aporta ${NOMBRE_ROL[rol as RolDepartamental]} en ${operativos(registros.length)} de formulario compartido: ${detalle}.`,
    );
  }

  // Como quien APORTA: solo los formularios y cuántos operativos esperan.
  const debe = faltantes.filter(
    (falta) =>
      falta.rolCompartido === departamento &&
      falta.creadoPorRol !== departamento,
  );
  if (debe.length > 0) {
    const porFormulario = [
      ...agrupar(debe, (f) => f.formularioNombre).entries(),
    ].map(
      ([formulario, filas]) =>
        [formulario, new Set(filas.map((f) => f.registro)).size] as const,
    );
    const cantidad = porFormulario.reduce((suma, [, n]) => suma + n, 0);
    for (const [formulario, n] of porFormulario) {
      detalleTotal.push({
        departamento: NOMBRE_ROL[departamento],
        formulario,
        identificadores: [],
        operativos: n,
      });
    }
    total += cantidad;
    partes.push(
      `${operativos(cantidad)} de formulario compartido ${cantidad === 1 ? 'espera' : 'esperan'} el personal que aporta ${NOMBRE_ROL[departamento]}: ${porFormulario
        .map(([formulario, n]) => `${formulario} (${n})`)
        .join(', ')}.`,
    );
  }

  return partes.length > 0
    ? { texto: partes.join(' '), operativos: total, detalle: detalleTotal }
    : null;
}

/** El 409 de «Aprobar» con aportes pendientes: la observación y qué hacer. */
export function motivoNoAprobarPorAporte(aviso: AporteFaltanteVista): string {
  return `${aviso.texto} No se puede aprobar: devuelva la jornada con esta observación para que se complete.`;
}
