/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Reportes · generador
 * Archivo: generador.dto.ts
 * Responsabilidad: Validar la forma de lo que llega al generador: columnas, estimación, ejecuciones
 *                  en segundo plano y plantillas.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-10
 *
 * La FORMA se valida aquí; que las columnas existan en el catálogo y que el formulario sea del
 * alcance lo decide el servicio, con su mensaje.
 */

import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsPositive,
  IsString,
  MaxLength,
  ValidateNested,
} from 'class-validator';

import {
  FORMATOS_EXPORTACION,
  type FormatoExportacion,
} from '../../application/generador-reportes.service';
import {
  PERIODOS_PLANTILLA,
  type PeriodoPlantilla,
} from '../../application/plantillas-reportes.service';
import {
  DEPARTAMENTOS,
  TIPOS_REPORTE,
  type Departamento,
  type TipoReporte,
} from '../../application/politicas/alcance-reporte';
import { FiltrosReporteDto } from './filtros-reporte.dto';

const MENSAJE_TIPO = 'El reporte indicado no existe.';
const MENSAJE_FORMATO =
  'El formato de exportación no existe: elija PDF, Excel o CSV.';

/** `columnas=a,b,c` en la consulta → `['a','b','c']`. */
const listaDeConsulta = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string'
    ? value
        .split(',')
        .map((c) => c.trim())
        .filter(Boolean)
    : value;

/** Los filtros de la exportación directa, más las columnas en orden. */
export class ExportarReporteDto extends FiltrosReporteDto {
  @Transform(listaDeConsulta)
  @IsString({ each: true })
  @ArrayMaxSize(30)
  @IsArray()
  @IsOptional()
  columnas?: string[];
}

/** «true» en la consulta → `true`; cualquier otro texto, tal cual (lo rechaza `IsBoolean`). */
const booleanoDeConsulta = ({ value }: { value: unknown }): unknown =>
  value === 'true' ? true : value === 'false' ? false : value;

const MENSAJE_PLANTILLA = 'La plantilla indicada no es válida.';

/** «Descargar ahora»: los filtros y columnas, más la plantilla de origen y si se repite. */
export class DescargarAhoraDto extends ExportarReporteDto {
  @IsPositive({ message: MENSAJE_PLANTILLA })
  @IsInt({ message: MENSAJE_PLANTILLA })
  @Type(() => Number)
  @IsOptional()
  plantillaId?: number;

  @IsBoolean({ message: 'Indique si quiere generarlo de nuevo.' })
  @Transform(booleanoDeConsulta)
  @IsOptional()
  repetir?: boolean;
}

/** La estimación: tipo y formato, más los filtros y las columnas. */
export class EstimarReporteDto extends ExportarReporteDto {
  @IsIn(TIPOS_REPORTE, { message: MENSAJE_TIPO })
  tipo: TipoReporte;

  @IsIn(FORMATOS_EXPORTACION, { message: MENSAJE_FORMATO })
  formato: FormatoExportacion;
}

/** Un pedido para segundo plano. */
export class CrearEjecucionDto {
  @IsIn(TIPOS_REPORTE, { message: MENSAJE_TIPO })
  tipo: TipoReporte;

  @IsIn(FORMATOS_EXPORTACION, { message: MENSAJE_FORMATO })
  formato: FormatoExportacion;

  @ValidateNested()
  @Type(() => FiltrosReporteDto)
  filtros: FiltrosReporteDto;

  @IsString({ each: true })
  @ArrayMaxSize(30)
  @IsArray()
  @IsOptional()
  columnas?: string[];

  /** De qué plantilla sale: el centro la muestra con su nombre. */
  @IsPositive({ message: MENSAJE_PLANTILLA })
  @IsInt({ message: MENSAJE_PLANTILLA })
  @IsOptional()
  plantillaId?: number;

  /** Generar aunque ya tenga uno igual listo (409 `REPORTE_YA_LISTO`). */
  @IsBoolean({ message: 'Indique si quiere generarlo de nuevo.' })
  @IsOptional()
  repetir?: boolean;
}

/** Los filtros que guarda una plantilla: sin fechas. */
export class FiltrosPlantillaDto {
  @IsIn(DEPARTAMENTOS, { message: 'El departamento indicado no existe.' })
  @IsOptional()
  departamento?: Departamento;

  @IsPositive({ message: 'El formulario indicado no es válido.' })
  @IsInt({ message: 'El formulario indicado no es válido.' })
  @IsOptional()
  formularioId?: number;

  @IsPositive({ message: 'La zonal indicada no es válida.' })
  @IsInt({ message: 'La zonal indicada no es válida.' })
  @IsOptional()
  zonaId?: number;
}

export class CrearPlantillaDto {
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @MaxLength(80, { message: 'El nombre admite hasta 80 caracteres.' })
  @IsNotEmpty({ message: 'Escriba un nombre para la plantilla.' })
  @IsString({ message: 'Escriba un nombre para la plantilla.' })
  nombre: string;

  @IsIn(TIPOS_REPORTE, { message: MENSAJE_TIPO })
  tipo: TipoReporte;

  @IsIn(PERIODOS_PLANTILLA, {
    message: 'El periodo de la plantilla no existe.',
  })
  periodo: PeriodoPlantilla;

  @IsString({ each: true })
  @ArrayMaxSize(30)
  @IsArray()
  columnas: string[];

  @IsIn(FORMATOS_EXPORTACION, { message: MENSAJE_FORMATO })
  formato: FormatoExportacion;

  @ValidateNested()
  @Type(() => FiltrosPlantillaDto)
  filtros: FiltrosPlantillaDto;
}
