/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Formularios y catálogos
 * Archivo: configuracion-id-operativo.dto.ts
 * Responsabilidad: Validar la configuración del Id Operativo que guarda el administrador.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-18
 *
 * `PUT /administracion/formularios/:codigo/id-operativo`. El DTO valida la FORMA; las reglas que
 * dependen de la base (códigos de otros formularios, tipos en uso, instituciones del formulario)
 * las decide `motivoDeRechazo` (`configuracion/domain/configuracion-id-operativo.ts`).
 *
 * En PREFIJO_FIJO solo se guarda el modo: los tipos y la regla se conservan, así volver a
 * TIPO_ELEGIBLE recupera la lista. El cambio aplica a los operativos nuevos.
 */

import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsPositive,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { CriterioTipoDefecto, ModoIdOperativo } from '@prisma/client';

const PATRON_CODIGO = /^[A-Z]{1,12}$/;
const MENSAJE_CODIGO =
  'El código del tipo se escribe en mayúsculas, de una a doce letras.';

export class TipoOperativoDto {
  @Matches(PATRON_CODIGO, { message: MENSAJE_CODIGO })
  @IsString({ message: MENSAJE_CODIGO })
  codigo!: string;

  @MaxLength(80, { message: 'El nombre del tipo admite hasta 80 caracteres.' })
  @IsNotEmpty({ message: 'Indique el nombre del tipo.' })
  @IsString({ message: 'El nombre del tipo debe ser texto.' })
  nombre!: string;

  @Max(99, { message: 'El orden del tipo va del 1 al 99.' })
  @Min(1, { message: 'El orden del tipo va del 1 al 99.' })
  @IsInt({ message: 'El orden del tipo es un entero.' })
  orden!: number;

  @IsBoolean({ message: 'El estado del tipo es verdadero o falso.' })
  activo!: boolean;
}

export class ReglaTipoDefectoDto {
  @IsEnum(CriterioTipoDefecto, {
    message: 'El criterio de la regla por defecto no existe.',
  })
  criterio!: CriterioTipoDefecto;

  @IsPositive({ each: true, message: 'Alguna institución no es válida.' })
  @IsInt({ each: true, message: 'Alguna institución no es válida.' })
  @ArrayMaxSize(50, { message: 'La regla admite hasta 50 instituciones.' })
  @IsArray({ message: 'Indique las instituciones de la regla.' })
  institucionIds!: number[];

  @Matches(PATRON_CODIGO, { message: MENSAJE_CODIGO })
  tipoSiCumple!: string;

  @Matches(PATRON_CODIGO, { message: MENSAJE_CODIGO })
  tipoEnOtroCaso!: string;
}

export class ConfiguracionIdOperativoDto {
  @IsEnum(ModoIdOperativo, {
    message: 'El modo del Id Operativo es «Prefijo fijo» o «Tipo elegible».',
  })
  modo!: ModoIdOperativo;

  @ValidateNested({ each: true })
  @Type(() => TipoOperativoDto)
  @ArrayMaxSize(20, { message: 'El formulario admite hasta 20 tipos.' })
  @IsArray({ message: 'La lista de tipos no es válida.' })
  @IsOptional()
  tipos?: TipoOperativoDto[];

  /** `null` (o ausente) = sin regla: se propone el primer tipo activo. */
  @ValidateNested()
  @Type(() => ReglaTipoDefectoDto)
  @IsOptional()
  regla?: ReglaTipoDefectoDto | null;
}
