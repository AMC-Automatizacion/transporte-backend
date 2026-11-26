/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Aprobación por persona
 * Archivo: estado-compartido.ts
 * Responsabilidad: El estado de aprobación de una persona y de un operativo (registro): «Aprobado»,
 *   «Aprobado por todos», «Aprobación parcial · N de M», «En revisión», «Pendiente de aprobación»
 *   o «No requiere aprobación».
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-19
 *
 * Un departamento aprobó su parte de un operativo cuando TODAS sus asignaciones en él están
 * APROBADAS. La hora es la de la última aprobada.
 *
 * DEPARTAMENTO SIN APROBADOR (2026-11-19, entrega unificada): su personal «no requiere
 * aprobación» y no cuenta en el total. INECU-001 con Escobar (Instrucción) y dos de Inspecciones
 * queda «Aprobado» cuando aprueba Instrucción.
 *
 * Es el ÚNICO lugar del cálculo: lo usan la Jornada, la Matriz, sus Excel y PDF, el resumen del
 * cierre, los avisos y el modal de aprobar (estado simulado).
 */

import type {
  EstadoAprobacion,
  EstadoParte,
  RolDepartamental,
} from '@prisma/client';

import { NOMBRE_ROL } from '../../../common/roles/catalogo-roles';
import { marcaDeTiempo } from '../../../common/utilidades/marca-tiempo';

/** Pendiente = sin fila en `t_jornada_aprobacion_asignacion`. */
export type EstadoPersona = 'PENDIENTE' | EstadoParte | 'NO_REQUIERE';

export type EstadoOperativo =
  | 'PENDIENTE'
  | 'EN_REVISION'
  | 'PARCIAL'
  | 'TODOS'
  | 'APROBADO'
  | 'NO_REQUIERE';

/** Compatibilidad con el nombre del 2026-11-19. */
export type EstadoOperativoCompartido = EstadoOperativo;

export type EstadoDetalle = 'APROBO' | 'FALTA' | 'EN_REVISION' | 'NO_REQUIERE';

/** Una asignación con su departamento y su parte, si la hay. */
export interface AsignacionConParte {
  departamento: RolDepartamental;
  parte: { estado: EstadoParte; fecha: Date } | null;
}

/**
 * Lo que el cálculo sabe del cuadro: qué departamentos tienen Aprobador y en qué estado está la
 * jornada de cada uno. Sin contexto, todos requieren aprobación y ninguno está en revisión.
 */
export interface ContextoAprobacion {
  conAprobador: ReadonlySet<RolDepartamental> | null;
  estados: ReadonlyMap<RolDepartamental, EstadoAprobacion>;
}

export const SIN_CONTEXTO: ContextoAprobacion = {
  conAprobador: null,
  estados: new Map(),
};

/**
 * El contexto a partir de los estados del cuadro (`estadosDelCuadro`): trae una fila por cada
 * departamento CON Aprobador, así que su lista es también la de quienes requieren aprobación.
 */
export function contextoDe(
  estados: readonly {
    departamento: RolDepartamental;
    estado: EstadoAprobacion;
  }[],
): ContextoAprobacion {
  return {
    conAprobador: new Set(estados.map((e) => e.departamento)),
    estados: new Map(estados.map((e) => [e.departamento, e.estado])),
  };
}

/** La aprobación de una persona, como viaja a la pantalla. */
export interface AprobacionPersona {
  estado: EstadoPersona;
  /** ISO; solo con APROBADA o DEVUELTA. */
  en: string | null;
}

/** Un departamento del operativo y cómo va su parte. */
export interface DetalleDepartamento {
  departamento: RolDepartamental;
  nombre: string;
  estado: EstadoDetalle;
  /** ISO de la última aprobación de su parte, o `null` si no aprobó. */
  aprobadoEn: string | null;
}

/** El estado de un operativo (registro), compartido o no. */
export interface AprobacionOperativo {
  compartido: boolean;
  /** Departamentos CON Aprobador que ya aprobaron. */
  aprobados: number;
  /** Departamentos CON Aprobador del registro. */
  total: number;
  estado: EstadoOperativo;
  texto: string;
  /** Solo en los compartidos; vacío en los demás. */
  detalle: DetalleDepartamento[];
  /** Los que tienen Aprobador y aún no aprueban. */
  faltan: string[];
  /** Los departamentos sin Aprobador del registro. */
  noRequieren: string[];
}

/** Compatibilidad: el estado de un compartido es un `AprobacionOperativo`. */
export type AprobacionCompartida = AprobacionOperativo;

const requiere = (
  departamento: RolDepartamental,
  contexto: ContextoAprobacion,
): boolean =>
  contexto.conAprobador === null || contexto.conAprobador.has(departamento);

export function aprobacionDePersona(
  parte: AsignacionConParte['parte'],
  requiereAprobacion = true,
): AprobacionPersona {
  if (!requiereAprobacion) return { estado: 'NO_REQUIERE', en: null };
  return parte
    ? { estado: parte.estado, en: parte.fecha.toISOString() }
    : { estado: 'PENDIENTE', en: null };
}

/** La persona en el contexto del cuadro: «no requiere aprobación» si su departamento no tiene Aprobador. */
export function aprobacionDePersonaEn(
  asignacion: AsignacionConParte,
  contexto: ContextoAprobacion,
): AprobacionPersona {
  return aprobacionDePersona(
    asignacion.parte,
    requiere(asignacion.departamento, contexto),
  );
}

/**
 * El estado del registro si tiene personal de más de un departamento; `null` si es de uno solo
 * (ahí manda el estado de la jornada del departamento: `aprobacionDeOperativo`).
 */
export function aprobacionCompartida(
  asignaciones: readonly AsignacionConParte[],
  contexto: ContextoAprobacion = SIN_CONTEXTO,
): AprobacionCompartida | null {
  const departamentos = [...new Set(asignaciones.map((a) => a.departamento))];
  if (departamentos.length < 2) return null;

  const detalle = departamentos.map((departamento): DetalleDepartamento => {
    const nombre = NOMBRE_ROL[departamento];
    if (!requiere(departamento, contexto)) {
      return { departamento, nombre, estado: 'NO_REQUIERE', aprobadoEn: null };
    }
    const suyas = asignaciones.filter((a) => a.departamento === departamento);
    const aprobadas = suyas.every((a) => a.parte?.estado === 'APROBADA');
    if (aprobadas) {
      const ultima = Math.max(
        ...suyas.map((a) => (a.parte as { fecha: Date }).fecha.getTime()),
      );
      return {
        departamento,
        nombre,
        estado: 'APROBO',
        aprobadoEn: new Date(ultima).toISOString(),
      };
    }
    return {
      departamento,
      nombre,
      estado:
        contexto.estados.get(departamento) === 'EN_REVISION'
          ? 'EN_REVISION'
          : 'FALTA',
      aprobadoEn: null,
    };
  });

  const requeridos = detalle.filter((d) => d.estado !== 'NO_REQUIERE');
  const aprobados = requeridos.filter((d) => d.estado === 'APROBO').length;
  const total = requeridos.length;
  const enRevision = requeridos.filter(
    (d) => d.estado === 'EN_REVISION',
  ).length;
  const estado = estadoDe(aprobados, total, enRevision);
  return {
    compartido: true,
    aprobados,
    total,
    estado,
    texto: textoCompartido(estado, aprobados, total),
    detalle,
    faltan: requeridos
      .filter((d) => d.estado !== 'APROBO')
      .map((d) => d.nombre),
    noRequieren: detalle
      .filter((d) => d.estado === 'NO_REQUIERE')
      .map((d) => d.nombre),
  };
}

/**
 * El estado de CUALQUIER registro: el compartido si tiene personal de varios departamentos; si
 * no, el de la jornada de su único departamento (el de su personal o, sin personal, `propio`).
 */
export function aprobacionDeOperativo(
  asignaciones: readonly AsignacionConParte[],
  propio: RolDepartamental | null,
  contexto: ContextoAprobacion = SIN_CONTEXTO,
): AprobacionOperativo {
  const compartida = aprobacionCompartida(asignaciones, contexto);
  if (compartida) return compartida;

  const departamento = asignaciones[0]?.departamento ?? propio;
  if (!departamento || !requiere(departamento, contexto)) {
    return {
      compartido: false,
      aprobados: 0,
      total: 0,
      estado: 'NO_REQUIERE',
      texto: textoCompartido('NO_REQUIERE', 0, 0),
      detalle: [],
      faltan: [],
      noRequieren: departamento ? [NOMBRE_ROL[departamento]] : [],
    };
  }
  const jornada = contexto.estados.get(departamento);
  // Con personal, manda su parte (una edición posterior la vuelve pendiente aunque la jornada
  // siga APROBADA hasta la reconciliación); sin personal, el estado de la jornada.
  const aprobado =
    asignaciones.length > 0
      ? asignaciones.every((a) => a.parte?.estado === 'APROBADA')
      : jornada === 'APROBADO';
  const estado = estadoDe(
    aprobado ? 1 : 0,
    1,
    jornada === 'EN_REVISION' ? 1 : 0,
  );
  return {
    compartido: false,
    aprobados: aprobado ? 1 : 0,
    total: 1,
    estado,
    texto: textoCompartido(estado, aprobado ? 1 : 0, 1),
    detalle: [],
    faltan: aprobado ? [] : [NOMBRE_ROL[departamento]],
    noRequieren: [],
  };
}

function estadoDe(
  aprobados: number,
  total: number,
  enRevision: number,
): EstadoOperativo {
  if (total === 0) return 'NO_REQUIERE';
  if (aprobados === total) return total === 1 ? 'APROBADO' : 'TODOS';
  if (aprobados > 0) return 'PARCIAL';
  return enRevision === total ? 'EN_REVISION' : 'PENDIENTE';
}

/** ¿El registro ya no espera a nadie? (aprobado por todos, o por el único que lo requiere). */
export function estaCompleto(aprobacion: AprobacionOperativo | null): boolean {
  return aprobacion?.estado === 'TODOS' || aprobacion?.estado === 'APROBADO';
}

export function textoCompartido(
  estado: EstadoOperativo,
  aprobados: number,
  total: number,
): string {
  switch (estado) {
    case 'TODOS':
      return 'Aprobado por todos';
    case 'APROBADO':
      return 'Aprobado';
    case 'PARCIAL':
      return `Aprobación parcial · ${aprobados} de ${total}`;
    case 'EN_REVISION':
      return 'En revisión';
    case 'NO_REQUIERE':
      return 'No requiere aprobación';
    default:
      return 'Pendiente de aprobación';
  }
}

const TEXTO_DETALLE: Record<Exclude<EstadoDetalle, 'APROBO'>, string> = {
  FALTA: 'falta',
  EN_REVISION: 'en revisión',
  NO_REQUIERE: 'no requiere aprobación',
};

/** «DMIP · Unidad de Operativos: aprobó 09:21 · DMIT · Instrucción: falta», para Excel y PDF. */
export function detalleEnLinea(compartida: AprobacionOperativo): string {
  return compartida.detalle
    .map(
      (d) =>
        `${d.nombre}: ${
          d.estado === 'APROBO' && d.aprobadoEn
            ? `aprobó ${marcaDeTiempo(new Date(d.aprobadoEn)).slice(11, 16)}`
            : TEXTO_DETALLE[d.estado as Exclude<EstadoDetalle, 'APROBO'>]
        }`,
    )
    .join(' · ');
}
