/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Reportes
 * Archivo: reportes-response.dto.ts
 * Responsabilidad: Fijar la forma pública de las respuestas de los reportes.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-09
 *
 * Toda respuesta lleva `alcance` (el chip «Alcance: …» y los formularios que el filtro puede
 * ofrecer), `periodo` y `filtros` tal como se aplicaron, y los datos del reporte. Contrato en
 * `docs/CONTRATO-reportes.md`.
 */

import type { ContextoReporte } from '../../application/reportes.service';
import type { ReporteOperativos } from '../../application/politicas/reporte-operativos';
import type { ReportePersonal } from '../../application/politicas/reporte-personal';
import type { ReporteTransporte } from '../../application/politicas/reporte-transporte';
import type { ReporteZonas } from '../../application/politicas/reporte-zonas';

export interface AlcanceResponseDto {
  todaLaAmc: boolean;
  texto: string;
  formularios: {
    id: number;
    numero: number;
    codigo: string;
    nombre: string;
    departamento: string | null;
  }[];
}

export interface ContextoResponseDto {
  alcance: AlcanceResponseDto;
  periodo: { desde: string; hasta: string; dias: number };
  filtros: {
    departamento: string | null;
    formularioId: number | null;
    zonaId: number | null;
  };
}

export type ReporteOperativosResponseDto = ContextoResponseDto &
  ReporteOperativos;
export type ReportePersonalResponseDto = ContextoResponseDto & ReportePersonal;
export type ReporteTransporteResponseDto = ContextoResponseDto &
  ReporteTransporte;
export type ReporteZonasResponseDto = ContextoResponseDto & ReporteZonas;

export function aContexto(contexto: ContextoReporte): ContextoResponseDto {
  return {
    alcance: {
      todaLaAmc: contexto.alcance.todaLaAmc,
      texto: contexto.alcance.texto,
      formularios: contexto.alcance.formularios.map((f) => ({ ...f })),
    },
    periodo: { ...contexto.periodo },
    filtros: {
      departamento: contexto.filtros.departamento ?? null,
      formularioId: contexto.filtros.formularioId ?? null,
      zonaId: contexto.filtros.zonaId ?? null,
    },
  };
}

/** El contexto más los datos del reporte, sin transformar: la forma ya es la pública. */
export function aReporte<T extends object>(
  resultado: ContextoReporte & { reporte: T },
): ContextoResponseDto & T {
  return { ...aContexto(resultado), ...resultado.reporte };
}
