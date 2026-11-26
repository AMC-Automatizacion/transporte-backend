/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Campana de notificaciones
 * Archivo: pagina-campana.dto.ts
 * Responsabilidad: Validar la página y los filtros que se piden en «Ver todas» (`GET /campana/todas`).
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-19
 *
 * FILTROS (2026-11-23, `docs/PLAN-notificaciones-panel-compacto.md` §2.4): tipo, departamento, estado
 * y fecha de la jornada. Solo los departamentos que llenan la Jornada tienen avisos.
 */

import { RolDepartamental, TipoNotificacion } from '@prisma/client';
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, Matches, Max, Min } from 'class-validator';

import {
  ESTADOS_CAMPANA,
  type EstadoCampana,
} from '../../application/agrupacion-campana';

/** Los departamentos con avisos de la Jornada. */
const DEPARTAMENTOS_CAMPANA: readonly RolDepartamental[] = [
  RolDepartamental.DMIP_OPERATIVOS,
  RolDepartamental.DMIP_INSPECCIONES,
  RolDepartamental.DMIT_INSTRUCTOR,
];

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

  @IsOptional()
  @IsIn(Object.values(TipoNotificacion), {
    message: 'El tipo de notificación no es válido.',
  })
  tipo?: TipoNotificacion;

  @IsOptional()
  @IsIn(DEPARTAMENTOS_CAMPANA, { message: 'El departamento no es válido.' })
  departamento?: RolDepartamental;

  @IsOptional()
  @IsIn(ESTADOS_CAMPANA, { message: 'El estado no es válido.' })
  estado?: EstadoCampana;

  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, {
    message: 'La fecha de la jornada se escribe AAAA-MM-DD.',
  })
  fechaJornada?: string;
}
