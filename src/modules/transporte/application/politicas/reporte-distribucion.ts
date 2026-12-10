/**
 * App: Transporte
 * Módulo: Transporte (DAF)
 * Feature: Planificar el día · Reporte de distribución
 * Archivo: reporte-distribucion.ts
 * Responsabilidad: Armar el modelo del reporte «Distribución personal - vehicular» de un día a partir
 *   de lo planificado en los pasos 1 a 3: filas de día y de noche, coordinación del fin del día,
 *   cambio de custodio, vehículos sin asignar, citas, notas y operativos sin cubrir.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-12-02
 *
 * Plan `docs/PLAN-reporte-distribucion.md`. Es el formato que la DAF arma a mano (HORARIO_AGOSTO.xlsx,
 * una hoja por día). ES PURA: recibe lo leído y devuelve el modelo; el Excel y el PDF se dibujan desde
 * él (`exportador-distribucion.ts`), así los dos dicen lo mismo.
 *   · DÍA: conductores con turno DIA o ADMINISTRATIVO; NOCHE: NOCHE o ECU_NOCHE. Sin turno con
 *     servicio (un LIBRE activado), decide la hora de su primer operativo (antes de las 15H00, día).
 *   · Si la misma placa sale de día y de noche, los dos conductores van en la MISMA fila: la
 *     coordinación dice «COORDINAR RECEPCIÓN CONFORME ASIGNACIÓN» y el cambio de custodio «ENTREGA A
 *     <conductor de la noche>». Las demás filas emparejan día y noche por orden.
 *   · Coordinación: «DEJAR VEHÍCULO EN <GARAJE>» con la guarda del paso 3 (la declarada o, si no, la
 *     sugerida); fuera de un garaje suma «/ PARQUEADERO SEGURO».
 *   · Actividad: la zonal del operativo y debajo sus horarios, uno por línea («09H00 A 13H00»).
 *   · Vehículos sin asignar: los activos que nadie conduce; en taller «TALLER» (amarillo), el del
 *     supervisor «SUPERVISOR» y los demás donde durmieron (la guarda de ayer).
 */

/** Un turno con servicio de día o de noche. */
const TURNOS_DE_DIA = new Set(['DIA', 'ADMINISTRATIVO']);
const TURNOS_DE_NOCHE = new Set(['NOCHE', 'ECU_NOCHE']);

const DIAS = [
  'DOMINGO',
  'LUNES',
  'MARTES',
  'MIÉRCOLES',
  'JUEVES',
  'VIERNES',
  'SÁBADO',
];
const MESES = [
  'ENERO',
  'FEBRERO',
  'MARZO',
  'ABRIL',
  'MAYO',
  'JUNIO',
  'JULIO',
  'AGOSTO',
  'SEPTIEMBRE',
  'OCTUBRE',
  'NOVIEMBRE',
  'DICIEMBRE',
];

/** Lo que el reporte necesita de un conductor del día. */
export interface ConductorDistribucion {
  id: number;
  nombre: string;
  /** El sector de su domicilio (NORTE, SUR…), o null. */
  sector: string | null;
  turno: string | null;
}

/** Un operativo asignado, con sus tramos (conductor y vehículo de cada uno). */
export interface OperativoDistribucion {
  identificador: string;
  zonal: string | null;
  horaInicio: string;
  horaFin: string;
  cubierto: boolean;
  tramos: { conductorId: number | null; vehiculoId: number | null }[];
}

export interface VehiculoDistribucion {
  id: number;
  placa: string;
  enTaller: boolean;
  /** El conductor del día confirmado en «Vehículos de hoy», si lo hay. */
  conductorDelDiaId: number | null;
}

/** La guarda del fin del día de un vehículo (paso 3): la declarada o, si no, la sugerida. */
export interface GuardaDistribucion {
  vehiculoId: number;
  tipo: string;
  ubicacion: string | null;
}

export interface NotaDistribucion {
  id: number;
  tipo: 'NOTA' | 'CITA';
  conductor: string | null;
  placa: string | null;
  detalle: string;
}

export interface EntradaDistribucion {
  /** AAAA-MM-DD. */
  fecha: string;
  conductores: readonly ConductorDistribucion[];
  operativos: readonly OperativoDistribucion[];
  vehiculos: readonly VehiculoDistribucion[];
  guardas: readonly GuardaDistribucion[];
  /** Dónde durmió cada vehículo (la guarda de ayer): vehículo → nombre del lugar. */
  amaneceEn: ReadonlyMap<number, string>;
  notas: readonly NotaDistribucion[];
  supervisor: { nombre: string | null; placa: string | null };
  horarios: { dia: string; noche: string };
}

/** Un conductor en su columna (día o noche). */
export interface BloqueConductor {
  conductor: string;
  domicilio: string;
  placa: string;
  /** La primera línea es la zonal; las siguientes, los horarios. */
  actividad: string[];
}

export interface FilaDistribucion {
  dia: BloqueConductor | null;
  coordinacion: { texto: string; custodio: boolean } | null;
  cambioCustodio: string | null;
  noche: BloqueConductor | null;
}

export interface ModeloDistribucion {
  fecha: string;
  titulo: string;
  /** El nombre de la hoja: «3 DICIEMBRE». */
  hoja: string;
  filas: FilaDistribucion[];
  supervisor: { nombre: string; placa: string };
  horarios: { dia: string; noche: string };
  sinAsignar: { placa: string; ubicacion: string; taller: boolean }[];
  totalVehiculos: number;
  citas: { conductor: string; detalle: string }[];
  notas: string[];
  sinCubrir: string[];
}

/** «08:00» → «08H00». */
export const horaReporte = (hora: string): string =>
  hora.slice(0, 5).replace(':', 'H');

/** «ESCALERAS KEVIN ANDRES» → «Escaleras Kevin Andres» (partículas en minúscula). */
export const nombreEnReporte = (nombre: string): string =>
  nombre
    .trim()
    .split(/\s+/)
    .map((palabra, indice) => {
      const minuscula = palabra.toLocaleLowerCase('es');
      if (
        indice > 0 &&
        ['de', 'del', 'la', 'las', 'los', 'y'].includes(minuscula)
      )
        return minuscula;
      return minuscula.charAt(0).toLocaleUpperCase('es') + minuscula.slice(1);
    })
    .join(' ');

/** «DISTRIBUCIÓN PERSONAL - VEHICULAR JUEVES 03 DE DICIEMBRE 2026». */
export const tituloDistribucion = (fecha: string): string => {
  const [anio, mes, dia] = fecha.split('-').map(Number);
  const semana = new Date(Date.UTC(anio, mes - 1, dia)).getUTCDay();
  return `DISTRIBUCIÓN PERSONAL - VEHICULAR ${DIAS[semana]} ${String(dia).padStart(2, '0')} DE ${MESES[mes - 1]} ${anio}`;
};

/** «3 DICIEMBRE»: el nombre de la hoja del día. */
export const hojaDistribucion = (fecha: string): string =>
  `${Number(fecha.slice(8, 10))} ${MESES[Number(fecha.slice(5, 7)) - 1]}`;

/** `SIN_CONFIGURAR` o vacío se leen como «no consta». */
const configurado = (valor: string | null): string | null => {
  const limpio = valor?.trim() ?? '';
  return limpio === '' || limpio.toUpperCase() === 'SIN_CONFIGURAR'
    ? null
    : limpio;
};

/** «Zonal Quitumbe» → «QUITUMBE»: el nombre de la zonal sin «Zonal», como en Traslados. */
export const zonalEnReporte = (zonal: string): string =>
  zonal.replace(/^zonal\s+/i, '').toLocaleUpperCase('es');

const minutos = (hora: string): number =>
  Number(hora.slice(0, 2)) * 60 + Number(hora.slice(3, 5));

/** El texto de la guarda: «DEJAR VEHÍCULO EN MATRIZ» o «… / PARQUEADERO SEGURO» fuera de garaje. */
export const textoGuarda = (
  guarda: GuardaDistribucion | undefined,
): string | null => {
  if (!guarda) return null;
  if (guarda.tipo === 'GARAJE' && guarda.ubicacion) {
    return `DEJAR VEHÍCULO EN ${guarda.ubicacion.toLocaleUpperCase('es')}`;
  }
  const lugar = guarda.ubicacion
    ? guarda.ubicacion.toLocaleUpperCase('es')
    : 'DOMICILIO';
  return `DEJAR VEHÍCULO EN ${lugar} / PARQUEADERO SEGURO`;
};

export function armarDistribucion(
  entrada: EntradaDistribucion,
): ModeloDistribucion {
  const placaDe = new Map(entrada.vehiculos.map((v) => [v.id, v.placa]));
  const guardaDe = new Map(entrada.guardas.map((g) => [g.vehiculoId, g]));

  // ── Qué conductores salen, con su vehículo y su actividad ──
  const bloques: {
    id: number;
    deNoche: boolean;
    vehiculoId: number | null;
    inicio: number;
    bloque: BloqueConductor;
  }[] = [];
  for (const conductor of entrada.conductores) {
    const suyos = entrada.operativos.filter((o) =>
      o.tramos.some((t) => t.conductorId === conductor.id),
    );
    const vehiculoDelDia =
      entrada.vehiculos.find((v) => v.conductorDelDiaId === conductor.id)?.id ??
      null;
    if (suyos.length === 0 && vehiculoDelDia === null) continue;
    const vehiculoId =
      suyos
        .flatMap((o) => o.tramos)
        .find((t) => t.conductorId === conductor.id && t.vehiculoId !== null)
        ?.vehiculoId ?? vehiculoDelDia;
    // Actividad: por zonal, en el orden del día, con sus horarios sin repetir.
    const porZonal = new Map<string, string[]>();
    for (const operativo of [...suyos].sort(
      (a, b) => minutos(a.horaInicio) - minutos(b.horaInicio),
    )) {
      const zonal = zonalEnReporte(operativo.zonal ?? operativo.identificador);
      const horario = `${horaReporte(operativo.horaInicio)} A ${horaReporte(operativo.horaFin)}`;
      const lista = porZonal.get(zonal) ?? [];
      if (!lista.includes(horario)) lista.push(horario);
      porZonal.set(zonal, lista);
    }
    const actividad = [...porZonal].flatMap(([zonal, horarios]) => [
      zonal,
      ...horarios,
    ]);
    const inicio =
      suyos.length > 0
        ? Math.min(...suyos.map((o) => minutos(o.horaInicio)))
        : 0;
    const deNoche =
      conductor.turno !== null && TURNOS_DE_NOCHE.has(conductor.turno)
        ? true
        : conductor.turno !== null && TURNOS_DE_DIA.has(conductor.turno)
          ? false
          : inicio >= 15 * 60;
    bloques.push({
      id: conductor.id,
      deNoche,
      vehiculoId,
      inicio,
      bloque: {
        conductor: nombreEnReporte(conductor.nombre),
        domicilio: conductor.sector?.toLocaleUpperCase('es') ?? '—',
        placa: vehiculoId !== null ? (placaDe.get(vehiculoId) ?? '—') : '—',
        actividad:
          actividad.length > 0 ? actividad : ['SIN ACTIVIDAD ASIGNADA'],
      },
    });
  }
  const porInicio = (a: { inicio: number }, b: { inicio: number }) =>
    a.inicio - b.inicio;
  const dias = bloques.filter((b) => !b.deNoche).sort(porInicio);
  const noches = bloques.filter((b) => b.deNoche).sort(porInicio);

  // ── Filas: la misma placa de día y de noche en la misma fila; el resto, por orden ──
  const nochesLibres = [...noches];
  const filas: FilaDistribucion[] = [];
  for (const dia of dias) {
    const relevo =
      dia.vehiculoId !== null
        ? nochesLibres.findIndex((n) => n.vehiculoId === dia.vehiculoId)
        : -1;
    if (relevo >= 0) {
      const [noche] = nochesLibres.splice(relevo, 1);
      filas.push({
        dia: dia.bloque,
        coordinacion: {
          texto: 'COORDINAR RECEPCIÓN CONFORME ASIGNACIÓN',
          custodio: true,
        },
        cambioCustodio: `ENTREGA A ${noche.bloque.conductor.toLocaleUpperCase('es')}`,
        noche: noche.bloque,
      });
      continue;
    }
    filas.push({
      dia: dia.bloque,
      coordinacion: guardaDeFila(dia.vehiculoId),
      cambioCustodio: null,
      noche: null,
    });
  }
  // Las noches que quedan ocupan la columna de la noche de las filas sin relevo, por orden.
  for (const fila of filas) {
    if (fila.noche !== null || nochesLibres.length === 0) continue;
    if (fila.cambioCustodio !== null) continue;
    fila.noche = nochesLibres.shift()?.bloque ?? null;
  }
  for (const noche of nochesLibres) {
    filas.push({
      dia: null,
      coordinacion: guardaDeFila(noche.vehiculoId),
      cambioCustodio: null,
      noche: noche.bloque,
    });
  }

  function guardaDeFila(
    vehiculoId: number | null,
  ): FilaDistribucion['coordinacion'] {
    const texto =
      vehiculoId !== null ? textoGuarda(guardaDe.get(vehiculoId)) : null;
    return texto ? { texto, custodio: false } : null;
  }

  // ── Vehículos sin asignar ──
  const enUso = new Set(
    bloques.map((b) => b.vehiculoId).filter((id): id is number => id !== null),
  );
  const placaSupervisor = configurado(entrada.supervisor.placa);
  const comparable = (placa: string) =>
    placa.replace(/[\s-]/g, '').toUpperCase();
  const sinAsignar = entrada.vehiculos
    .filter((v) => !enUso.has(v.id))
    .map((v) => {
      const esSupervisor =
        placaSupervisor !== null &&
        comparable(v.placa) === comparable(placaSupervisor);
      const ubicacion = v.enTaller
        ? 'TALLER'
        : esSupervisor
          ? 'SUPERVISOR'
          : (entrada.amaneceEn.get(v.id)?.toLocaleUpperCase('es') ?? '—');
      return { placa: v.placa, ubicacion, taller: v.enTaller };
    })
    .sort(
      (a, b) =>
        Number(a.taller) - Number(b.taller) || a.placa.localeCompare(b.placa),
    );

  return {
    fecha: entrada.fecha,
    titulo: tituloDistribucion(entrada.fecha),
    hoja: hojaDistribucion(entrada.fecha),
    filas,
    supervisor: {
      nombre:
        configurado(entrada.supervisor.nombre)?.toLocaleUpperCase('es') ?? '—',
      placa: placaSupervisor ?? '—',
    },
    horarios: entrada.horarios,
    sinAsignar,
    totalVehiculos: entrada.vehiculos.length,
    citas: entrada.notas
      .filter((n) => n.tipo === 'CITA')
      .map((n) => ({
        conductor: n.conductor ? nombreEnReporte(n.conductor) : '—',
        detalle: [n.placa?.toUpperCase(), n.detalle]
          .filter(Boolean)
          .join(' - '),
      })),
    notas: entrada.notas.filter((n) => n.tipo === 'NOTA').map((n) => n.detalle),
    sinCubrir: entrada.operativos
      .filter((o) => !o.cubierto)
      .sort((a, b) => minutos(a.horaInicio) - minutos(b.horaInicio))
      .map(
        (o) =>
          `${o.identificador} · ${zonalEnReporte(o.zonal ?? 'Sin zonal')} · ${horaReporte(o.horaInicio)} A ${horaReporte(o.horaFin)}`,
      ),
  };
}
