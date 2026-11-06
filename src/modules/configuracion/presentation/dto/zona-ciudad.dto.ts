/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Zonas de la ciudad
 * Archivo: zona-ciudad.dto.ts
 * Responsabilidad: Validar el alta y la edición de una zona de la ciudad y dar forma a su respuesta.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-05
 *
 * El código y `esDmq` no viajan: el código se deriva del nombre y una zona nueva nunca es el DMQ.
 */

import {
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { SectorCiudad } from '@prisma/client';

import type { VistaZonaCiudad } from '../../application/zonas-ciudad.service';
import type { UsoDeZona } from '../../application/politicas/zona-ciudad';

const MENSAJE_SECTOR = 'El sector es Norte, Centro, Sur o Valle.';
const MENSAJE_ORDEN = 'El orden es un número entero de 1 a 999.';

export class CrearZonaCiudadDto {
  @MaxLength(90, {
    message: 'El nombre de la zona no puede superar los 90 caracteres.',
  })
  @MinLength(3, { message: 'El nombre de la zona es demasiado corto.' })
  @IsString({ message: 'El nombre de la zona debe ser texto.' })
  @IsNotEmpty({ message: 'Indique el nombre de la zona.' })
  nombre: string;

  @IsEnum(SectorCiudad, { message: MENSAJE_SECTOR })
  @IsNotEmpty({ message: 'Indique el sector de la ciudad de la zona.' })
  sector: SectorCiudad;

  @Max(999, { message: MENSAJE_ORDEN })
  @Min(1, { message: MENSAJE_ORDEN })
  @IsInt({ message: MENSAJE_ORDEN })
  @IsOptional()
  orden?: number;
}

export class ActualizarZonaCiudadDto {
  @MaxLength(90, {
    message: 'El nombre de la zona no puede superar los 90 caracteres.',
  })
  @MinLength(3, { message: 'El nombre de la zona es demasiado corto.' })
  @IsString({ message: 'El nombre de la zona debe ser texto.' })
  @IsOptional()
  nombre?: string;

  @IsEnum(SectorCiudad, { message: MENSAJE_SECTOR })
  @IsOptional()
  sector?: SectorCiudad;

  @Max(999, { message: MENSAJE_ORDEN })
  @Min(1, { message: MENSAJE_ORDEN })
  @IsInt({ message: MENSAJE_ORDEN })
  @IsOptional()
  orden?: number;
}

export interface ZonaCiudadResponseDto {
  id: number;
  codigo: string;
  nombre: string;
  sector: SectorCiudad | null;
  orden: number;
  esDmq: boolean;
  activo: boolean;
  uso: UsoDeZona;
  formulariosActivos: number[];
  paresSinTiempo: number;
  puedeDesactivar: boolean;
  motivoNoDesactivar: string | null;
  puedeEliminar: boolean;
  motivoNoEliminar: string | null;
}

export function aZonaCiudadResponse(
  vista: VistaZonaCiudad,
): ZonaCiudadResponseDto {
  const { zona } = vista;
  return {
    id: zona.id,
    codigo: zona.codigo,
    nombre: zona.nombre,
    sector: zona.sector,
    orden: zona.orden,
    esDmq: zona.esDmq,
    activo: zona.activo,
    uso: vista.uso,
    formulariosActivos: vista.formulariosActivos,
    paresSinTiempo: vista.paresSinTiempo,
    puedeDesactivar: vista.desactivar.permitido,
    motivoNoDesactivar: vista.desactivar.motivo,
    puedeEliminar: vista.eliminar.permitido,
    motivoNoEliminar: vista.eliminar.motivo,
  };
}
