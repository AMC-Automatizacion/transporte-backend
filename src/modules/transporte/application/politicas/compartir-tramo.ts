/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Transporte DAF · compartir unidad
 * Archivo: compartir-tramo.ts
 * Responsabilidad: Decidir si un traslado puede viajar en la MISMA unidad que otro (compartir carro).
 * Desarrollador: Jose Sosa
 * Fecha: 2026-10-19
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 * UNA SOLA REGLA PARA TRES SITIOS (plan «compartir unidad», 2026-10-19). Hasta hoy la compatibilidad
 * vivía DENTRO del optimizador (`compartir`), y nadie más podía preguntarla. Ahora la usan:
 *
 *   · el optimizador, que comparte como último recurso (mismo resultado que antes);
 *   · el registro del operativo, que sugiere a quien registra viajar con otro de su ámbito
 *     (sobre los tramos PLANIFICADOS, sin asientos: todavía no hay vehículo);
 *   · la DAF, al compartir a mano (con asientos).
 *
 * Las condiciones son las de siempre: ninguno es macrooperativo ni tarea de taller, el MISMO tipo de
 * tramo (dejar con dejar), inicio a ±COMPARTIR_VENTANA_MIN, misma zonal o mismo sector, y —si se
 * evalúa con vehículo— que la placa tenga asientos registrados y quepan todos. El punto de encuentro
 * no entra aquí: lo compara quien busca la coincidencia (el registro).
 *
 * ES PURA. Los mensajes van en palabras del funcionario (regla 8).
 * ═══════════════════════════════════════════════════════════════════════════════
 */

import type { Lugar } from './traslados';

/** Un traslado visto para compartir: su tipo, cuándo empieza (minutos) y desde dónde. */
export interface TramoCompartible {
  /** DEJAR, RETIRAR, COMPLETO o TAREA. */
  tipo: string;
  /** Minutos desde la medianoche del día del operativo. */
  inicio: number;
  /**
   * Minutos del fin (mayor que `inicio`; si cruza la medianoche, sumado un día). Solo lo usa
   * `puedeCompartirOperativo` para saber si dos traslados se CRUZAN; sin él, se supone que sí.
   */
  fin?: number;
  origen: Lugar | null;
  /** El operativo del tramo pide vehículo exclusivo. */
  esMacrooperativo: boolean;
}

/** Lo que ya ocupa la unidad del anfitrión, para el control de asientos. */
export interface CapacidadAnfitrion {
  /** Asientos de la placa; `null` si no están registrados (no se comparte a ciegas). */
  asientos: number | null;
  /** Personas que ya viajan: las del anfitrión y las de quienes comparten con él. */
  ocupados: number;
  /** Personas del operativo que se suma. */
  personasInvitado: number;
}

export type MotivoNoCompartir =
  | 'EXCLUSIVO'
  | 'TAREA_TALLER'
  | 'SIN_TRAMOS'
  | 'TIPO_DISTINTO'
  | 'FUERA_DE_VENTANA'
  | 'OTRO_LUGAR'
  | 'SIN_ASIENTOS'
  | 'SIN_CUPO';

export type ResultadoCompartir =
  | { compatible: true }
  | { compatible: false; codigo: MotivoNoCompartir; motivo: string };

const COMPATIBLE: ResultadoCompartir = { compatible: true };

/** El traslado en palabras: «dejar», «retirar», «acompañar todo el operativo». */
const NOMBRE_TRAMO: Record<string, string> = {
  DEJAR: 'dejar al personal',
  RETIRAR: 'retirar al personal',
  COMPLETO: 'acompañar todo el operativo',
  TAREA: 'una tarea de taller',
};

type NoCompartible = Extract<ResultadoCompartir, { compatible: false }>;

function incompatible(
  codigo: MotivoNoCompartir,
  motivo: string,
): NoCompartible {
  return { compatible: false, codigo, motivo };
}

/** Misma zonal o, si no, mismo sector de la ciudad. Sin lugar conocido no se comparte. */
export function mismoLugar(a: Lugar | null, b: Lugar | null): boolean {
  if (!a || !b) return false;
  if (a.zonalId !== null && a.zonalId === b.zonalId) return true;
  return a.sector !== null && a.sector === b.sector;
}

/**
 * ¿Puede el traslado `invitado` viajar en la unidad del traslado `anfitrion`? Con `capacidad` se
 * comprueban además los asientos (la DAF y el optimizador); sin ella, solo la coincidencia (el
 * registro, que todavía no tiene vehículo).
 */
export function puedeCompartirTramo(
  anfitrion: TramoCompartible,
  invitado: TramoCompartible,
  opciones: { ventanaMin: number; capacidad?: CapacidadAnfitrion },
): ResultadoCompartir {
  if (anfitrion.esMacrooperativo || invitado.esMacrooperativo)
    return incompatible(
      'EXCLUSIVO',
      'Uno de los dos operativos pide vehículo exclusivo (macrooperativo): no comparte unidad.',
    );
  if (anfitrion.tipo !== invitado.tipo)
    return incompatible(
      'TIPO_DISTINTO',
      `No piden el mismo traslado: uno es para ${NOMBRE_TRAMO[invitado.tipo] ?? invitado.tipo} y el otro para ${NOMBRE_TRAMO[anfitrion.tipo] ?? anfitrion.tipo}.`,
    );
  if (Math.abs(anfitrion.inicio - invitado.inicio) > opciones.ventanaMin)
    return incompatible(
      'FUERA_DE_VENTANA',
      `Los traslados empiezan con más de ${opciones.ventanaMin} minutos de diferencia.`,
    );
  if (!mismoLugar(anfitrion.origen, invitado.origen))
    return incompatible(
      'OTRO_LUGAR',
      'Los operativos no están en la misma zonal ni en el mismo sector de la ciudad.',
    );

  const capacidad = opciones.capacidad;
  if (capacidad) {
    if (capacidad.asientos === null)
      return incompatible(
        'SIN_ASIENTOS',
        'La placa no tiene asientos registrados: no se puede saber si caben.',
      );
    const necesarios = capacidad.ocupados + capacidad.personasInvitado;
    if (necesarios > capacidad.asientos)
      return incompatible(
        'SIN_CUPO',
        `No caben: la unidad tiene ${capacidad.asientos} asientos y harían falta ${necesarios}.`,
      );
  }

  return COMPATIBLE;
}

/** Un operativo visto para compartir: sus traslados y si es exclusivo o una tarea de taller. */
export interface OperativoCompartible {
  esMacrooperativo: boolean;
  esTareaTaller?: boolean;
  tramos: TramoCompartible[];
}

/** El traslado en una palabra, para la nota de la pantalla: «dejar», «retirar», «todo el operativo». */
const PALABRA_TRAMO: Record<string, string> = {
  DEJAR: 'dejar',
  RETIRAR: 'retirar',
  COMPLETO: 'todo el operativo',
  TAREA: 'una tarea de taller',
};

export function palabraDeTramo(tipo: string): string {
  return PALABRA_TRAMO[tipo] ?? tipo.toLowerCase();
}

/**
 * ¿Se cruzan dos traslados en el reloj? Sin el fin de alguno no se puede saber, y se supone que sí
 * (no se ofrece «después» lo que quizá choca).
 */
export function seCruzan(a: TramoCompartible, b: TramoCompartible): boolean {
  if (a.fin === undefined || b.fin === undefined) return true;
  return a.inicio < b.fin && b.inicio < a.fin;
}

/**
 * Resultado de un operativo frente a otro (2026-10-19, «la misma unidad»): con qué traslados
 * viaja en la unidad del anfitrión (`tramosCompartidos`) y cuáles le quedan PROPIOS (sin pareja y
 * sin cruzarse con la unidad: los hará la misma unidad después, si su agenda lo permite).
 */
export type ResultadoCompartirOperativo =
  | {
      compatible: true;
      tramosCompartidos: TramoCompartible[];
      tramosPropios: TramoCompartible[];
    }
  | { compatible: false; codigo: MotivoNoCompartir; motivo: string };

/**
 * ═══════════════════════════════════════════════════════════════════════════════
 * LA MISMA UNIDAD, NO LOS MISMOS TRASLADOS (2026-10-19, aclaración del negocio). Lo que se comparte
 * es el CONDUCTOR CON SU VEHÍCULO. Un «dejar y retirar» B junto a un «solo dejar» A: al dejar, la
 * unidad lleva a A y a B juntos; después queda libre y puede volver por B para el retiro. Por eso
 * basta con que AL MENOS UN traslado del invitado tenga pareja en el anfitrión: ese viaja
 * compartido; los demás quedan como PROPIOS del invitado (la DAF decide si los hace la misma
 * unidad, con la política completa). Sin asientos: es la comprobación del registro.
 *
 * TRES CLASES DE TRASLADO (2026-10-19, «retirar es otro estado»). Un «solo retirar» de las 16:00
 * junto a un «solo dejar» de las 08:00 no viaja junto, pero tampoco choca: la misma unidad deja a
 * uno y vuelve después por el otro. Cada traslado del invitado es:
 *   · COMPARTIDO: tiene pareja en la unidad (`puedeCompartirTramo`): viajan juntos.
 *   · SECUENCIAL: no se cruza con ningún traslado de la unidad: la misma unidad lo hace después
 *     (va a `tramosPropios`; la DAF lo valida con la política completa: traslados, jornada…).
 *   · CONFLICTO: se cruza con un traslado de la unidad y no puede ir con él (otro tipo, otra hora,
 *     otro lugar): la unidad no puede estar en los dos sitios.
 * Compatible ⇔ ningún CONFLICTO. Si lo hay, su motivo.
 * ═══════════════════════════════════════════════════════════════════════════════
 */
export function puedeCompartirOperativo(
  anfitrion: OperativoCompartible,
  invitado: OperativoCompartible,
  opciones: { ventanaMin: number },
): ResultadoCompartirOperativo {
  if (anfitrion.esMacrooperativo || invitado.esMacrooperativo)
    return incompatible(
      'EXCLUSIVO',
      'Uno de los dos operativos pide vehículo exclusivo (macrooperativo): no comparte unidad.',
    );
  if (anfitrion.esTareaTaller || invitado.esTareaTaller)
    return incompatible(
      'TAREA_TALLER',
      'Una tarea de taller no comparte unidad.',
    );
  if (invitado.tramos.length === 0 || anfitrion.tramos.length === 0)
    return incompatible(
      'SIN_TRAMOS',
      'Uno de los dos operativos no pide transporte de la DAF.',
    );

  const tramosCompartidos: TramoCompartible[] = [];
  const tramosPropios: TramoCompartible[] = [];
  let conflicto: NoCompartible | null = null;
  for (const tramo of invitado.tramos) {
    const clase = clasificarTramo(tramo, anfitrion.tramos, opciones);
    if (clase.clase === 'COMPARTIDO') tramosCompartidos.push(tramo);
    else if (clase.clase === 'SECUENCIAL') tramosPropios.push(tramo);
    // Entre varios conflictos, explica mejor el que SÍ tenía un traslado del mismo tipo (falló por
    // la hora o el lugar) que el que no lo tenía.
    else if (!conflicto || conflicto.codigo === 'TIPO_DISTINTO')
      conflicto = clase.motivo;
  }
  if (conflicto) return conflicto;
  return { compatible: true, tramosCompartidos, tramosPropios };
}

/** Lo que es un traslado del invitado frente a la unidad del anfitrión (ver arriba). */
export type ClaseDeTramo =
  | { clase: 'COMPARTIDO'; pareja: TramoCompartible }
  | { clase: 'SECUENCIAL' }
  | { clase: 'CONFLICTO'; motivo: NoCompartible };

/**
 * Clasifica UN traslado del invitado contra los de la unidad: con pareja (compartido), sin cruce
 * (secuencial) o con un cruce que no se puede compartir (conflicto, con el motivo del traslado
 * del MISMO tipo si lo hay: dice qué falla de verdad). Con `capacidad`, la pareja exige asientos.
 */
export function clasificarTramo(
  tramo: TramoCompartible,
  unidad: readonly TramoCompartible[],
  opciones: { ventanaMin: number; capacidad?: CapacidadAnfitrion },
): ClaseDeTramo {
  let fallo: NoCompartible | null = null;
  for (const candidato of unidad) {
    const resultado = puedeCompartirTramo(candidato, tramo, opciones);
    if (resultado.compatible) return { clase: 'COMPARTIDO', pareja: candidato };
    if (!seCruzan(candidato, tramo)) continue;
    if (!fallo || candidato.tipo === tramo.tipo) fallo = resultado;
  }
  return fallo
    ? { clase: 'CONFLICTO', motivo: fallo }
    : { clase: 'SECUENCIAL' };
}

// ─────────────────────────── La unidad compartida como UN intervalo ───────────────────────────

/**
 * Lo mínimo de un tramo para saber con quién comparte unidad: su id y, si viaja con otro, el tramo
 * ANFITRIÓN (`trtr_compartido_con_id`). `undefined` vale como «no comparte» (filas antiguas).
 */
export interface TramoDeUnidad {
  id: number;
  compartidoConTramoId?: number | null;
}

/** El grupo de una unidad compartida: el id del anfitrión (el propio, si no viaja con nadie). */
export function claveDeUnidad(tramo: TramoDeUnidad): number {
  return tramo.compartidoConTramoId ?? tramo.id;
}

/**
 * `ids` más los tramos que comparten unidad con alguno de ellos (2026-10-19). Al evaluar un tramo
 * que ya viaja en una unidad compartida, el resto del grupo no es «otro tramo del día»: es el mismo
 * viaje. Sin esto, el anfitrión y su invitado se verían como un SOLAPAMIENTO entre sí.
 */
export function conSuUnidad(
  ids: ReadonlySet<number>,
  tramos: readonly TramoDeUnidad[],
): Set<number> {
  const claves = new Set(
    tramos.filter((t) => ids.has(t.id)).map((t) => claveDeUnidad(t)),
  );
  const resultado = new Set(ids);
  for (const tramo of tramos)
    if (claves.has(claveDeUnidad(tramo))) resultado.add(tramo.id);
  return resultado;
}

/** Un tramo de la agenda con su grupo de unidad, para fundirlo. */
export interface TramoEnUnidad<
  T extends { franja: { inicio: number; fin: number } },
> {
  clave: number;
  tramo: T;
}

/**
 * La agenda de un conductor con cada unidad compartida como UN SOLO intervalo (2026-10-19): el
 * anfitrión y sus invitados son el mismo viaje, así que para SOLAPAMIENTO, NO_LLEGA, la jornada
 * (D8) y las horas libres cuentan una vez, del primer inicio al último fin del grupo. Se conserva
 * el primero del grupo (su origen y su etiqueta) y el destino del que termina más tarde.
 */
export function agendaPorUnidad<
  T extends {
    franja: { inicio: number; fin: number };
    destino?: unknown;
  },
>(tramos: readonly TramoEnUnidad<T>[]): T[] {
  const grupos = new Map<number, T[]>();
  for (const { clave, tramo } of tramos) {
    const lista = grupos.get(clave) ?? [];
    lista.push(tramo);
    grupos.set(clave, lista);
  }
  const resultado: T[] = [];
  for (const lista of grupos.values()) {
    if (lista.length === 1) {
      resultado.push(lista[0]);
      continue;
    }
    const porInicio = [...lista].sort(
      (a, b) => a.franja.inicio - b.franja.inicio,
    );
    const ultimo = [...lista].sort((a, b) => b.franja.fin - a.franja.fin)[0];
    resultado.push({
      ...porInicio[0],
      franja: { inicio: porInicio[0].franja.inicio, fin: ultimo.franja.fin },
      destino: ultimo.destino ?? porInicio[0].destino,
    });
  }
  return resultado.sort((a, b) => a.franja.inicio - b.franja.inicio);
}
