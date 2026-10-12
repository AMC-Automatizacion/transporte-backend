/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Transporte DAF · planificar el día (flujo guiado en 4 pasos)
 * Archivo: jornada-daf.dto.ts
 * Responsabilidad: Validar los contratos de candidatos, vehículos que salen y emisión de hojas de ruta.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-10-08
 *
 * Ninguno toca `ActualizarTransporteDto` (regla 3): cada escritura nueva de la DAF tiene su propio
 * contrato y su propio endpoint.
 */

import {
  ArrayMaxSize,
  IsArray,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
} from 'class-validator';

const PATRON_FECHA = /^\d{4}-\d{2}-\d{2}$/;

/** Query de `GET /transporte/candidatos/:operativoId`. */
export class CandidatosQueryDto {
  @Matches(PATRON_FECHA, { message: 'La fecha se escribe como AAAA-MM-DD.' })
  fecha!: string;
}

/** Cuerpo de `PUT /transporte/vehiculos-jornada/:fecha`: la lista de los que SALEN. */
export class ConfirmarVehiculosDto {
  @IsArray({ message: 'Los vehículos deben llegar como lista.' })
  @ArrayMaxSize(500, { message: 'Como máximo 500 vehículos.' })
  @IsInt({ each: true, message: 'Cada vehículo debe ser un identificador.' })
  saleIds!: number[];

  /** Nota opcional de la DAF; se suma a la lista de placas que no salen. */
  @IsOptional()
  @MaxLength(120, { message: 'La observación no supera los 120 caracteres.' })
  @IsString({ message: 'La observación debe ser texto.' })
  observacion?: string | null;
}

/** Cuerpo de `POST /transporte/hojas-ruta/:fecha/emitir`. Sin conductor, se emiten todas. */
export class EmitirHojasDto {
  @IsOptional()
  @IsInt({ message: 'El conductor debe ser un identificador.' })
  conductorId?: number;
}
