/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Reportes
 * Archivo: alcance-reporte.ts
 * Responsabilidad: Decidir qué formularios entran en un reporte según los roles y los filtros.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-09
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 * EL PERMISO ABRE EL REPORTE; EL ALCANCE LO DECIDE ESTA REGLA, SIEMPRE EN EL SERVIDOR (RN-48).
 *
 *   · DIRECTOR: toda la AMC, con filtro opcional por departamento.
 *   · DAF: toda la AMC, pero solo en el reporte de transporte (el permiso ya lo acota).
 *   · Departamentales: solo los formularios que su rol ESCRIBE o APORTA (`obtenerPermitidos`, acceso
 *     ESCRITURA o COMPARTIDO). Pedir un formulario ajeno es 403, no una lista vacía: un 200 vacío
 *     diría «no hubo operativos» cuando la verdad es «no puede verlos».
 *
 * Es el mismo principio que originó el encargo: el cuadro completo circulaba por WhatsApp. Un
 * reporte agregado también revela volumen, horario y zonas de otro departamento.
 * ═══════════════════════════════════════════════════════════════════════════════
 *
 * ES UNA FUNCIÓN PURA: recibe los formularios ya resueltos por `FormulariosService`.
 */

import { RolDepartamental } from '@prisma/client';

import { CODIGOS_ERROR } from '../../../../common/errors/codigos-error';
import { AutorizacionError } from '../../../../common/errors/errores-dominio';

/** Los cuatro reportes. */
export type TipoReporte = 'operativos' | 'personal' | 'transporte' | 'zonas';

export const TIPOS_REPORTE: readonly TipoReporte[] = [
  'operativos',
  'personal',
  'transporte',
  'zonas',
];

/** Los tres departamentos que registran operativos. */
export const DEPARTAMENTOS = [
  RolDepartamental.DMIP_OPERATIVOS,
  RolDepartamental.DMIP_INSPECCIONES,
  RolDepartamental.DMIT_INSTRUCTOR,
] as const;

export type Departamento = (typeof DEPARTAMENTOS)[number];

export const esDepartamento = (rol: string): rol is Departamento =>
  (DEPARTAMENTOS as readonly string[]).includes(rol);

/** Un formulario tal como entra en el alcance. */
export interface FormularioDelAlcance {
  id: number;
  numero: number;
  codigo: string;
  nombre: string;
  /** El departamento dueño (`rolDueno`); con otro dueño, `null`. */
  departamento: Departamento | null;
}

export interface Alcance {
  /** Toda la AMC (Dirección, o la DAF en transporte). */
  todaLaAmc: boolean;
  /** Lo que dice el chip: «toda la AMC» o «formularios 5, 6 y 8». */
  texto: string;
  /** Los formularios del alcance, por número. */
  formularios: FormularioDelAlcance[];
}

/** ¿Ve toda la AMC en este reporte? */
export function veTodaLaAmc(
  tipo: TipoReporte,
  roles: readonly RolDepartamental[],
): boolean {
  if (roles.includes(RolDepartamental.DIRECTOR)) return true;
  return tipo === 'transporte' && roles.includes(RolDepartamental.DAF);
}

/** «formulario 5», «formularios 5 y 6», «formularios 5, 6 y 8». */
export function textoDeFormularios(numeros: readonly number[]): string {
  const orden = [...numeros].sort((a, b) => a - b).map(String);
  if (orden.length === 1) return `formulario ${orden[0]}`;
  return `formularios ${orden.slice(0, -1).join(', ')} y ${orden[orden.length - 1]}`;
}

/** El alcance armado a partir de los formularios que le corresponden. */
export function armarAlcance(
  todaLaAmc: boolean,
  formularios: FormularioDelAlcance[],
): Alcance {
  if (formularios.length === 0) {
    throw new AutorizacionError(
      CODIGOS_ERROR.FORMULARIO_NO_AUTORIZADO,
      'Su rol no participa en ningún formulario del cuadro, así que no tiene datos que consultar en este reporte.',
    );
  }
  const ordenados = [...formularios].sort((a, b) => a.numero - b.numero);
  return {
    todaLaAmc,
    texto: todaLaAmc
      ? 'toda la AMC'
      : textoDeFormularios(ordenados.map((f) => f.numero)),
    formularios: ordenados,
  };
}

/** Los filtros que acota el alcance. */
export interface FiltrosDeAlcance {
  departamento?: Departamento;
  formularioId?: number;
}

/**
 * Los formularios que la consulta recorre, tras aplicar los filtros sobre el alcance. Un
 * departamento pedido por quien no ve toda la AMC, o un formulario fuera de su alcance → 403.
 */
export function formulariosDeLaConsulta(
  alcance: Alcance,
  filtros: FiltrosDeAlcance,
): number[] {
  if (filtros.departamento && !alcance.todaLaAmc) {
    throw new AutorizacionError(
      CODIGOS_ERROR.ROL_NO_AUTORIZADO,
      'Filtrar por departamento es de la Dirección. Su consulta ya está acotada a sus formularios.',
      { departamento: filtros.departamento },
    );
  }
  if (filtros.formularioId !== undefined) {
    const formulario = alcance.formularios.find(
      (f) => f.id === filtros.formularioId,
    );
    if (!formulario) {
      throw new AutorizacionError(
        CODIGOS_ERROR.FORMULARIO_NO_AUTORIZADO,
        `Ese formulario no está en su alcance (${alcance.texto}).`,
        { formularioId: filtros.formularioId },
      );
    }
    return [formulario.id];
  }
  return alcance.formularios.map((f) => f.id);
}
