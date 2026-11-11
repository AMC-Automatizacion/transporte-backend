/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Reportes · generador
 * Archivo: generador-response.dto.ts
 * Responsabilidad: La forma con que salen la configuración, la estimación, las ejecuciones y las plantillas.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-10
 *
 * Nunca sale la ruta del archivo en disco ni los roles guardados: son del servidor.
 */

import type {
  EstadoEjecucionReporte,
  ReporteEjecucion,
  ReportePlantilla,
} from '@prisma/client';

import type { CentroDescargas } from '../../application/ejecuciones-reportes.service';
import {
  filtrosDe,
  nombreDeEjecucion,
} from '../../application/ejecuciones-reportes.service';
import type {
  FormatoExportacion,
  LimitesReportes,
} from '../../application/generador-reportes.service';
import {
  dePeriodoPrisma,
  type PeriodoPlantilla,
} from '../../application/plantillas-reportes.service';
import type {
  Alcance,
  TipoReporte,
} from '../../application/politicas/alcance-reporte';
import type { ColumnaCatalogo } from '../../application/politicas/catalogo-reporte';
import {
  deFormatoPrisma,
  deTipoPrisma,
} from '../../application/politicas/enumerados-reporte';

export interface ConfiguracionReportesResponseDto extends LimitesReportes {
  tipos: {
    tipo: TipoReporte;
    alcance: Alcance;
    columnas: ColumnaCatalogo[];
  }[];
}

export interface EstimacionResponseDto {
  filas: number;
  bytes: number;
  dias: number;
}

export interface EjecucionResponseDto {
  id: string;
  /** El nombre en el centro: el de la plantilla, o el reporte y su filtro principal. */
  titulo: string;
  plantillaId: number | null;
  tipo: TipoReporte;
  formato: FormatoExportacion;
  columnas: string[];
  periodo: { desde: string; hasta: string };
  filtros: {
    departamento: string | null;
    formularioId: number | null;
    zonaId: number | null;
  };
  alcance: string;
  estado: EstadoEjecucionReporte;
  progreso: number;
  motivoFallo: string | null;
  filas: number | null;
  tamanoBytes: number | null;
  solicitadoEn: string;
  terminadoEn: string | null;
  caducaEn: string | null;
  visto: boolean;
  nombreArchivo: string;
}

export interface CentroDescargasResponseDto {
  ejecuciones: EjecucionResponseDto[];
  conteo: Record<EstadoEjecucionReporte, number>;
  noVistos: number;
}

export interface PlantillaResponseDto {
  id: number;
  nombre: string;
  tipo: TipoReporte;
  periodo: PeriodoPlantilla;
  columnas: string[];
  formato: FormatoExportacion;
  filtros: {
    departamento: string | null;
    formularioId: number | null;
    zonaId: number | null;
  };
}

const iso = (fecha: Date | null): string | null =>
  fecha ? fecha.toISOString() : null;

export function aEjecucion(e: ReporteEjecucion): EjecucionResponseDto {
  const filtros = filtrosDe(e);
  return {
    id: e.id,
    titulo: e.titulo,
    plantillaId: e.plantillaId,
    tipo: deTipoPrisma(e.tipo),
    formato: deFormatoPrisma(e.formato),
    columnas: e.columnas,
    periodo: { desde: filtros.desde, hasta: filtros.hasta },
    filtros: {
      departamento: filtros.departamento ?? null,
      formularioId: filtros.formularioId ?? null,
      zonaId: filtros.zonaId ?? null,
    },
    alcance: e.alcanceTexto,
    estado: e.estado,
    progreso: e.progreso,
    motivoFallo: e.motivoFallo,
    filas: e.filas,
    tamanoBytes: e.tamanoBytes,
    solicitadoEn: e.solicitadoEn.toISOString(),
    terminadoEn: iso(e.terminadoEn),
    caducaEn: iso(e.caducaEn),
    visto: e.vistoEn !== null,
    nombreArchivo: nombreDeEjecucion(e),
  };
}

export const aCentro = (
  centro: CentroDescargas,
): CentroDescargasResponseDto => ({
  ejecuciones: centro.ejecuciones.map(aEjecucion),
  conteo: centro.conteo,
  noVistos: centro.noVistos,
});

export function aPlantilla(p: ReportePlantilla): PlantillaResponseDto {
  const filtros = p.filtros as PlantillaResponseDto['filtros'];
  return {
    id: p.id,
    nombre: p.nombre,
    tipo: deTipoPrisma(p.tipo),
    periodo: dePeriodoPrisma(p.periodo),
    columnas: p.columnas,
    formato: deFormatoPrisma(p.formato),
    filtros: {
      departamento: filtros.departamento ?? null,
      formularioId: filtros.formularioId ?? null,
      zonaId: filtros.zonaId ?? null,
    },
  };
}
