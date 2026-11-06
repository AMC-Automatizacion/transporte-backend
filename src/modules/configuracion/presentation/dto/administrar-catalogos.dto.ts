/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Formularios y catálogos
 * Archivo: administrar-catalogos.dto.ts
 * Responsabilidad: Declarar los contratos de administración de los cuatro catálogos.
 * Desarrollador: Jose Sosa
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
  ArrayMaxSize,
  ArrayNotEmpty,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsDefined,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsPositive,
  IsString,
  MaxLength,
  MinLength,
  ValidateIf,
} from 'class-validator';

// EL FORMULARIO VA EN LA RUTA, NO EN EL CUERPO (2026-10-13): `/administracion/catalogos/:codigo/…`.
// Cada valor se crea en el formulario de la ruta y queda fijo en él. No hay formularios
// adicionales: nada se copia ni se vincula entre formularios.
export class CrearPuntoDto {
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

/** Cuántas zonas se agregan en una sola vez, como máximo. */
export const MAX_ZONAS_POR_LOTE = 50;

/**
 * La zonal es DEL FORMULARIO desde el 2026-10-13 (`t_zonal_formulario`): una zona de la ciudad
 * AGREGADA a él. Desde el 2026-11-05 no tiene nombre propio —el nombre es el de «Zonas de la
 * ciudad»— y se agregan varias en una sola vez (`zonaIds`). `zonaId` suelto sigue valiendo por
 * compatibilidad, como un lote de una; si llegan los dos, manda `zonaIds`. `nombre` ya no se acepta.
 */
export class AgregarZonalesDto {
  @IsPositive({
    each: true,
    message: 'Cada zona de la ciudad se indica por su identificador.',
  })
  @IsInt({
    each: true,
    message: 'Cada zona de la ciudad se indica por su identificador.',
  })
  @ArrayUnique({ message: 'Una zona se repite en la lista.' })
  @ArrayMaxSize(MAX_ZONAS_POR_LOTE, {
    message: `Agregue como máximo ${MAX_ZONAS_POR_LOTE} zonas a la vez.`,
  })
  @ArrayNotEmpty({ message: 'Elija al menos una zona para agregar.' })
  @IsArray({ message: 'Las zonas se indican como una lista.' })
  @ValidateIf((dto: AgregarZonalesDto) => dto.zonaId === undefined)
  zonaIds?: number[];

  @IsPositive({
    message: 'La zona de la ciudad se indica por su identificador.',
  })
  @IsInt({ message: 'La zona de la ciudad se indica por su identificador.' })
  @IsOptional()
  zonaId?: number;
}

/**
 * Solo el estado de la zonal EN ESTE FORMULARIO. El nombre se cambia en «Zonas de la ciudad»; la
 * zona queda fija, porque la llevan sus puntos y los operativos.
 */
export class ActualizarZonalDto {
  @IsBoolean({ message: 'El estado de la zonal es verdadero o falso.' })
  @IsDefined({ message: 'Indique si la zonal queda activa o desactivada.' })
  activo: boolean;
}

export class CrearTipoControlDto {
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

export class CrearInstitucionDto {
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
