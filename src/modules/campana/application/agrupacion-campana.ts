/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Campana de notificaciones
 * Archivo: agrupacion-campana.ts
 * Responsabilidad: Armar, sin tocar la base, las secciones del panel de la campana y las semanas de
 *   «Ver todas»: un ítem por jornada + departamento con sus eventos (×N), el límite de 15 filas, los
 *   filtros y la semana ISO de cada aviso.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-23
 *
 * PANEL COMPACTO (`docs/PLAN-notificaciones-panel-compacto.md` §2.3 y §2.4):
 *   · «Requiere su atención»: sin leer y con `requiereAccion`, de cualquier antigüedad; nunca se corta;
 *   · «Hoy»: lo demás creado hoy (día de Quito);
 *   · «Anteriores»: de ayer a 7 días;
 *   · como mucho 15 filas entre las tres; lo que sobra se cuenta en `masEnVerTodas`.
 * El número de la campana (`sinLeer`) son los pendientes de acción sin leer más lo demás sin leer de
 * los 7 días. «Ver todas» pagina sobre los ítems y reparte la página en semanas ISO (lunes a domingo,
 * hora de Quito).
 */

import type {
  MotivoCierreNotificacion,
  Notificacion,
  RolDepartamental,
  TipoNotificacion,
} from '@prisma/client';

import { SUJETO_DEPARTAMENTO } from '../../../common/roles/catalogo-roles';
import { fechaIsoEnZona } from '../../../common/utilidades/marca-tiempo';

/** Filas que muestra el panel, como mucho, entre sus tres secciones. */
export const LIMITE_DEL_PANEL = 15;

/** Un aviso anterior de la misma clave, ya obsoleto, bajo el aviso que lo reemplazó. */
export interface AvisoAnterior {
  id: number;
  texto: string;
  tipo: TipoNotificacion | null;
  creadaEn: string;
}

/** Un ítem de la campana: el último aviso de una jornada + departamento, con sus eventos. */
export interface ItemCampana {
  id: number;
  texto: string;
  enlace: string | null;
  /** `leidaEn !== null`. */
  leida: boolean;
  leidaEn: string | null;
  /** Por qué dejó de estar sin leer; `null` si sigue sin leer. */
  motivoCierre: MotivoCierreNotificacion | null;
  creadaEn: string;
  tipo: TipoNotificacion | null;
  /** La segunda línea: «DMIP · Unidad de Operativos · jornada 20/11 · «motivo»». */
  detalle: string | null;
  /** Pide algo a quien lo recibe (2026-11-23). */
  requiereAccion: boolean;
  /** «2026-11-20». */
  fechaJornada: string | null;
  departamento: RolDepartamental | null;
  /** «Operativos», «Instrucción». */
  departamentoCorto: string | null;
  /** El aviso y sus obsoletos de la misma clave: el chip «×N». */
  eventos: number;
  /** Los obsoletos de la misma clave, del más reciente al más antiguo. */
  anteriores: AvisoAnterior[];
}

/** `GET /campana`: el panel en tres secciones. */
export interface PanelCampana {
  atencion: ItemCampana[];
  hoy: ItemCampana[];
  /** `total` y `sinLeer` cuentan toda la sección; `items`, lo que entra en el límite. */
  anteriores: { total: number; sinLeer: number; items: ItemCampana[] };
  /** Lo que no entró por el límite de 15 filas. */
  masEnVerTodas: number;
  /** El número de la campana. */
  sinLeer: number;
}

/** Estados por los que filtra «Ver todas». */
export const ESTADOS_CAMPANA = [
  'SIN_LEER',
  'LEIDA',
  'RESUELTA',
  'OBSOLETA',
] as const;
export type EstadoCampana = (typeof ESTADOS_CAMPANA)[number];

/** Los filtros de «Ver todas». */
export interface FiltrosCampana {
  tipo?: TipoNotificacion;
  departamento?: RolDepartamental;
  estado?: EstadoCampana;
  /** «2026-11-20». */
  fechaJornada?: string;
}

/** Una semana de «Ver todas»: «Semana 47 · 16–22 nov». */
export interface SemanaCampana {
  numero: number;
  /** Lunes, «2026-11-16». */
  desde: string;
  /** Domingo, «2026-11-22». */
  hasta: string;
  items: ItemCampana[];
}

/** `GET /campana/todas`: una página repartida en semanas. */
export interface PaginaCampana {
  semanas: SemanaCampana[];
  total: number;
  pagina: number;
  paginas: number;
  /** Los días que se conserva un aviso cerrado (el subtítulo del cajón). */
  retencionDias: number;
}

const UN_DIA_MS = 24 * 60 * 60 * 1000;

/**
 * Cada obsoleto va bajo el aviso más antiguo de la lista, de su misma clave, creado después que él:
 * el que lo reemplazó, o uno posterior si ese también quedó obsoleto.
 */
export function anterioresPorAviso(
  lista: readonly Pick<Notificacion, 'id' | 'clave' | 'creadaEn'>[],
  obsoletos: readonly Notificacion[],
): Map<number, Notificacion[]> {
  const resultado = new Map<number, Notificacion[]>();
  for (const obsoleto of obsoletos) {
    const destino = lista
      .filter(
        (aviso) =>
          aviso.clave === obsoleto.clave &&
          (aviso.creadaEn.getTime() > obsoleto.creadaEn.getTime() ||
            (aviso.creadaEn.getTime() === obsoleto.creadaEn.getTime() &&
              aviso.id > obsoleto.id)),
      )
      .sort(
        (a, b) => a.creadaEn.getTime() - b.creadaEn.getTime() || a.id - b.id,
      )[0];
    if (!destino) continue;
    resultado.set(destino.id, [...(resultado.get(destino.id) ?? []), obsoleto]);
  }
  return resultado;
}

/**
 * La jornada y el departamento que dice la clave: «jornada:2026-11-20:DMIP_OPERATIVOS» trae los dos;
 * «compartido:2026-11-20:<registro>», solo la fecha.
 */
export function datosDeClave(clave: string | null | undefined): {
  fechaJornada: string | null;
  departamento: RolDepartamental | null;
} {
  const jornada = /^jornada:(\d{4}-\d{2}-\d{2}):([A-Z_]+)$/.exec(clave ?? '');
  if (jornada) {
    return {
      fechaJornada: jornada[1],
      departamento: jornada[2] as RolDepartamental,
    };
  }
  // El operativo compartido y el «Sin cubrir» de la DAF (2026-12-11) llevan la jornada igual.
  const compartido = /^(?:compartido|sin-transporte):(\d{4}-\d{2}-\d{2}):/.exec(
    clave ?? '',
  );
  return { fechaJornada: compartido?.[1] ?? null, departamento: null };
}

/** Un aviso como ítem, con sus obsoletos. */
export function aItem(
  fila: Notificacion,
  anteriores: readonly Notificacion[] = [],
): ItemCampana {
  return {
    id: fila.id,
    texto: fila.texto,
    enlace: fila.enlace,
    leida: fila.leidaEn !== null,
    leidaEn: fila.leidaEn?.toISOString() ?? null,
    motivoCierre: fila.motivoCierre ?? null,
    creadaEn: fila.creadaEn.toISOString(),
    tipo: fila.tipo ?? null,
    detalle: fila.detalle ?? null,
    requiereAccion: fila.requiereAccion,
    fechaJornada: fila.fechaJornada?.toISOString().slice(0, 10) ?? null,
    departamento: fila.departamento ?? null,
    departamentoCorto: fila.departamento
      ? (SUJETO_DEPARTAMENTO[fila.departamento] ?? null)
      : null,
    eventos: 1 + anteriores.length,
    anteriores: anteriores.map((a) => ({
      id: a.id,
      texto: a.texto,
      tipo: a.tipo ?? null,
      creadaEn: a.creadaEn.toISOString(),
    })),
  };
}

/** ¿Sigue pidiendo una acción? Sin leer y con `requiereAccion`. */
const pideAccion = (fila: Notificacion): boolean =>
  fila.requiereAccion && fila.leidaEn === null;

/**
 * El panel con las filas no obsoletas (7 días y pendientes de acción) y los obsoletos de sus claves.
 * Pura: `ahora` decide «hoy» y los 7 días.
 */
export function armarPanel(
  filas: readonly Notificacion[],
  obsoletos: readonly Notificacion[],
  ahora: Date,
  diasDelPanel: number,
): PanelCampana {
  const desde = ahora.getTime() - diasDelPanel * UN_DIA_MS;
  const hoyQuito = fechaIsoEnZona(ahora);
  const ordenadas = [...filas].sort(
    (a, b) => b.creadaEn.getTime() - a.creadaEn.getTime() || b.id - a.id,
  );
  const anteriores = anterioresPorAviso(ordenadas, obsoletos);
  const item = (fila: Notificacion) => aItem(fila, anteriores.get(fila.id));

  const atencion: Notificacion[] = [];
  const hoy: Notificacion[] = [];
  const previas: Notificacion[] = [];
  for (const fila of ordenadas) {
    if (pideAccion(fila)) atencion.push(fila);
    else if (fila.creadaEn.getTime() < desde) continue;
    else if (fechaIsoEnZona(fila.creadaEn) === hoyQuito) hoy.push(fila);
    else previas.push(fila);
  }

  const cupo = Math.max(0, LIMITE_DEL_PANEL - atencion.length);
  const hoyVisibles = hoy.slice(0, cupo);
  const previasVisibles = previas.slice(0, cupo - hoyVisibles.length);
  const sinLeer = (lista: readonly Notificacion[]) =>
    lista.filter((f) => f.leidaEn === null).length;

  return {
    atencion: atencion.map(item),
    hoy: hoyVisibles.map(item),
    anteriores: {
      total: previas.length,
      sinLeer: sinLeer(previas),
      items: previasVisibles.map(item),
    },
    masEnVerTodas:
      hoy.length - hoyVisibles.length + previas.length - previasVisibles.length,
    sinLeer: atencion.length + sinLeer(hoy) + sinLeer(previas),
  };
}

/** El estado de un aviso en «Ver todas»: lo no leído manda sobre el motivo. */
export function estadoDe(
  fila: Pick<Notificacion, 'leidaEn' | 'motivoCierre'>,
): EstadoCampana {
  if (fila.leidaEn === null) return 'SIN_LEER';
  if (fila.motivoCierre === 'OBSOLETA') return 'OBSOLETA';
  if (fila.motivoCierre === 'RESUELTA') return 'RESUELTA';
  return 'LEIDA';
}

/**
 * La semana ISO (lunes a domingo) de un día «AAAA-MM-DD»: su número y su lunes y domingo.
 */
export function semanaIso(dia: string): {
  numero: number;
  desde: string;
  hasta: string;
} {
  const fecha = new Date(`${dia}T00:00:00.000Z`);
  const diaSemana = (fecha.getUTCDay() + 6) % 7; // lunes = 0
  const lunes = new Date(fecha.getTime() - diaSemana * UN_DIA_MS);
  const jueves = new Date(lunes.getTime() + 3 * UN_DIA_MS);
  const inicioAnio = Date.UTC(jueves.getUTCFullYear(), 0, 1);
  const numero =
    Math.floor((jueves.getTime() - inicioAnio) / UN_DIA_MS / 7) + 1;
  const domingo = new Date(lunes.getTime() + 6 * UN_DIA_MS);
  return {
    numero,
    desde: lunes.toISOString().slice(0, 10),
    hasta: domingo.toISOString().slice(0, 10),
  };
}

/**
 * «Ver todas»: con las filas del historial (obsoletos incluidos) arma un ítem por clave —o cada
 * obsoleto suelto si se filtra por OBSOLETA—, filtra, pagina y reparte la página en semanas.
 */
export function armarPagina(
  filas: readonly Notificacion[],
  filtros: FiltrosCampana,
  pagina: number,
  porPagina: number,
  retencionDias: number,
): PaginaCampana {
  const ordenadas = [...filas].sort(
    (a, b) => b.creadaEn.getTime() - a.creadaEn.getTime() || b.id - a.id,
  );
  const obsoletas = ordenadas.filter((f) => f.motivoCierre === 'OBSOLETA');
  const cabezas =
    filtros.estado === 'OBSOLETA'
      ? obsoletas
      : ordenadas.filter((f) => f.motivoCierre !== 'OBSOLETA');
  const anteriores =
    filtros.estado === 'OBSOLETA'
      ? new Map<number, Notificacion[]>()
      : anterioresPorAviso(cabezas, obsoletas);

  const elegidas = cabezas.filter(
    (fila) =>
      (!filtros.tipo || fila.tipo === filtros.tipo) &&
      (!filtros.departamento || fila.departamento === filtros.departamento) &&
      (!filtros.estado || estadoDe(fila) === filtros.estado) &&
      (!filtros.fechaJornada ||
        fila.fechaJornada?.toISOString().slice(0, 10) === filtros.fechaJornada),
  );

  const total = elegidas.length;
  const paginas = Math.max(1, Math.ceil(total / porPagina));
  const numero = Math.min(Math.max(1, pagina), paginas);
  const enLaPagina = elegidas.slice(
    (numero - 1) * porPagina,
    numero * porPagina,
  );

  const semanas: SemanaCampana[] = [];
  for (const fila of enLaPagina) {
    const semana = semanaIso(fechaIsoEnZona(fila.creadaEn));
    let grupo = semanas.find((s) => s.desde === semana.desde);
    if (!grupo) {
      grupo = { ...semana, items: [] };
      semanas.push(grupo);
    }
    grupo.items.push(aItem(fila, anteriores.get(fila.id)));
  }
  return { semanas, total, pagina: numero, paginas, retencionDias };
}
