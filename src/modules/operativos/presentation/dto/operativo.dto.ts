/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Operativos
 * Archivo: operativo.dto.ts
 * Responsabilidad: Declarar el contrato de registro, edición, consulta y respuesta.
 * Desarrollador: Steven Matute
 * Fecha: 2026-08-06
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 * NO INCLUYE `conductorId` NI `vehiculoId`. RN-40: nacen nulos y **solo la DAF los
 * completa**, desde `ActualizarTransporteDto` (M-17), que tiene exactamente dos
 * propiedades. Con `whitelist` y `forbidNonWhitelisted`, enviarlos aquí produce
 * `400 CAMPOS_NO_PERMITIDOS` con el campo nombrado. Es el caso 3 del plan.
 *
 * Tampoco incluye campos calculados —identificador, secuencial, duración, si es
 * nocturno, alertas—: los deriva el servidor. Enviarlos produce el mismo 400.
 * ═══════════════════════════════════════════════════════════════════════════════
 *
 * `personal[]` LLEGA EN M-15, no aquí. La guía lo dibuja dentro de este DTO, pero
 * asignar personal exige el veredicto de elegibilidad, el cupo compartido del formulario
 * 6 y el cálculo de alertas, que son el contenido de M-15. Adelantarlo sería implementar
 * ese módulo dentro de este. Mientras tanto el operativo se registra sin personal y se
 * completa por `POST /operativos/:id/personal`.
 *
 * `cuadroFecha` y `formularioCodigo` NO SE PUEDEN EDITAR. Los dos componen el
 * identificador ya emitido —prefijo del formulario y día de la jornada—: cambiarlos
 * dejaría un código impreso en la matriz que ya no corresponde a lo que nombra. Mover un
 * operativo a otro día o a otro formulario es registrar otro y retirar este.
 */

import { Type } from 'class-transformer';
import {
  ArrayNotEmpty,
  IsArray,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsPositive,
  Matches,
  MaxLength,
  Min,
} from 'class-validator';

import { PaginacionDto } from '../../../../common/dto/paginacion.dto';
import type { OperativoCompleto } from '../../infrastructure/operativos.repository';

/** RN-07. Horas en punto o y media. Mismo patrón que `ck_operativo_hora_inicio`. */
const PATRON_HORA = /^([01][0-9]|2[0-3]):(00|30)$/;

const MENSAJE_HORA_INICIO =
  'La hora de inicio debe ser una hora en punto o y media, escrita como HH:MM.';
const MENSAJE_HORA_FIN =
  'La hora de fin debe ser una hora en punto o y media, escrita como HH:MM.';

export class CrearOperativoDto {
  @Matches(/^\d{4}-\d{2}-\d{2}$/, {
    message: 'La fecha de la jornada se escribe como AAAA-MM-DD.',
  })
  @IsNotEmpty({ message: 'Indique la fecha de la jornada del operativo.' })
  cuadroFecha: string;

  @MaxLength(40, { message: 'El código de formulario es demasiado largo.' })
  @IsNotEmpty({
    message: 'Indique el formulario en el que registra el operativo.',
  })
  formularioCodigo: string;

  @Matches(PATRON_HORA, { message: MENSAJE_HORA_INICIO })
  @IsNotEmpty({ message: 'Indique la hora de inicio del operativo.' })
  horaInicio: string;

  @Matches(PATRON_HORA, { message: MENSAJE_HORA_FIN })
  @IsNotEmpty({ message: 'Indique la hora de fin del operativo.' })
  horaFin: string;

  @IsInt({
    each: true,
    message: 'Alguna de las zonales indicadas no es válida.',
  })
  @ArrayNotEmpty({ message: 'Elija al menos una zonal.' })
  @IsArray({ message: 'Elija al menos una zonal.' })
  zonalesIds: number[];

  @IsPositive({ message: 'El punto de encuentro seleccionado no es válido.' })
  @IsInt({ message: 'El punto de encuentro seleccionado no es válido.' })
  @IsOptional()
  puntoEncuentroId?: number;

  @MaxLength(220, {
    message:
      'El punto de encuentro adicional no puede superar los 220 caracteres.',
  })
  @IsOptional()
  puntoLibre?: string;

  @IsPositive({ message: 'El tipo de control seleccionado no es válido.' })
  @IsInt({ message: 'El tipo de control seleccionado no es válido.' })
  @IsOptional()
  tipoControlId?: number;

  @MaxLength(220, {
    message:
      'El tipo de control adicional no puede superar los 220 caracteres.',
  })
  @IsOptional()
  tipoLibre?: string;

  @IsInt({
    each: true,
    message: 'Alguna de las instituciones indicadas no es válida.',
  })
  @ArrayNotEmpty({ message: 'Elija al menos una institución participante.' })
  @IsArray({ message: 'Elija al menos una institución participante.' })
  institucionesIds: number[];

  @MaxLength(2000, {
    message: 'Las observaciones no pueden superar los 2000 caracteres.',
  })
  @IsOptional()
  observaciones?: string;
}

/**
 * Edición. Todo opcional salvo `version`, que sostiene el bloqueo optimista.
 *
 * `version` es obligatoria a propósito: sin ella, dos asistentes editando el mismo
 * operativo se sobrescribirían en silencio y el último ganaría sin saberlo.
 */
export class ActualizarOperativoDto {
  @Min(1, { message: 'La versión del operativo no es válida.' })
  @IsInt({ message: 'La versión del operativo no es válida.' })
  @IsNotEmpty({
    message:
      'Falta la versión del operativo. Vuelva a abrirlo y guarde de nuevo para no sobrescribir el trabajo de otra persona.',
  })
  version: number;

  @Matches(PATRON_HORA, { message: MENSAJE_HORA_INICIO })
  @IsOptional()
  horaInicio?: string;

  @Matches(PATRON_HORA, { message: MENSAJE_HORA_FIN })
  @IsOptional()
  horaFin?: string;

  @IsInt({
    each: true,
    message: 'Alguna de las zonales indicadas no es válida.',
  })
  @ArrayNotEmpty({ message: 'Elija al menos una zonal.' })
  @IsArray({ message: 'Elija al menos una zonal.' })
  @IsOptional()
  zonalesIds?: number[];

  @IsPositive({ message: 'El punto de encuentro seleccionado no es válido.' })
  @IsInt({ message: 'El punto de encuentro seleccionado no es válido.' })
  @IsOptional()
  puntoEncuentroId?: number;

  @MaxLength(220, {
    message:
      'El punto de encuentro adicional no puede superar los 220 caracteres.',
  })
  @IsOptional()
  puntoLibre?: string;

  @IsPositive({ message: 'El tipo de control seleccionado no es válido.' })
  @IsInt({ message: 'El tipo de control seleccionado no es válido.' })
  @IsOptional()
  tipoControlId?: number;

  @MaxLength(220, {
    message:
      'El tipo de control adicional no puede superar los 220 caracteres.',
  })
  @IsOptional()
  tipoLibre?: string;

  @IsInt({
    each: true,
    message: 'Alguna de las instituciones indicadas no es válida.',
  })
  @ArrayNotEmpty({ message: 'Elija al menos una institución participante.' })
  @IsArray({ message: 'Elija al menos una institución participante.' })
  @IsOptional()
  institucionesIds?: number[];

  @MaxLength(2000, {
    message: 'Las observaciones no pueden superar los 2000 caracteres.',
  })
  @IsOptional()
  observaciones?: string;
}

/** Baja lógica. Exige la versión por el mismo motivo que la edición. */
export class RetirarOperativoDto {
  @Min(1, { message: 'La versión del operativo no es válida.' })
  @IsInt({ message: 'La versión del operativo no es válida.' })
  @Type(() => Number)
  @IsNotEmpty({
    message:
      'Falta la versión del operativo. Vuelva a abrirlo y reintente el retiro.',
  })
  version: number;
}

export class FiltroOperativosDto extends PaginacionDto {
  @Matches(/^\d{4}-\d{2}-\d{2}$/, {
    message: 'La fecha se escribe como AAAA-MM-DD.',
  })
  @IsOptional()
  fecha?: string;

  @MaxLength(40, { message: 'El código de formulario es demasiado largo.' })
  @IsOptional()
  formulario?: string;
}

// ─────────────────────────── Respuesta ───────────────────────────

/**
 * Los colores viajan en la respuesta. FASE5 §10.2: el frontend **no** los define ni los
 * interpreta, son dato institucional del Excel aprobado.
 */
export interface FormularioDelOperativoDto {
  codigo: string;
  nombre: string;
  numero: number;
  colorFondo: string;
  colorAcento: string;
  colorNombre: string;
  esPatrulla: boolean;
  condicionanteNoct: boolean;
}

export interface OperativoResponseDto {
  id: number;
  identificador: string;
  secuencial: number;
  cuadroFecha: string;
  formulario: FormularioDelOperativoDto;
  horaInicio: string;
  horaFin: string;
  horario: string;
  duracionHoras: number;
  esNocturno: boolean;
  cruzaMedianoche: boolean;
  zonales: { id: number; codigo: string; nombre: string }[];
  puntoEncuentro: { id: number; nombre: string; zonalNombre: string } | null;
  puntoLibre: string | null;
  tipoControl: { id: number; nombre: string } | null;
  tipoLibre: string | null;
  instituciones: { id: number; sigla: string; nombre: string }[];
  estadoTransporte: string;
  /** Se completan en M-15. Hoy nacen sin contenido. */
  alertaActiva: boolean;
  alertas: unknown;
  observaciones: string | null;
  creadoPorRol: string;
  creadoPor: number;
  modificadoPorRol: string;
  modificadoPor: number;
  version: number;
  creadoEn: string;
}

export function aOperativoResponse(
  operativo: OperativoCompleto,
): OperativoResponseDto {
  return {
    id: operativo.id,
    identificador: operativo.identificador,
    secuencial: operativo.secuencial,
    cuadroFecha: operativo.cuadro.fecha.toISOString().slice(0, 10),
    formulario: {
      codigo: operativo.formulario.codigo,
      nombre: operativo.formulario.nombre,
      numero: operativo.formulario.numero,
      colorFondo: operativo.formulario.colorFondo,
      colorAcento: operativo.formulario.colorAcento,
      colorNombre: operativo.formulario.colorNombre,
      esPatrulla: operativo.formulario.esPatrulla,
      condicionanteNoct: operativo.formulario.condicionanteNoct,
    },
    horaInicio: operativo.horaInicio,
    horaFin: operativo.horaFin,
    horario: `${operativo.horaInicio.replace(':', 'H')} A ${operativo.horaFin.replace(':', 'H')}`,
    duracionHoras: Number(operativo.duracionHoras),
    esNocturno: operativo.esNocturno,
    cruzaMedianoche: operativo.cruzaMedianoche,
    zonales: operativo.zonales.map((fila) => ({
      id: fila.zonal.id,
      codigo: fila.zonal.codigo,
      nombre: fila.zonal.nombre,
    })),
    puntoEncuentro: operativo.puntoEncuentro
      ? {
          id: operativo.puntoEncuentro.id,
          nombre: operativo.puntoEncuentro.nombre,
          zonalNombre: operativo.puntoEncuentro.zonal.nombre,
        }
      : null,
    puntoLibre: operativo.puntoLibre,
    tipoControl: operativo.tipoControl
      ? { id: operativo.tipoControl.id, nombre: operativo.tipoControl.nombre }
      : null,
    tipoLibre: operativo.tipoLibre,
    instituciones: operativo.instituciones.map((fila) => ({
      id: fila.institucion.id,
      sigla: fila.institucion.sigla,
      nombre: fila.institucion.nombre,
    })),
    estadoTransporte: operativo.estadoTransporte,
    alertaActiva: operativo.alertaActiva,
    alertas: operativo.alertas ?? null,
    observaciones: operativo.observaciones,
    creadoPorRol: operativo.creadoPorRol,
    creadoPor: operativo.creadoPor,
    modificadoPorRol: operativo.modificadoPorRol,
    modificadoPor: operativo.modificadoPor,
    version: operativo.version,
    creadoEn: operativo.creadoEn.toISOString(),
  };
}
