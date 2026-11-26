/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Campana de notificaciones
 * Archivo: marcar-leidas.dto.ts
 * Responsabilidad: Validar qué avisos se marcan como leídos.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-13
 *
 * `PATCH /campana/leidas` (2026-11-23; antes `POST`). Sin `ids`, todos los del usuario («Marcar todas como leídas»). Con `ids`, solo esos: el clic en
 * un aviso marca su jornada (el aviso y sus anteriores agrupados). Cada usuario marca solo los
 * suyos: el repositorio filtra por `usua_id`, así que un id ajeno no se toca.
 */

import {
  ArrayMaxSize,
  IsArray,
  IsInt,
  IsOptional,
  IsPositive,
} from 'class-validator';

export class MarcarLeidasDto {
  @IsOptional()
  @IsArray({ message: 'Los avisos se envían como una lista.' })
  @ArrayMaxSize(200, { message: 'Se marcan como mucho 200 avisos a la vez.' })
  @IsInt({ each: true, message: 'Cada aviso se indica con su número.' })
  @IsPositive({ each: true, message: 'Cada aviso se indica con su número.' })
  ids?: number[];
}
