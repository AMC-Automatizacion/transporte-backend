/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Órdenes de servicio
 * Archivo: guardar-plantilla.dto.ts
 * Responsabilidad: Validar los apartados de la plantilla que la Dirección guarda.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-09-15
 */

import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsString,
  MaxLength,
  ValidateNested,
} from 'class-validator';

export class ApartadoDto {
  @IsString() @MaxLength(60) id!: string;
  @IsString() @MaxLength(200) titulo!: string;
  @IsIn(['texto', 'lista', 'campos', 'operativos']) tipo!: string;
  @IsString() @MaxLength(8000) contenido!: string;
}

export class GuardarPlantillaDto {
  @IsArray()
  @ArrayMaxSize(30)
  @ValidateNested({ each: true })
  @Type(() => ApartadoDto)
  apartados!: ApartadoDto[];
}
