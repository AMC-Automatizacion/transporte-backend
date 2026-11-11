/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Órdenes de servicio · envío por correo
 * Archivo: enviar-correo.dto.ts
 * Responsabilidad: Validar el pedido de enviar órdenes firmadas por correo: cada orden con sus correos.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-12
 *
 * Aquí solo se valida la forma. Que cada correo sea de la ficha del funcionario lo decide el servicio.
 */

import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsEmail,
  IsInt,
  IsPositive,
  MaxLength,
  ValidateNested,
} from 'class-validator';

import { MAXIMO_ENVIOS_POR_PEDIDO } from '../../application/envio-correo.service';

export class EnvioOrdenDto {
  @IsPositive({ message: 'Las órdenes elegidas no son válidas.' })
  @IsInt({ message: 'Las órdenes elegidas no son válidas.' })
  ordenId: number;

  @MaxLength(160, { each: true, message: 'Un correo elegido no es válido.' })
  @IsEmail({}, { each: true, message: 'Un correo elegido no es válido.' })
  @ArrayMaxSize(2, {
    message: 'Cada orden se envía como máximo a dos correos.',
  })
  @ArrayMinSize(1, { message: 'Elija al menos un correo para cada orden.' })
  @IsArray({ message: 'Elija al menos un correo para cada orden.' })
  correos: string[];
}

export class EnviarCorreoDto {
  @ValidateNested({ each: true })
  @Type(() => EnvioOrdenDto)
  @ArrayMaxSize(MAXIMO_ENVIOS_POR_PEDIDO, {
    message: `Envíe como máximo ${MAXIMO_ENVIOS_POR_PEDIDO} órdenes por vez.`,
  })
  @ArrayMinSize(1, { message: 'Elija al menos una orden para enviar.' })
  @IsArray({ message: 'Elija al menos una orden para enviar.' })
  envios: EnvioOrdenDto[];
}
