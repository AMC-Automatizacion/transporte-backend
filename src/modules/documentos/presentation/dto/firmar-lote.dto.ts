/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Órdenes de servicio · firma en lote
 * Archivo: firmar-lote.dto.ts
 * Responsabilidad: Validar el pedido de firmar en lote: los ids de las órdenes y la clave.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-11
 *
 * La clave se llama `contrasena` a propósito: la bitácora suprime ese nombre (`logger.service.ts`).
 * No se guarda ni se devuelve en ningún mensaje.
 */

import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsInt,
  IsNotEmpty,
  IsPositive,
  IsString,
  MaxLength,
} from 'class-validator';

import { MAXIMO_ORDENES_POR_LOTE } from '../../application/firma-lote.service';

export class FirmarLoteDto {
  @IsPositive({ each: true, message: 'Las órdenes elegidas no son válidas.' })
  @IsInt({ each: true, message: 'Las órdenes elegidas no son válidas.' })
  @ArrayMaxSize(MAXIMO_ORDENES_POR_LOTE, {
    message: `Firme como máximo ${MAXIMO_ORDENES_POR_LOTE} órdenes en un lote.`,
  })
  @ArrayMinSize(1, { message: 'Elija al menos una orden para firmar.' })
  @IsArray({ message: 'Elija al menos una orden para firmar.' })
  ordenes: number[];

  @MaxLength(200, { message: 'La clave de la firma no es válida.' })
  @IsNotEmpty({ message: 'Escriba la clave de su firma electrónica.' })
  @IsString({ message: 'Escriba la clave de su firma electrónica.' })
  contrasena: string;
}

/** `POST /ordenes-servicio/firmar-lote/:loteId/reintentar` (2026-11-23): solo la clave. */
export class ReintentarLoteDto {
  @MaxLength(200, { message: 'La clave de la firma no es válida.' })
  @IsNotEmpty({ message: 'Escriba la clave de su firma electrónica.' })
  @IsString({ message: 'Escriba la clave de su firma electrónica.' })
  contrasena: string;
}
