/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Parámetros de política
 * Archivo: actualizar-parametros.dto.ts
 * Responsabilidad: Declarar el contrato del guardado de VARIOS parámetros a la vez.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-10-24
 *
 * Cada cambio es una clave y su valor nuevo, nada más: el tipo y el rango los fija el diseño,
 * como en `ActualizarParametroDto`. Todos se guardan o ninguno (`actualizarVarios`).
 */

import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsNotEmpty,
  IsString,
  MaxLength,
  ValidateNested,
} from 'class-validator';

export class CambioParametroDto {
  @MaxLength(60, {
    message: 'La clave del parámetro no puede superar los 60 caracteres.',
  })
  @IsString({ message: 'La clave del parámetro debe ser texto.' })
  @IsNotEmpty({ message: 'Indique la clave del parámetro.' })
  clave: string;

  @MaxLength(120, {
    message: 'El valor del parámetro no puede superar los 120 caracteres.',
  })
  @IsString({ message: 'El valor del parámetro debe ser texto.' })
  @IsNotEmpty({ message: 'Indique el nuevo valor del parámetro.' })
  valor: string;
}

export class ActualizarParametrosDto {
  @ValidateNested({ each: true })
  @Type(() => CambioParametroDto)
  @ArrayMaxSize(60, {
    message: 'No se pueden guardar más de 60 parámetros a la vez.',
  })
  @ArrayMinSize(1, { message: 'Indique al menos un parámetro por guardar.' })
  @IsArray({ message: 'Los cambios deben enviarse como una lista.' })
  cambios: CambioParametroDto[];
}
