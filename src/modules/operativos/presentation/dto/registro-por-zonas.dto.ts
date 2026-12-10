/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Operativos
 * Archivo: registro-por-zonas.dto.ts
 * Responsabilidad: Contrato del registro y la edición POR ZONAS del formulario 8 (2026-10-28).
 *
 * UNA persona de UN tipo que atiende una o más zonales en el mismo horario. Cada zona lleva su
 * zonal, su punto, sus instituciones, su tipo de control y su cantidad de identificadores;
 * persona, horario, transporte y observaciones son comunes. Es un contrato APARTE de
 * `CrearOperativoDto`: el de los demás formularios no cambia.
 *
 * Igual que el registro de siempre, NO incluye `conductorId` ni `vehiculoId` (RN-40): con
 * `whitelist` y `forbidNonWhitelisted`, enviarlos da 400. El tope de una persona NO se pone aquí
 * con `ArrayMaxSize`: lo decide el dato `maxPersonas` del formulario, en el servicio, con su
 * mensaje («El formulario 8 admite una sola persona por operativo.»).
 */

import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayNotEmpty,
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

import { TipoTransporte } from '@prisma/client';

import { MAX_ZONAS_POR_REGISTRO } from '../../domain/registro-por-zonas';
import {
  MAX_MEMORANDO_OFICIO,
  MAX_MOTIVO_SIN_TRAMITE,
} from '../../domain/tramite-por-identificador';
import { PersonaConHorarioDto } from './operativo.dto';

const MENSAJE_TRANSPORTE =
  'El transporte admite COMPLETO, SOLO_MOVILIZACION, SOLO_INICIO, SOLO_FIN, INICIO_Y_FIN, PROPIOS_MEDIOS u OTRA_INSTITUCION.';

/**
 * TRÁMITE POR IDENTIFICADOR (2026-12-10): la fila de un id de la zona. Con `codigoTramite`, el
 * trámite de Inspección (el servidor copia el resto); sin él, memorando u oficio y motivo. Lo que
 * falta lo decide `decidirTramites`, que nombra la fila.
 */
export class TramiteDeFilaDto {
  @IsPositive({ message: 'El operativo de la fila no es válido.' })
  @IsInt({ message: 'El operativo de la fila no es válido.' })
  @IsOptional()
  operativoId?: number;

  @MaxLength(60, {
    message: 'El código del trámite de Inspección es demasiado largo.',
  })
  @IsString({ message: 'El código del trámite de Inspección no es válido.' })
  @IsOptional()
  codigoTramite?: string | null;

  @MaxLength(MAX_MEMORANDO_OFICIO, {
    message: `El memorando u oficio no puede superar los ${MAX_MEMORANDO_OFICIO} caracteres.`,
  })
  @IsString({ message: 'El memorando u oficio es un texto.' })
  @IsOptional()
  memorandoOficio?: string | null;

  @MaxLength(MAX_MOTIVO_SIN_TRAMITE, {
    message: `El motivo no puede superar los ${MAX_MOTIVO_SIN_TRAMITE} caracteres.`,
  })
  @IsString({ message: 'El motivo es un texto.' })
  @IsOptional()
  motivoSinTramite?: string | null;
}

/** Una zona del registro: su lugar, su control y cuántos identificadores genera. */
export class ZonaDelRegistroDto {
  @IsPositive({ message: 'La zonal de una zona no es válida.' })
  @IsInt({ message: 'La zonal de una zona no es válida.' })
  zonalId: number;

  @IsPositive({ message: 'El punto de encuentro de una zona no es válido.' })
  @IsInt({ message: 'El punto de encuentro de una zona no es válido.' })
  puntoId: number;

  @Max(50, { message: 'Una zona genera como máximo 50 identificadores.' })
  @Min(1, { message: 'La cantidad de cada zona es 1 o más.' })
  @IsInt({ message: 'La cantidad de cada zona es un número entero.' })
  cantidad: number;

  @IsPositive({
    each: true,
    message: 'Alguna de las instituciones indicadas no es válida.',
  })
  @IsInt({
    each: true,
    message: 'Alguna de las instituciones indicadas no es válida.',
  })
  @ArrayNotEmpty({ message: 'Cada zona lleva al menos una institución.' })
  @IsArray({ message: 'Las instituciones se indican como una lista.' })
  institucionIds: number[];

  @IsPositive({
    each: true,
    message: 'El tipo de control seleccionado no es válido.',
  })
  @IsInt({
    each: true,
    message: 'El tipo de control seleccionado no es válido.',
  })
  @ArrayNotEmpty({ message: 'Cada zona lleva al menos un tipo de control.' })
  @IsArray({ message: 'Los tipos de control se indican como una lista.' })
  tipoControlIds: number[];

  /** Una fila por id, en orden (2026-12-10). Solo con `tramitePorIdentificador`. */
  @ValidateNested({ each: true })
  @Type(() => TramiteDeFilaDto)
  @ArrayMaxSize(50, {
    message: 'Una zona genera como máximo 50 identificadores.',
  })
  @IsArray({ message: 'Los trámites de la zona se indican como una lista.' })
  @IsOptional()
  tramites?: TramiteDeFilaDto[];
}

/** Lo común a las dos operaciones: zonas, transporte y macrooperativo. */
class ZonasYTransporteDto {
  @ValidateNested({ each: true })
  @Type(() => ZonaDelRegistroDto)
  @ArrayMaxSize(MAX_ZONAS_POR_REGISTRO, {
    message: `Un registro admite hasta ${MAX_ZONAS_POR_REGISTRO} zonas.`,
  })
  @ArrayNotEmpty({ message: 'Indique al menos una zona.' })
  @IsArray({ message: 'Las zonas se indican como una lista.' })
  zonas: ZonaDelRegistroDto[];

  /** Transporte requerido, UNO para todo el registro. Sin él, el del formulario. */
  @IsEnum(TipoTransporte, { message: MENSAJE_TRANSPORTE })
  @IsOptional()
  tipoTransporte?: TipoTransporte;

  @IsBoolean({ message: 'Indique si es un macrooperativo.' })
  @IsOptional()
  esMacrooperativo?: boolean;
}

/** `POST /operativos/por-zonas`. */
export class RegistrarPorZonasDto extends ZonasYTransporteDto {
  @Matches(/^\d{4}-\d{2}-\d{2}$/, {
    message: 'La fecha de la jornada se escribe como AAAA-MM-DD.',
  })
  @IsNotEmpty({ message: 'Indique la fecha de la jornada del operativo.' })
  cuadroFecha: string;

  @MaxLength(40, { message: 'El código de formulario es demasiado largo.' })
  @IsNotEmpty({
    message: 'Indique el formulario en el que registra el operativo.',
  })
  formularioCodigo: string;

  /** La persona, con su horario. El servicio rechaza más de una con el tope del formulario. */
  @ValidateNested({ each: true })
  @Type(() => PersonaConHorarioDto)
  @ArrayMaxSize(50, { message: 'El personal indicado es demasiado largo.' })
  @ArrayNotEmpty({ message: 'Elija la persona del operativo.' })
  @IsArray({ message: 'El personal se indica como una lista.' })
  personal: PersonaConHorarioDto[];

  @MaxLength(2000, {
    each: true,
    message: 'Cada nota no puede superar los 2000 caracteres.',
  })
  @IsString({ each: true, message: 'Cada nota es un texto.' })
  @ArrayMaxSize(50, { message: 'No se pueden registrar más de 50 notas.' })
  @IsArray({ message: 'Las notas se indican como una lista.' })
  @IsOptional()
  observaciones?: string[];
}

/** `PUT /operativos/registro/:grupoRegistro/zonas`: el estado FINAL de las zonas del registro. */
export class EditarPorZonasDto extends ZonasYTransporteDto {
  @MaxLength(2000, {
    each: true,
    message: 'Cada nota no puede superar los 2000 caracteres.',
  })
  @IsString({ each: true, message: 'Cada nota es un texto.' })
  @ArrayMaxSize(50, {
    message: 'No se pueden agregar más de 50 notas a la vez.',
  })
  @IsArray({ message: 'Las notas se indican como una lista.' })
  @IsOptional()
  observacionesNuevas?: string[];

  /** Ver `ActualizarOperativoDto.confirmarLiberacion`. */
  @IsBoolean({ message: 'Indique si confirma liberar el transporte asignado.' })
  @IsOptional()
  confirmarLiberacion?: boolean;
}

/** `GET /operativos/proximo-identificador`: la vista previa de la numeración del registro. */
export class ProximoIdentificadorDto {
  @Matches(/^\d{4}-\d{2}-\d{2}$/, {
    message: 'La fecha de la jornada se escribe como AAAA-MM-DD.',
  })
  @IsNotEmpty({ message: 'Indique la fecha de la jornada.' })
  fecha: string;

  @MaxLength(40, { message: 'El código de formulario es demasiado largo.' })
  @IsNotEmpty({ message: 'Indique el formulario.' })
  formulario: string;

  /**
   * Área del tipo de personal (GENERAL, TECNICO…): decide el prefijo cuando el formulario numera
   * por área. Opcional desde el 2026-11-24 (plan registro configurable B7): sin ella, el prefijo
   * predeterminado o el de la primera área del formulario.
   */
  @MaxLength(40, { message: 'El tipo de personal no es válido.' })
  @IsOptional()
  area?: string;

  /** Tipo de operativo de un formulario TIPO_ELEGIBLE (2026-11-18): OC, IC… */
  @Matches(/^[A-Z]{1,12}$/, { message: 'El tipo de operativo no es válido.' })
  @IsOptional()
  tipo?: string;
}
