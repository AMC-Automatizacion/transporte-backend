/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Órdenes de servicio · firma electrónica del Director
 * Archivo: firmar-ordenes.dto.ts
 * Responsabilidad: Validar el pedido de firmar un lote de órdenes: los códigos y la clave.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-10
 *
 * La clave se llama `contrasena` a propósito: la bitácora suprime ese nombre (`logger.service.ts`).
 * No se guarda ni se devuelve en ningún mensaje.
 */

import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsNotEmpty,
  IsString,
  MaxLength,
} from 'class-validator';

import { MAXIMO_ORDENES_POR_FIRMA } from '../../application/orden-servicio.service';

export class FirmarOrdenesDto {
  @IsString({
    each: true,
    message: 'Los códigos de las órdenes no son válidos.',
  })
  @MaxLength(50, {
    each: true,
    message: 'Los códigos de las órdenes no son válidos.',
  })
  @ArrayMaxSize(MAXIMO_ORDENES_POR_FIRMA, {
    message: `Firme como máximo ${MAXIMO_ORDENES_POR_FIRMA} órdenes a la vez.`,
  })
  @ArrayMinSize(1, { message: 'Elija al menos una orden para firmar.' })
  @IsArray({ message: 'Elija al menos una orden para firmar.' })
  codigos: string[];

  @MaxLength(200, { message: 'La clave de la firma no es válida.' })
  @IsNotEmpty({ message: 'Escriba la clave de su firma electrónica.' })
  @IsString({ message: 'Escriba la clave de su firma electrónica.' })
  contrasena: string;
}
