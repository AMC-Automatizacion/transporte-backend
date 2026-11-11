/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Reportes
 * Archivo: reporte-operativos.ts
 * Responsabilidad: Componer el reporte de operativos a partir de las filas del periodo.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-09
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 * UN OPERATIVO ES UN REGISTRO, NO UN CÓDIGO.
 *
 * La patrulla 5/6 y el registro por zonas del 8 son UN operativo con varios códigos. Qué se agrupa
 * lo decide `esLoteDeRegistro` —la misma regla del cuadro, de la Matriz y de la DAF—, nunca el
 * número del formulario: el registro agrupado cuenta 1 en «operativos» y sus N en «códigos».
 *
 * EL DEPARTAMENTO ES EL QUE REGISTRÓ (decisión del 2026-11-09). El 4 · ECU tiene dos departamentos
 * que registran: contarlo por el dueño del formulario se lo atribuiría todo a uno. Se toma el rol
 * que creó el código más antiguo del registro —el código que aporta el DMIT en la patrulla no
 * cambia de dueño al registro—; si ese rol no es departamental (un adicional que dispuso la
 * Dirección), cuenta el dueño del formulario.
 * ═══════════════════════════════════════════════════════════════════════════════
 *
 * ES UNA FUNCIÓN PURA: recibe las filas ya leídas y no consulta nada.
 */

import { esLoteDeRegistro } from '../../../operativos/domain/registro-operativo';
import {
  pideVehiculoDaf,
  type TipoTransporteValor,
} from '../../../operativos/domain/tipo-transporte';
import {
  DEPARTAMENTOS,
  esDepartamento,
  type Departamento,
  type FormularioDelAlcance,
} from './alcance-reporte';

/** Un código (fila de `t_operativo`) del periodo, con lo que el reporte necesita. */
export interface FilaOperativo {
  id: number;
  fecha: string;
  formularioId: number;
  variosPorPersona: boolean;
  origenId: number | null;
  grupoRegistro: string;
  creadoPorRol: string;
  estadoTransporte: string;
  tipoTransporte: TipoTransporteValor;
  /** Los `func_id` asignados a este código. */
  personas: number[];
}

/** Un operativo (registro), ya agrupado. */
export interface RegistroDelReporte {
  fecha: string;
  formularioId: number;
  departamento: Departamento | null;
  codigos: number;
  adicional: boolean;
  pideVehiculo: boolean;
  /** La DAF lo marcó «Propios medios» (estado), aunque el tipo pida vehículo. */
  propiosMedios: boolean;
  tipoTransporte: TipoTransporteValor;
  asignado: boolean;
  personas: Set<number>;
  /** Los `oper_id` de sus códigos; el primero es el representante (el más antiguo). */
  operativoIds: number[];
}

/** Agrupa los códigos en registros (un operativo agrupado = 1). */
export function agruparEnRegistros(
  filas: readonly FilaOperativo[],
  formularios: ReadonlyMap<number, FormularioDelAlcance>,
): RegistroDelReporte[] {
  const grupos = new Map<string, FilaOperativo[]>();
  for (const fila of filas) {
    const clave = esLoteDeRegistro({
      origenId: fila.origenId,
      formulario: { variosPorPersona: fila.variosPorPersona },
    })
      ? `g:${fila.grupoRegistro}`
      : `o:${fila.id}`;
    const lista = grupos.get(clave) ?? [];
    lista.push(fila);
    grupos.set(clave, lista);
  }

  return [...grupos.values()].map((codigos) => {
    const primero = codigos.reduce((a, b) => (b.id < a.id ? b : a));
    return {
      fecha: primero.fecha,
      formularioId: primero.formularioId,
      departamento: esDepartamento(primero.creadoPorRol)
        ? primero.creadoPorRol
        : (formularios.get(primero.formularioId)?.departamento ?? null),
      codigos: codigos.length,
      adicional: primero.origenId !== null,
      pideVehiculo: pideVehiculoDaf(primero.tipoTransporte),
      propiosMedios: codigos.some(
        (c) => c.estadoTransporte === 'PROPIOS_MEDIOS',
      ),
      tipoTransporte: primero.tipoTransporte,
      // La DAF asigna al representante y `sincronizarOperativos` copia a todos: basta uno.
      asignado: codigos.some((c) => c.estadoTransporte === 'ASIGNADO'),
      personas: new Set(codigos.flatMap((c) => c.personas)),
      operativoIds: [
        primero.id,
        ...codigos.map((c) => c.id).filter((id) => id !== primero.id),
      ],
    };
  });
}

/**
 * Los registros del periodo, ya agrupados y, con `departamento`, solo los de ese departamento.
 * Común a los cuatro reportes: todos cuentan por registro.
 */
export function registrosDelPeriodo(
  filas: readonly FilaOperativo[],
  formularios: readonly FormularioDelAlcance[],
  departamento?: Departamento,
): RegistroDelReporte[] {
  const registros = agruparEnRegistros(
    filas,
    new Map(formularios.map((f) => [f.id, f])),
  );
  return departamento
    ? registros.filter((r) => r.departamento === departamento)
    : registros;
}

/** Un indicador con su valor del periodo anterior de igual largo. */
export interface Indicador {
  valor: number | null;
  anterior: number | null;
}

export interface IndicadoresOperativos {
  operativos: Indicador;
  codigos: Indicador;
  personas: Indicador;
  adicionales: Indicador;
  /** % de los que piden vehículo a la DAF que ya tienen conductor y placa; `null` si ninguno pide. */
  conTransportePct: Indicador;
}

type Cifras = Record<keyof IndicadoresOperativos, number | null>;

/** Porcentaje entero; `null` si no hay base. */
export const porcentaje = (parte: number, total: number): number | null =>
  total === 0 ? null : Math.round((parte / total) * 100);

function cifrasDe(registros: readonly RegistroDelReporte[]): Cifras {
  const piden = registros.filter((r) => r.pideVehiculo);
  return {
    operativos: registros.length,
    codigos: registros.reduce((suma, r) => suma + r.codigos, 0),
    personas: new Set(registros.flatMap((r) => [...r.personas])).size,
    adicionales: registros.filter((r) => r.adicional).length,
    conTransportePct: porcentaje(
      piden.filter((r) => r.asignado).length,
      piden.length,
    ),
  };
}

export interface FilaPorDia {
  fecha: string;
  porDepartamento: Record<Departamento, number>;
  total: number;
}

export interface FilaPorFormulario {
  formularioId: number;
  numero: number;
  codigo: string;
  nombre: string;
  departamento: Departamento | null;
  operativos: number;
  personas: number;
  adicionales: number;
  conTransportePct: number | null;
}

export interface ReporteOperativos {
  indicadores: IndicadoresOperativos;
  porDia: FilaPorDia[];
  porFormulario: FilaPorFormulario[];
}

const ceroPorDepartamento = (): Record<Departamento, number> =>
  Object.fromEntries(DEPARTAMENTOS.map((d) => [d, 0])) as Record<
    Departamento,
    number
  >;

/**
 * El reporte completo. `formulariosConsultados` son los del alcance tras los filtros, en orden; con
 * `departamento`, solo cuentan los registros de ese departamento.
 */
export function componerReporteOperativos(entrada: {
  filas: readonly FilaOperativo[];
  filasAnteriores: readonly FilaOperativo[];
  fechas: readonly string[];
  formulariosConsultados: readonly FormularioDelAlcance[];
  departamento?: Departamento;
}): ReporteOperativos {
  const registros = registrosDelPeriodo(
    entrada.filas,
    entrada.formulariosConsultados,
    entrada.departamento,
  );
  const anteriores = registrosDelPeriodo(
    entrada.filasAnteriores,
    entrada.formulariosConsultados,
    entrada.departamento,
  );

  const actual = cifrasDe(registros);
  const previo = cifrasDe(anteriores);
  const indicadores = Object.fromEntries(
    (Object.keys(actual) as (keyof Cifras)[]).map((clave) => [
      clave,
      { valor: actual[clave], anterior: previo[clave] },
    ]),
  ) as unknown as IndicadoresOperativos;

  const porFecha = new Map(
    entrada.fechas.map((fecha) => [fecha, ceroPorDepartamento()]),
  );
  for (const registro of registros) {
    const dia = porFecha.get(registro.fecha);
    if (dia && registro.departamento) dia[registro.departamento] += 1;
  }
  const porDia = [...porFecha.entries()].map(([fecha, porDepartamento]) => ({
    fecha,
    porDepartamento,
    total: registros.filter((r) => r.fecha === fecha).length,
  }));

  const porFormulario = entrada.formulariosConsultados
    .map((formulario) => {
      const suyos = registros.filter((r) => r.formularioId === formulario.id);
      const cifras = cifrasDe(suyos);
      return {
        formularioId: formulario.id,
        numero: formulario.numero,
        codigo: formulario.codigo,
        nombre: formulario.nombre,
        departamento: formulario.departamento,
        operativos: cifras.operativos ?? 0,
        personas: cifras.personas ?? 0,
        adicionales: cifras.adicionales ?? 0,
        conTransportePct: cifras.conTransportePct,
      };
    })
    // Con filtro de departamento, un formulario sin registros de ese departamento sobra.
    .filter((fila) => !entrada.departamento || fila.operativos > 0);

  return { indicadores, porDia, porFormulario };
}
