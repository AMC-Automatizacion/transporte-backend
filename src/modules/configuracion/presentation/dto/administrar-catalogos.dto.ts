/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Formularios y catálogos
 * Archivo: administrar-catalogos.dto.ts
 * Responsabilidad: Declarar los contratos de administración de los tres catálogos.
 * Desarrollador: Steven Matute
 * Fecha: 2026-08-05
 *
 * ORDEN DE LOS DECORADORES. class-validator informa las restricciones en orden inverso
 * al de declaración y el filtro muestra la primera como `mensaje`. El mensaje que debe
 * leer el administrador se declara EL ÚLTIMO. Verificado en M-06 y comprobado aquí en
 * los casos 10 y 11 de M07_FORMULARIOS_CATALOGOS.md §7.
 *
 * NO HAY DTO PARA DAR DE BAJA. La baja es un `DELETE` sin cuerpo: lo único que se
 * necesita saber es cuál. Ver RF-058.
 */

import {
  ArrayNotEmpty,
  IsArray,
  IsBoolean,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsPositive,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';

/** RF-051 a RF-053. Formularios a los que se delimita el valor desde su creación. */
class ConDelimitacion {
  @IsOptional()
  @IsInt({
    each: true,
    message: 'Los formularios se indican por su identificador.',
  })
  @ArrayNotEmpty({
    message: 'Si envía la lista de formularios, no puede ir vacía.',
  })
  @IsArray({ message: 'Los formularios se envían como lista.' })
  formularioIds?: number[];
}

export class CrearPuntoDto extends ConDelimitacion {
  @MaxLength(200, {
    message: 'El nombre del punto no puede superar los 200 caracteres.',
  })
  @MinLength(3, { message: 'El nombre del punto es demasiado corto.' })
  @IsString({ message: 'El nombre del punto debe ser texto.' })
  @IsNotEmpty({ message: 'Indique el nombre del punto de encuentro.' })
  nombre: string;

  @IsPositive({ message: 'La zonal se indica por su identificador.' })
  @IsInt({ message: 'La zonal se indica por su identificador.' })
  @IsNotEmpty({ message: 'Indique a qué zonal pertenece el punto.' })
  zonalId: number;
}

export class ActualizarPuntoDto {
  @MaxLength(200, {
    message: 'El nombre del punto no puede superar los 200 caracteres.',
  })
  @MinLength(3, { message: 'El nombre del punto es demasiado corto.' })
  @IsString({ message: 'El nombre del punto debe ser texto.' })
  @IsOptional()
  nombre?: string;

  @IsPositive({ message: 'La zonal se indica por su identificador.' })
  @IsInt({ message: 'La zonal se indica por su identificador.' })
  @IsOptional()
  zonalId?: number;

  @IsBoolean({ message: 'El estado del punto es verdadero o falso.' })
  @IsOptional()
  activo?: boolean;
}

export class CrearTipoControlDto extends ConDelimitacion {
  @MaxLength(200, {
    message:
      'El nombre del tipo de control no puede superar los 200 caracteres.',
  })
  @MinLength(3, {
    message: 'El nombre del tipo de control es demasiado corto.',
  })
  @IsString({ message: 'El nombre del tipo de control debe ser texto.' })
  @IsNotEmpty({ message: 'Indique el nombre del tipo de control.' })
  nombre: string;
}

export class ActualizarTipoControlDto {
  @MaxLength(200, {
    message:
      'El nombre del tipo de control no puede superar los 200 caracteres.',
  })
  @MinLength(3, {
    message: 'El nombre del tipo de control es demasiado corto.',
  })
  @IsString({ message: 'El nombre del tipo de control debe ser texto.' })
  @IsOptional()
  nombre?: string;

  @IsBoolean({ message: 'El estado del tipo de control es verdadero o falso.' })
  @IsOptional()
  activo?: boolean;
}

export class CrearInstitucionDto extends ConDelimitacion {
  @MaxLength(40, { message: 'La sigla no puede superar los 40 caracteres.' })
  @MinLength(2, { message: 'La sigla es demasiado corta.' })
  @IsString({ message: 'La sigla debe ser texto.' })
  @IsNotEmpty({ message: 'Indique la sigla de la institución.' })
  sigla: string;

  @MaxLength(200, {
    message: 'La denominación no puede superar los 200 caracteres.',
  })
  @MinLength(3, { message: 'La denominación es demasiado corta.' })
  @IsString({ message: 'La denominación debe ser texto.' })
  @IsNotEmpty({
    message: 'Indique la denominación completa de la institución.',
  })
  nombre: string;
}

export class ActualizarInstitucionDto {
  @MaxLength(40, { message: 'La sigla no puede superar los 40 caracteres.' })
  @MinLength(2, { message: 'La sigla es demasiado corta.' })
  @IsString({ message: 'La sigla debe ser texto.' })
  @IsOptional()
  sigla?: string;

  @MaxLength(200, {
    message: 'La denominación no puede superar los 200 caracteres.',
  })
  @MinLength(3, { message: 'La denominación es demasiado corta.' })
  @IsString({ message: 'La denominación debe ser texto.' })
  @IsOptional()
  nombre?: string;

  @IsBoolean({ message: 'El estado de la institución es verdadero o falso.' })
  @IsOptional()
  activo?: boolean;
}
