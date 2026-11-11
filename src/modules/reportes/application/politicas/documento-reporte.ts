/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Reportes · exportaciones
 * Archivo: documento-reporte.ts
 * Responsabilidad: Llevar cualquier reporte a una forma única de documento (encabezado, indicadores
 *                  y la tabla elegida) que el PDF, el Excel y el CSV imprimen igual.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-09
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 * UN DOCUMENTO, TRES FORMATOS. Desde el generador (2026-11-10) el documento lleva UNA tabla: la
 * principal del reporte (`tabla-principal.ts`) con las columnas que eligió quien exporta y en su
 * orden (`catalogo-reporte.ts`). Aquí se arman el encabezado y los indicadores; los exportadores
 * solo dibujan, así los tres formatos no se desfasan.
 *
 * EL ENCABEZADO DICE QUÉ SE CONSULTÓ: periodo, alcance (el mismo texto del chip) y filtros. Un PDF
 * reenviado sin ese contexto se leería como «toda la AMC» cuando era un departamento.
 *
 * DATOS PERSONALES: el de personal lleva nombre, cargo y área. Nunca cédula, teléfono ni correo.
 * ═══════════════════════════════════════════════════════════════════════════════
 *
 * ES PURA: la hora de generación llega como texto.
 */

import type { ContextoReporte } from '../reportes.service';
import type { Departamento, TipoReporte } from './alcance-reporte';
import type { ColumnaCatalogo } from './catalogo-reporte';
import type { Indicador, ReporteOperativos } from './reporte-operativos';
import type { ReportePersonal } from './reporte-personal';
import type { ReporteTransporte } from './reporte-transporte';
import type { ReporteZonas } from './reporte-zonas';

export interface ColumnaDocumento {
  titulo: string;
  /** Números: alineados a la derecha. */
  numerica?: boolean;
  /** Ancho relativo (1 por omisión). */
  peso?: number;
}

export interface TablaDocumento {
  titulo: string;
  columnas: ColumnaDocumento[];
  filas: (string | number)[][];
  /** Lo que se dice si no tiene filas. */
  vacia: string;
}

export interface DocumentoReporte {
  tipo: TipoReporte;
  titulo: string;
  encabezado: { rotulo: string; valor: string }[];
  indicadores: { titulo: string; valor: string; detalle: string | null }[];
  tabla: TablaDocumento;
}

export const TITULO_REPORTE: Record<TipoReporte, string> = {
  operativos: 'Reporte de operativos',
  personal: 'Reporte de personal y carga',
  transporte: 'Reporte de transporte',
  zonas: 'Reporte de zonas',
};

export const NOMBRE_DEPARTAMENTO: Record<Departamento, string> = {
  DMIP_OPERATIVOS: 'DMIP Operativos',
  DMIP_INSPECCIONES: 'DMIP Inspecciones',
  DMIT_INSTRUCTOR: 'DMIT Instrucción',
};

/** Los mismos nombres que `NOMBRE_AREA` del frontend (`utils/personal.util.ts`). */
export const NOMBRE_AREA: Record<string, string> = {
  GENERAL: 'Inspector General - DMIP',
  TECNICO: 'Inspector Técnico - DMIP',
  INSTRUCCION: 'Personal de Instrucción',
  OPERATIVOS: 'Unidad de Operativos',
};

/** «2026-11-09» → «09/11/2026». */
export const fechaCorta = (fecha: string): string =>
  `${fecha.slice(8, 10)}/${fecha.slice(5, 7)}/${fecha.slice(0, 4)}`;

const decimal = (valor: number): string =>
  valor.toLocaleString('es-EC', { maximumFractionDigits: 1 });

const pct = (valor: number | null): string =>
  valor === null ? '—' : `${valor} %`;

/** «+12 % frente al periodo anterior», «Igual que el periodo anterior» o `null` sin base. */
export function variacion(
  indicador: Indicador,
  enPuntos = false,
): string | null {
  const { valor, anterior } = indicador;
  if (valor === null || anterior === null) return null;
  const diferencia = enPuntos
    ? valor - anterior
    : anterior === 0
      ? null
      : Math.round(((valor - anterior) / anterior) * 100);
  if (diferencia === null)
    return valor === 0 ? 'Igual que el periodo anterior' : null;
  if (diferencia === 0) return 'Igual que el periodo anterior';
  const signo = diferencia > 0 ? '+' : '−';
  return `${signo}${Math.abs(diferencia)}${enPuntos ? ' puntos' : ' %'} frente al periodo anterior`;
}

const plural = (n: number, uno: string, varios: string) =>
  `${n} ${n === 1 ? uno : varios}`;

/** El encabezado común: periodo, alcance, filtros y cuándo se generó. */
function encabezadoDe(
  contexto: ContextoReporte,
  zona: string | null,
  generadoEn: string,
): DocumentoReporte['encabezado'] {
  const { periodo, alcance, filtros } = contexto;
  const aplicados: string[] = [];
  if (filtros.departamento) {
    aplicados.push(
      `Departamento: ${NOMBRE_DEPARTAMENTO[filtros.departamento]}`,
    );
  }
  if (filtros.formularioId !== undefined) {
    const formulario = alcance.formularios.find(
      (f) => f.id === filtros.formularioId,
    );
    aplicados.push(
      `Formulario: ${formulario ? `${formulario.numero} · ${formulario.codigo}` : filtros.formularioId}`,
    );
  }
  if (filtros.zonaId !== undefined) {
    aplicados.push(`Zonal: ${zona ?? `zona ${filtros.zonaId}`}`);
  }
  return [
    {
      rotulo: 'Periodo',
      valor:
        periodo.desde === periodo.hasta
          ? fechaCorta(periodo.desde)
          : `${fechaCorta(periodo.desde)} al ${fechaCorta(periodo.hasta)} (${plural(periodo.dias, 'día', 'días')})`,
    },
    { rotulo: 'Alcance', valor: alcance.texto },
    {
      rotulo: 'Filtros',
      valor: aplicados.length ? aplicados.join(' · ') : 'Ninguno',
    },
    { rotulo: 'Generado', valor: generadoEn },
  ];
}

const numero = (indicador: Indicador): string =>
  indicador.valor === null ? '—' : decimal(indicador.valor);

function deOperativos(
  r: ReporteOperativos,
): Pick<DocumentoReporte, 'indicadores'> {
  const i = r.indicadores;
  return {
    indicadores: [
      {
        titulo: 'Operativos',
        valor: numero(i.operativos),
        detalle: variacion(i.operativos),
      },
      {
        titulo: 'Códigos',
        valor: numero(i.codigos),
        detalle: plural(i.adicionales.valor ?? 0, 'adicional', 'adicionales'),
      },
      {
        titulo: 'Personas distintas',
        valor: numero(i.personas),
        detalle: variacion(i.personas),
      },
      {
        titulo: 'Con transporte asignado',
        valor: pct(i.conTransportePct.valor),
        detalle:
          i.conTransportePct.valor === null
            ? 'Ninguno pidió vehículo a la DAF'
            : variacion(i.conTransportePct, true),
      },
    ],
  };
}

function dePersonal(r: ReportePersonal): Pick<DocumentoReporte, 'indicadores'> {
  const i = r.indicadores;
  return {
    indicadores: [
      {
        titulo: 'Con operativos',
        valor: `${numero(i.conOperativos)} de ${numero(i.enMaestro)}`,
        detalle: 'personas del maestro',
      },
      {
        titulo: 'Promedio por persona',
        valor: numero(i.promedioPorPersona),
        detalle: variacion(i.promedioPorPersona),
      },
      {
        titulo: 'Con carga alta',
        valor: numero(i.cargaAlta),
        detalle: `${decimal(r.umbrales.alta)} o más operativos por semana`,
      },
      {
        titulo: 'Sin operativos',
        valor: numero(i.sinOperativos),
        detalle: 'en el maestro',
      },
    ],
  };
}

function deTransporte(
  r: ReporteTransporte,
): Pick<DocumentoReporte, 'indicadores'> {
  const i = r.indicadores;
  return {
    indicadores: [
      {
        titulo: 'Solicitudes',
        valor: numero(i.solicitudes),
        detalle: variacion(i.solicitudes),
      },
      {
        titulo: 'Asignadas',
        valor: numero(i.asignadas),
        detalle: variacion(i.asignadas),
      },
      {
        titulo: 'Pendientes',
        valor: numero(i.pendientes),
        detalle: variacion(i.pendientes),
      },
      {
        titulo: 'Sin vehículo de la DAF',
        valor: numero(i.sinVehiculoDaf),
        detalle: `${r.propiosMedios} propios medios · ${r.otraInstitucion} otra institución`,
      },
    ],
  };
}

function deZonas(r: ReporteZonas): Pick<DocumentoReporte, 'indicadores'> {
  const i = r.indicadores;
  return {
    indicadores: [
      {
        titulo: 'Operativos',
        valor: numero(i.operativos),
        detalle: `${r.sinZonal} sin zonal`,
      },
      {
        titulo: 'Zonas atendidas',
        valor: numero(i.zonasAtendidas),
        detalle: null,
      },
      {
        titulo: 'Zonas sin operativos',
        valor: numero(i.zonasSinOperativos),
        detalle: null,
      },
      {
        titulo: 'En varias zonas',
        valor: numero(i.variasZonas),
        detalle: 'cuentan en cada zona que atienden',
      },
    ],
  };
}

export type ReporteDeTipo = {
  operativos: ReporteOperativos;
  personal: ReportePersonal;
  transporte: ReporteTransporte;
  zonas: ReporteZonas;
};

/** El título de la tabla principal de cada reporte. */
const TITULO_TABLA: Record<TipoReporte, string> = {
  operativos: 'Operativos del periodo',
  personal: 'Carga por persona',
  transporte: 'Uso por vehículo',
  zonas: 'Operativos por zonal',
};

/** Lo que dice la tabla sin filas. */
const TABLA_VACIA: Record<TipoReporte, string> = {
  operativos: 'No hay operativos en este periodo.',
  personal: 'No hay personal en este periodo.',
  transporte: 'Ningún vehículo hizo traslados en este periodo.',
  zonas: 'No hay zonales activas.',
};

/** El documento de un reporte ya compuesto, con su tabla principal ya proyectada. */
export function documentoDe<T extends TipoReporte>(
  tipo: T,
  resultado: ContextoReporte & { reporte: ReporteDeTipo[T] },
  tabla: {
    columnas: readonly ColumnaCatalogo[];
    filas: (string | number)[][];
  },
  extras: { zona: string | null; generadoEn: string },
): DocumentoReporte {
  const cuerpo = {
    operativos: () => deOperativos(resultado.reporte as ReporteOperativos),
    personal: () => dePersonal(resultado.reporte as ReportePersonal),
    transporte: () => deTransporte(resultado.reporte as ReporteTransporte),
    zonas: () => deZonas(resultado.reporte as ReporteZonas),
  }[tipo]();
  return {
    tipo,
    titulo: TITULO_REPORTE[tipo],
    encabezado: encabezadoDe(resultado, extras.zona, extras.generadoEn),
    ...cuerpo,
    tabla: {
      titulo: TITULO_TABLA[tipo],
      columnas: [...tabla.columnas],
      filas: tabla.filas,
      vacia: TABLA_VACIA[tipo],
    },
  };
}

/** «reporte-operativos-2026-11-01-al-2026-11-30.pdf». */
export const nombreDeArchivo = (
  tipo: TipoReporte,
  periodo: { desde: string; hasta: string },
  extension: 'pdf' | 'xlsx' | 'csv',
): string =>
  `reporte-${tipo}-${periodo.desde}${periodo.hasta === periodo.desde ? '' : `-al-${periodo.hasta}`}.${extension}`;
