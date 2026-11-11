/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Reportes
 * Archivo: filtros-reporte.dto.ts
 * Responsabilidad: Validar los filtros comunes de los reportes antes de que lleguen al servicio.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-09
 *
 * La FORMA se valida aquí (AAAA-MM-DD, entero positivo, departamento conocido); el CALENDARIO, el
 * tope de días y el ALCANCE los decide el servicio, que conoce el parámetro y los roles.
 */

import { Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsPositive,
  Matches,
} from 'class-validator';

import {
  DEPARTAMENTOS,
  type Departamento,
} from '../../application/politicas/alcance-reporte';

const FECHA = /^\d{4}-\d{2}-\d{2}$/;

export class FiltrosReporteDto {
  @Matches(FECHA, { message: 'La fecha «Desde» se escribe como AAAA-MM-DD.' })
  @IsNotEmpty({ message: 'Indique desde qué fecha consultar.' })
  desde: string;

  @Matches(FECHA, { message: 'La fecha «Hasta» se escribe como AAAA-MM-DD.' })
  @IsNotEmpty({ message: 'Indique hasta qué fecha consultar.' })
  hasta: string;

  @IsIn(DEPARTAMENTOS, { message: 'El departamento indicado no existe.' })
  @IsOptional()
  departamento?: Departamento;

  @IsPositive({ message: 'El formulario indicado no es válido.' })
  @IsInt({ message: 'El formulario indicado no es válido.' })
  @Type(() => Number)
  @IsOptional()
  formularioId?: number;

  @IsPositive({ message: 'La zonal indicada no es válida.' })
  @IsInt({ message: 'La zonal indicada no es válida.' })
  @Type(() => Number)
  @IsOptional()
  zonaId?: number;
}
