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
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsPositive,
  IsString,
  MaxLength,
  ValidateNested,
} from 'class-validator';

/**
 * Una alerta del panel «Estado de la jornada» incluida al devolver (2026-12-09): su tipo
 * («sin-personal», «aporte-faltante»…) y los operativos que afecta, por su identificador corto.
 */
export class AlertaDevolucionDto {
  @IsString({ message: 'El tipo de la alerta debe ser texto.' })
  @IsNotEmpty({ message: 'El tipo de la alerta no puede ir vacío.' })
  @MaxLength(40, {
    message: 'El tipo de la alerta admite hasta 40 caracteres.',
  })
  tipo: string;

  @IsArray({ message: 'Los operativos de la alerta deben ser una lista.' })
  @ArrayMaxSize(300, { message: 'Demasiados operativos en una alerta.' })
  @IsString({
    each: true,
    message: 'Los operativos de la alerta no son válidos.',
  })
  @MaxLength(60, {
    each: true,
    message: 'Los operativos de la alerta no son válidos.',
  })
  operativos: string[];
}

export class AccionAprobacionDto {
  @IsEnum(RolDepartamental, { message: 'El departamento no es válido.' })
  departamento: RolDepartamental;

  @IsOptional()
  @IsString({ message: 'El comentario debe ser texto.' })
  @MaxLength(2000, { message: 'El comentario admite hasta 2000 caracteres.' })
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

  /**
   * DEVOLVER CON OBSERVACIONES (2026-12-09): las alertas del panel que el Aprobador marcó. Se
   * guardan con la observación general para que el departamento las vea marcadas. Solo cuentan al
   * devolver; en las demás acciones se ignoran.
   */
  @IsOptional()
  @IsArray({ message: 'Las alertas deben ser una lista.' })
  @ArrayMaxSize(20, { message: 'Demasiadas alertas.' })
  @ValidateNested({ each: true })
  @Type(() => AlertaDevolucionDto)
  alertas?: AlertaDevolucionDto[];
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
