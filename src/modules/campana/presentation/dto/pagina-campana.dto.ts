/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Campana de notificaciones
 * Archivo: pagina-campana.dto.ts
 * Responsabilidad: Validar la página que se pide en «Ver todas» (`GET /campana/todas`).
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-19
 */

import { Type } from 'class-transformer';
import { IsInt, IsOptional, Max, Min } from 'class-validator';

export class PaginaCampanaDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'La página se indica con un número.' })
  @Min(1, { message: 'La página empieza en 1.' })
  pagina?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'El tamaño de la página se indica con un número.' })
  @Min(1, { message: 'La página muestra al menos un aviso.' })
  @Max(50, { message: 'La página muestra como mucho 50 avisos.' })
  tamano?: number;
}
