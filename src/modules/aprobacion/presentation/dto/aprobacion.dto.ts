/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Aprobación de la Jornada del Día
 * Archivo: aprobacion.dto.ts
 * Responsabilidad: Validar los pedidos de la aprobación: acción, observación por operativo.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-12
 *
 * El departamento viaja en el cuerpo, pero NO decide nada por sí solo: el servicio comprueba que
 * quien pide tenga el rol de ese departamento (o sea su Aprobador). Mandar otro es un 403.
 */

import { RolDepartamental } from '@prisma/client';
import {
  ArrayMaxSize,
  IsArray,
  IsEnum,
  IsInt,
  IsOptional,
  IsPositive,
  IsString,
  MaxLength,
} from 'class-validator';

export class AccionAprobacionDto {
  @IsEnum(RolDepartamental, { message: 'El departamento no es válido.' })
  departamento: RolDepartamental;

  @IsOptional()
  @IsString({ message: 'El comentario debe ser texto.' })
  @MaxLength(1000, { message: 'El comentario admite hasta 1000 caracteres.' })
  comentario?: string;

  /**
   * APROBACIÓN POR PERSONA (2026-11-19): las asignaciones que el Aprobador vio en el modal al
   * aprobar o devolver su parte. Una de otro departamento es 403; si no coincide con la parte
   * actual (alguien la editó mientras tanto), 409 `PARTE_CAMBIO`. Sin ella, la parte entera.
   */
  @IsOptional()
  @IsArray({ message: 'Las asignaciones deben ser una lista.' })
  @ArrayMaxSize(2000, { message: 'Demasiadas asignaciones.' })
  @IsInt({ each: true, message: 'Las asignaciones no son válidas.' })
  @IsPositive({ each: true, message: 'Las asignaciones no son válidas.' })
  asignacionIds?: number[];
}

export class ObservacionOperativoDto {
  @IsEnum(RolDepartamental, { message: 'El departamento no es válido.' })
  departamento: RolDepartamental;

  @IsPositive({ message: 'El operativo no es válido.' })
  @IsInt({ message: 'El operativo no es válido.' })
  operativoId: number;

  /** La persona observada, en un operativo compartido (2026-11-19): de otro departamento, 403. */
  @IsOptional()
  @IsPositive({ message: 'La persona no es válida.' })
  @IsInt({ message: 'La persona no es válida.' })
  funcionarioId?: number;

  @IsString({ message: 'Escriba la observación sobre el operativo.' })
  @MaxLength(1000, { message: 'La observación admite hasta 1000 caracteres.' })
  texto: string;
}
