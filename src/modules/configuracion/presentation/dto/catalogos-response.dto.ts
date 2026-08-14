/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Formularios y catálogos
 * Archivo: catalogos-response.dto.ts
 * Responsabilidad: Componer las respuestas de zonales, puntos, tipos e instituciones.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-08-05
 *
 * `capturaLibrePunto` y `capturaLibreTipo` son RN-20: indican qué CATÁLOGO del
 * formulario ofrece la opción ADICIONALES con captura de texto libre. Van aquí y no
 * dentro de cada catálogo porque ADICIONALES no es una fila, sino una opción.
 *
 * Eran una sola bandera hasta el 2026-08-11, y la interfaz la aplicaba a los dos
 * desplegables: ofrecía captura libre del punto de encuentro, que el insumo aprobado no
 * contempla en ninguno de los nueve formularios.
 */

import type {
  Institucion,
  PuntoEncuentro,
  TipoControl,
  Zonal,
} from '@prisma/client';

import type { CatalogosDeFormulario } from '../../application/catalogos.service';
import type { PuntoConZonal } from '../../infrastructure/catalogos.repository';

export interface ZonalResponseDto {
  id: number;
  codigo: string;
  nombre: string;
  esDmq: boolean;
}

export interface PuntoResponseDto {
  id: number;
  nombre: string;
  zonalId: number;
  zonalNombre?: string;
}

export interface TipoControlResponseDto {
  id: number;
  nombre: string;
}

export interface InstitucionResponseDto {
  id: number;
  sigla: string;
  nombre: string;
}

export interface CatalogosFormularioResponseDto {
  zonales: ZonalResponseDto[];
  puntos: PuntoResponseDto[];
  tiposControl: TipoControlResponseDto[];
  instituciones: InstitucionResponseDto[];
  capturaLibrePunto: boolean;
  capturaLibreTipo: boolean;
}

export function aZonalResponse(zonal: Zonal): ZonalResponseDto {
  return {
    id: zonal.id,
    codigo: zonal.codigo,
    nombre: zonal.nombre,
    esDmq: zonal.esDmq,
  };
}

export function aPuntoResponse(punto: PuntoEncuentro): PuntoResponseDto {
  return { id: punto.id, nombre: punto.nombre, zonalId: punto.zonalId };
}

export function aPuntoConZonalResponse(punto: PuntoConZonal): PuntoResponseDto {
  return { ...aPuntoResponse(punto), zonalNombre: punto.zonal.nombre };
}

export function aTipoControlResponse(
  tipo: TipoControl,
): TipoControlResponseDto {
  return { id: tipo.id, nombre: tipo.nombre };
}

export function aInstitucionResponse(
  institucion: Institucion,
): InstitucionResponseDto {
  return {
    id: institucion.id,
    sigla: institucion.sigla,
    nombre: institucion.nombre,
  };
}

export function aCatalogosResponse(
  catalogos: CatalogosDeFormulario,
): CatalogosFormularioResponseDto {
  return {
    zonales: catalogos.zonales.map(aZonalResponse),
    puntos: catalogos.puntos.map(aPuntoConZonalResponse),
    tiposControl: catalogos.tiposControl.map(aTipoControlResponse),
    instituciones: catalogos.instituciones.map(aInstitucionResponse),
    capturaLibrePunto: catalogos.capturaLibrePunto,
    capturaLibreTipo: catalogos.capturaLibreTipo,
  };
}
