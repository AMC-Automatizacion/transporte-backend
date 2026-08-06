/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Asignación de transporte
 * Archivo: transporte.dto.ts
 * Responsabilidad: Declarar el contrato de la asignación logística.
 * Desarrollador: Steven Matute
 * Fecha: 2026-08-06
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 * `ActualizarTransporteDto` ES EL DTO MÁS SENSIBLE DEL SISTEMA.
 *
 * **EXACTAMENTE DOS PROPIEDADES. NO SE LE AGREGA NINGUNA BAJO NINGUNA CIRCUNSTANCIA.**
 *
 * Es la garantía escrita de que la DAF no toca el resto del operativo: con
 * `forbidNonWhitelisted`, cualquier campo adicional produce `400 CAMPOS_NO_PERMITIDOS`
 * con la lista de rechazados. Es la regla 3 de CLAUDE.md y el segundo de los cuatro
 * niveles de la restricción.
 *
 * Si alguna vez hiciera falta que la DAF escribiera otra cosa, **no se amplía este DTO**:
 * se discute con el Product Owner si esa competencia le corresponde, y si le corresponde
 * se le da su propio endpoint con su propio contrato.
 * ═══════════════════════════════════════════════════════════════════════════════
 */

import { IsInt, IsNotEmpty, IsOptional, MaxLength } from 'class-validator';
import type { Conductor, EstadoTransporte, Vehiculo } from '@prisma/client';

import type { ConductorConVehiculo } from '../../infrastructure/flota.repository';
import type { OperativoCompleto } from '../../../operativos/infrastructure/operativos.repository';
import type { ConductorDisponible } from '../../application/transporte.service';

export class ActualizarTransporteDto {
  @IsInt({ message: 'Debe seleccionar un conductor.' })
  conductorId: number;

  @IsInt({ message: 'Debe seleccionar un vehículo.' })
  vehiculoId: number;
}

// ─────────────────── Administración de la flota ───────────────────

export class CrearConductorDto {
  @MaxLength(13, { message: 'La cédula no puede superar los 13 caracteres.' })
  @IsNotEmpty({ message: 'Indique la cédula del conductor.' })
  cedula: string;

  @MaxLength(160, {
    message: 'El nombre no puede superar los 160 caracteres.',
  })
  @IsNotEmpty({ message: 'Indique el nombre completo del conductor.' })
  nombreCompleto: string;

  @MaxLength(20, { message: 'El teléfono no puede superar los 20 caracteres.' })
  @IsOptional()
  telefono?: string;

  @MaxLength(10, {
    message: 'El tipo de licencia no puede superar los 10 caracteres.',
  })
  @IsOptional()
  licenciaTipo?: string;

  @IsInt({ message: 'El vehículo habitual seleccionado no es válido.' })
  @IsOptional()
  vehiculoHabitualId?: number;
}

export class ActualizarConductorDto {
  @MaxLength(160, {
    message: 'El nombre no puede superar los 160 caracteres.',
  })
  @IsOptional()
  nombreCompleto?: string;

  @MaxLength(20, { message: 'El teléfono no puede superar los 20 caracteres.' })
  @IsOptional()
  telefono?: string;

  @MaxLength(10, {
    message: 'El tipo de licencia no puede superar los 10 caracteres.',
  })
  @IsOptional()
  licenciaTipo?: string;

  @IsInt({ message: 'El vehículo habitual seleccionado no es válido.' })
  @IsOptional()
  vehiculoHabitualId?: number;
}

export class CrearVehiculoDto {
  @MaxLength(10, { message: 'La placa no puede superar los 10 caracteres.' })
  @IsNotEmpty({ message: 'Indique la placa del vehículo.' })
  placa: string;

  @MaxLength(160, {
    message: 'La descripción no puede superar los 160 caracteres.',
  })
  @IsOptional()
  descripcion?: string;
}

export class ActualizarVehiculoDto {
  @MaxLength(10, { message: 'La placa no puede superar los 10 caracteres.' })
  @IsOptional()
  placa?: string;

  @MaxLength(160, {
    message: 'La descripción no puede superar los 160 caracteres.',
  })
  @IsOptional()
  descripcion?: string;
}

// ─────────────────────────── Respuesta ───────────────────────────

/**
 * Lo que la DAF necesita ver de cada operativo pendiente.
 *
 * **Sin el personal asignado.** La pantalla de transporte resuelve conductor y vehículo;
 * quién sale en el operativo es competencia del departamento que lo cargó, y mostrarlo
 * aquí ampliaría el alcance de una pantalla cuya razón de ser es estar acotada. Lo que sí
 * lleva es **cuántas personas** van, porque de eso depende el tamaño del vehículo.
 */
export interface PendienteResponseDto {
  id: number;
  identificador: string;
  formularioNombre: string;
  formularioCodigo: string;
  colorFondo: string;
  horario: string;
  esNocturno: boolean;
  /** RN-43. Si es nocturno y lleva condicionante, el conductor es obligatorio. */
  requiereConductor: boolean;
  personasAsignadas: number;
  puntoEncuentro: string;
  zonales: string[];
  estadoTransporte: EstadoTransporte;
}

export interface TransporteResponseDto {
  id: number;
  identificador: string;
  estadoTransporte: EstadoTransporte;
  conductor: { id: number; nombreCompleto: string } | null;
  vehiculo: { id: number; placa: string } | null;
  asignadoEn: string | null;
  alertaActiva: boolean;
}

export interface ConductorResponseDto {
  id: number;
  cedula: string;
  nombreCompleto: string;
  telefono: string | null;
  licenciaTipo: string | null;
  vehiculoHabitual: { id: number; placa: string } | null;
  activo: boolean;
}

export interface VehiculoResponseDto {
  id: number;
  placa: string;
  descripcion: string | null;
  activo: boolean;
}

export function aPendienteResponse(
  operativo: OperativoCompleto,
): PendienteResponseDto {
  return {
    id: operativo.id,
    identificador: operativo.identificador,
    formularioNombre: operativo.formulario.nombre,
    formularioCodigo: operativo.formulario.codigo,
    colorFondo: operativo.formulario.colorFondo,
    horario: `${operativo.horaInicio.replace(':', 'H')} A ${operativo.horaFin.replace(':', 'H')}`,
    esNocturno: operativo.esNocturno,
    requiereConductor:
      operativo.formulario.condicionanteNoct && operativo.esNocturno,
    personasAsignadas: operativo.personal.length,
    puntoEncuentro:
      operativo.puntoEncuentro?.nombre ?? operativo.puntoLibre ?? '',
    zonales: operativo.zonales.map((fila) => fila.zonal.nombre),
    estadoTransporte: operativo.estadoTransporte,
  };
}

export function aTransporteResponse(
  operativo: OperativoCompleto,
  conductor: Conductor | null,
  vehiculo: Vehiculo | null,
): TransporteResponseDto {
  return {
    id: operativo.id,
    identificador: operativo.identificador,
    estadoTransporte: operativo.estadoTransporte,
    conductor: conductor
      ? { id: conductor.id, nombreCompleto: conductor.nombreCompleto }
      : null,
    vehiculo: vehiculo ? { id: vehiculo.id, placa: vehiculo.placa } : null,
    asignadoEn: operativo.asignadoEn
      ? operativo.asignadoEn.toISOString()
      : null,
    alertaActiva: operativo.alertaActiva,
  };
}

export function aConductorResponse(
  conductor: ConductorConVehiculo,
): ConductorResponseDto {
  return {
    id: conductor.id,
    cedula: conductor.cedula,
    nombreCompleto: conductor.nombreCompleto,
    telefono: conductor.telefono,
    licenciaTipo: conductor.licenciaTipo,
    vehiculoHabitual: conductor.vehiculoHabitual
      ? {
          id: conductor.vehiculoHabitual.id,
          placa: conductor.vehiculoHabitual.placa,
        }
      : null,
    activo: conductor.activo,
  };
}

export function aVehiculoResponse(vehiculo: Vehiculo): VehiculoResponseDto {
  return {
    id: vehiculo.id,
    placa: vehiculo.placa,
    descripcion: vehiculo.descripcion,
    activo: vehiculo.activo,
  };
}

/** El desplegable de la DAF: RN-45 ya lo entrega filtrado. */
export type ConductorDisponibleDto = ConductorDisponible;
