/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Jornada laboral
 * Archivo: jornada-laboral.dto.ts
 * Responsabilidad: Validar la entrada del catálogo de jornadas laborales y dar forma a su respuesta.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-10-23
 *
 * La forma se valida aquí; las reglas que cruzan campos (la ventana entera o ninguna, inicio
 * distinto de fin, el nombre libre) las repite el servicio, que no confía en quién lo llama.
 */

import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
} from 'class-validator';

import type { JornadaConUso } from '../../infrastructure/jornadas-laborales.repository';

const PATRON_HORA = /^([01]\d|2[0-3]):(00|30)$/;
const MENSAJE_HORA =
  'Las horas se escriben HH:MM, en punto o y media (por ejemplo 08:00).';

/** Alta y edición: la jornada completa. */
export class GuardarJornadaLaboralDto {
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @MaxLength(80, {
    message: 'El nombre de la jornada no supera los 80 caracteres.',
  })
  @MinLength(3, {
    message: 'El nombre de la jornada tiene al menos 3 caracteres.',
  })
  @IsString({ message: 'Indique el nombre de la jornada.' })
  nombre: string;

  /** 1 = lunes … 7 = domingo. */
  @ArrayUnique({ message: 'Un día no se repite en la jornada.' })
  @Max(7, { each: true, message: 'Los días van del 1 (lunes) al 7 (domingo).' })
  @Min(1, { each: true, message: 'Los días van del 1 (lunes) al 7 (domingo).' })
  @IsInt({ each: true, message: 'Los días van del 1 (lunes) al 7 (domingo).' })
  @ArrayMaxSize(7, { message: 'Una semana tiene siete días.' })
  @ArrayMinSize(1, { message: 'Elija al menos un día de la semana.' })
  @IsArray({ message: 'Los días se indican como una lista.' })
  dias: number[];

  /** Sin las dos horas, la jornada no tiene horario (cualquier hora de sus días). */
  @Matches(PATRON_HORA, { message: MENSAJE_HORA })
  @ValidateIf(
    (_o, valor) => valor !== null && valor !== undefined && valor !== '',
  )
  @IsOptional()
  horaInicio?: string | null;

  @Matches(PATRON_HORA, { message: MENSAJE_HORA })
  @ValidateIf(
    (_o, valor) => valor !== null && valor !== undefined && valor !== '',
  )
  @IsOptional()
  horaFin?: string | null;
}

/** Activar o desactivar. */
export class CambiarActivoJornadaDto {
  @IsBoolean({ message: 'Indique si la jornada queda activa.' })
  activo: boolean;
}

/** Una jornada como la ve la pantalla. */
export interface JornadaLaboralResponseDto {
  id: number;
  nombre: string;
  dias: number[];
  horaInicio: string | null;
  horaFin: string | null;
  activo: boolean;
  /** Cuántas fichas de personal y cuántos conductores la tienen asignada. */
  funcionarios: number;
  conductores: number;
}

export const aJornadaLaboralResponse = (
  jornada: JornadaConUso,
): JornadaLaboralResponseDto => ({
  id: jornada.id,
  nombre: jornada.nombre,
  dias: jornada.dias,
  horaInicio: jornada.horaInicio,
  horaFin: jornada.horaFin,
  activo: jornada.activo,
  funcionarios: jornada._count.funcionarios,
  conductores: jornada._count.conductores,
});
