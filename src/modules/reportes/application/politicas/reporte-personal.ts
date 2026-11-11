/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Reportes
 * Archivo: reporte-personal.ts
 * Responsabilidad: Componer el reporte de personal y carga a partir de los registros del periodo.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-09
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 * LA CARGA SIGNIFICA LO MISMO QUE EN EL REGISTRO (decisión del 2026-11-09).
 *
 * `CARGA_OP_MEDIA` (2) y `CARGA_OP_ALTA` (3) son operativos POR SEMANA (`nivelPorOperativos`). En un
 * periodo de 30 días casi todos superarían 3, así que se compara el PROMEDIO SEMANAL de la persona
 * —operativos ÷ semanas del periodo, con un mínimo de una semana— con esos mismos umbrales. «Carga
 * alta» en el reporte es la misma etiqueta que ve quien asigna.
 *
 * UN OPERATIVO ES UN REGISTRO: la persona de la patrulla o del registro por zonas suma 1, aunque el
 * registro tenga varios códigos. Las HORAS son la unión de sus ventanas en ese registro (el registro
 * por zonas reparte a una persona en varios códigos a la misma hora: sumarlos la triplicaría).
 *
 * DATOS PERSONALES: nombre, cargo y área. Nunca cédula, teléfono ni correo.
 * ═══════════════════════════════════════════════════════════════════════════════
 *
 * ES UNA FUNCIÓN PURA: recibe los registros, las ventanas y las fichas ya leídos.
 */

import {
  nivelPorOperativos,
  type UmbralesCargaOperativos,
} from '../../../talento-operativo/application/politicas/indice-fatiga.policy';
import type { Indicador, RegistroDelReporte } from './reporte-operativos';

/** La ventana efectiva de una persona en un código (la suya o, si no tiene, la del operativo). */
export interface VentanaAsignada {
  operativoId: number;
  funcionarioId: number;
  horaInicio: string;
  horaFin: string;
}

/** Una ficha del maestro, solo con lo que el reporte puede mostrar. */
export interface FichaDelReporte {
  id: number;
  nombre: string;
  cargo: string | null;
  area: string;
  /** Si cuenta en «personas en el maestro» (activa y de las áreas del alcance). */
  enMaestro: boolean;
}

export type NivelCarga = 'BAJA' | 'MEDIA' | 'ALTA';

const NIVEL: Record<ReturnType<typeof nivelPorOperativos>, NivelCarga> = {
  VERDE: 'BAJA',
  AMBAR: 'MEDIA',
  ROJO: 'ALTA',
};

export interface FilaPorPersona {
  id: number;
  nombre: string;
  cargo: string | null;
  area: string;
  operativos: number;
  horas: number;
  /** Operativos por semana del periodo, con un decimal. */
  promedioSemanal: number;
  nivelCarga: NivelCarga;
}

export interface IndicadoresPersonal {
  conOperativos: Indicador;
  enMaestro: Indicador;
  /** Operativos por persona con operativos, con un decimal. */
  promedioPorPersona: Indicador;
  cargaAlta: Indicador;
  sinOperativos: Indicador;
}

export interface ReportePersonal {
  indicadores: IndicadoresPersonal;
  umbrales: UmbralesCargaOperativos;
  semanas: number;
  porPersona: FilaPorPersona[];
}

const MINUTOS_DIA = 1440;

const aMinutos = (hora: string): number => {
  const [horas, minutos] = hora.split(':').map(Number);
  return horas * 60 + minutos;
};

/** Minutos cubiertos por la unión de varias ventanas HH:MM (el fin anterior al inicio cruza la medianoche). */
export function minutosDeLaUnion(
  ventanas: readonly { horaInicio: string; horaFin: string }[],
): number {
  const franjas = ventanas
    .map(({ horaInicio, horaFin }) => {
      const inicio = aMinutos(horaInicio);
      let fin = aMinutos(horaFin);
      if (fin <= inicio) fin += MINUTOS_DIA;
      return { inicio, fin };
    })
    .sort((a, b) => a.inicio - b.inicio);
  let total = 0;
  let abierta: { inicio: number; fin: number } | null = null;
  for (const franja of franjas) {
    if (abierta && franja.inicio <= abierta.fin) {
      abierta.fin = Math.max(abierta.fin, franja.fin);
      continue;
    }
    if (abierta) total += abierta.fin - abierta.inicio;
    abierta = { ...franja };
  }
  return abierta ? total + abierta.fin - abierta.inicio : total;
}

/** Semanas de un periodo de `dias` días, con un mínimo de una: «Hoy» no multiplica por siete. */
export const semanasDelPeriodo = (dias: number): number =>
  Math.max(1, dias / 7);

const unDecimal = (valor: number): number => Math.round(valor * 10) / 10;

/** Operativos (registros) de cada persona. */
function operativosPorPersona(
  registros: readonly RegistroDelReporte[],
): Map<number, number> {
  const cuenta = new Map<number, number>();
  for (const registro of registros) {
    for (const persona of registro.personas) {
      cuenta.set(persona, (cuenta.get(persona) ?? 0) + 1);
    }
  }
  return cuenta;
}

const nivelDe = (
  operativos: number,
  semanas: number,
  umbrales: UmbralesCargaOperativos,
): NivelCarga => NIVEL[nivelPorOperativos(operativos / semanas, umbrales)];

/** Cuántas personas tienen carga alta y el promedio de operativos de quienes tienen alguno. */
function cifrasDelGrupo(
  cuenta: ReadonlyMap<number, number>,
  semanas: number,
  umbrales: UmbralesCargaOperativos,
): { con: number; promedio: number | null; altas: number } {
  const valores = [...cuenta.values()];
  return {
    con: valores.length,
    promedio:
      valores.length === 0
        ? null
        : unDecimal(valores.reduce((a, b) => a + b, 0) / valores.length),
    altas: valores.filter((n) => nivelDe(n, semanas, umbrales) === 'ALTA')
      .length,
  };
}

export function componerReportePersonal(entrada: {
  registros: readonly RegistroDelReporte[];
  registrosAnteriores: readonly RegistroDelReporte[];
  ventanas: readonly VentanaAsignada[];
  fichas: readonly FichaDelReporte[];
  dias: number;
  umbrales: UmbralesCargaOperativos;
}): ReportePersonal {
  const semanas = semanasDelPeriodo(entrada.dias);
  const cuenta = operativosPorPersona(entrada.registros);
  const cuentaAnterior = operativosPorPersona(entrada.registrosAnteriores);

  // Horas: por registro, la unión de las ventanas de la persona en sus códigos.
  const ventanasDe = new Map<number, VentanaAsignada[]>();
  for (const ventana of entrada.ventanas) {
    const lista = ventanasDe.get(ventana.operativoId) ?? [];
    lista.push(ventana);
    ventanasDe.set(ventana.operativoId, lista);
  }
  const minutos = new Map<number, number>();
  for (const registro of entrada.registros) {
    const suyas = registro.operativoIds.flatMap(
      (id) => ventanasDe.get(id) ?? [],
    );
    for (const persona of registro.personas) {
      const propias = suyas.filter((v) => v.funcionarioId === persona);
      minutos.set(
        persona,
        (minutos.get(persona) ?? 0) + minutosDeLaUnion(propias),
      );
    }
  }

  const porPersona = entrada.fichas
    .filter((ficha) => ficha.enMaestro || cuenta.has(ficha.id))
    .map((ficha) => {
      const operativos = cuenta.get(ficha.id) ?? 0;
      return {
        id: ficha.id,
        nombre: ficha.nombre,
        cargo: ficha.cargo,
        area: ficha.area,
        operativos,
        horas: unDecimal((minutos.get(ficha.id) ?? 0) / 60),
        promedioSemanal: unDecimal(operativos / semanas),
        nivelCarga: nivelDe(operativos, semanas, entrada.umbrales),
      };
    })
    .sort(
      (a, b) =>
        b.operativos - a.operativos ||
        b.horas - a.horas ||
        a.nombre.localeCompare(b.nombre, 'es'),
    );

  const actual = cifrasDelGrupo(cuenta, semanas, entrada.umbrales);
  const previo = cifrasDelGrupo(cuentaAnterior, semanas, entrada.umbrales);
  const maestro = entrada.fichas.filter((f) => f.enMaestro);

  return {
    indicadores: {
      conOperativos: { valor: actual.con, anterior: previo.con },
      enMaestro: { valor: maestro.length, anterior: null },
      promedioPorPersona: {
        valor: actual.promedio,
        anterior: previo.promedio,
      },
      cargaAlta: { valor: actual.altas, anterior: previo.altas },
      sinOperativos: {
        valor: maestro.filter((f) => !cuenta.has(f.id)).length,
        anterior: null,
      },
    },
    umbrales: entrada.umbrales,
    semanas: unDecimal(semanas),
    porPersona,
  };
}
