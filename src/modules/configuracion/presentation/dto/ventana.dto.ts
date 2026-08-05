/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Ventanas de carga
 * Archivo: ventana.dto.ts
 * Responsabilidad: Declarar los contratos de consulta y administración de ventanas.
 * Desarrollador: Steven Matute
 * Fecha: 2026-08-05
 *
 * ORDEN DE LOS DECORADORES. class-validator informa las restricciones en orden inverso
 * al de declaración y el filtro muestra la primera como `mensaje`: el texto que debe
 * leer el administrador se declara EL ÚLTIMO. Criterio fijado en M-06.
 *
 * `null` ES UN VALOR CON SIGNIFICADO en este contrato, no la ausencia del campo. Una
 * hora de apertura nula significa «sin restricción de apertura», que es justo lo que
 * las fuentes permiten afirmar de los departamentos: solo definen la hora de CIERRE.
 * `@IsOptional()` deja pasar `null` y `undefined`, y el servicio los distingue: lo que
 * no viene no se toca, lo que viene como nulo se limpia.
 */

import { RolDepartamental, TipoVentana } from '@prisma/client';
import {
  IsBoolean,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

import { PATRON_HORA } from '../../../../common/utilidades/hora';
import { ValidacionError } from '../../../../common/errors/errores-dominio';
import type { EstadoVentana } from '../../application/ventana-carga.service';

const MENSAJE_HORA =
  'La hora se escribe en formato HH:MM, de 00:00 a 23:59. Por ejemplo, 15:00.';
const MENSAJE_DIA =
  'El día se indica de 1 a 7, donde 1 es lunes y 7 es domingo.';

export class ActualizarVentanaDto {
  @IsEnum(TipoVentana, {
    message:
      'El tipo de ventana admite estos valores: SEMANAL, DIARIO, INTERVALO.',
  })
  @IsOptional()
  tipo?: TipoVentana;

  @Max(7, { message: MENSAJE_DIA })
  @Min(1, { message: MENSAJE_DIA })
  @IsInt({ message: MENSAJE_DIA })
  @IsOptional()
  diaApertura?: number | null;

  @Matches(PATRON_HORA, { message: MENSAJE_HORA })
  @IsString({ message: MENSAJE_HORA })
  @IsOptional()
  horaApertura?: string | null;

  @Max(7, { message: MENSAJE_DIA })
  @Min(1, { message: MENSAJE_DIA })
  @IsInt({ message: MENSAJE_DIA })
  @IsOptional()
  diaCierre?: number | null;

  @Matches(PATRON_HORA, { message: MENSAJE_HORA })
  @IsString({ message: MENSAJE_HORA })
  @IsOptional()
  horaCierre?: string | null;

  @MaxLength(400, {
    message: 'El mensaje de cierre no puede superar los 400 caracteres.',
  })
  @MinLength(10, {
    message:
      'El mensaje de cierre debe explicarle al funcionario cuándo vuelve a abrirse.',
  })
  @IsString({ message: 'El mensaje de cierre debe ser texto.' })
  @IsOptional()
  mensajeCierre?: string;

  @IsBoolean({ message: 'El estado de la ventana es verdadero o falso.' })
  @IsOptional()
  activo?: boolean;
}

/** Estado de la ventana propia. Es lo que consulta la cabecera de la aplicación. */
export interface VentanaEstadoResponseDto {
  rol: RolDepartamental;
  abierta: boolean;
  activo: boolean;
  zonaHoraria: string;
  horaApertura: string | null;
  horaCierre: string | null;
  diaApertura: number | null;
  diaCierre: number | null;
  mensaje: string;
  evaluadoEn: string;
}

/** Ventana completa, para la pantalla de administración. */
export interface VentanaResponseDto {
  rol: RolDepartamental;
  tipo: TipoVentana;
  diaApertura: number | null;
  horaApertura: string | null;
  diaCierre: number | null;
  horaCierre: string | null;
  zonaHoraria: string;
  mensajeCierre: string;
  activo: boolean;
}

export function aVentanaEstadoResponse(
  estado: EstadoVentana,
): VentanaEstadoResponseDto {
  return {
    rol: estado.rol,
    abierta: estado.abierta,
    activo: estado.activo,
    zonaHoraria: estado.zonaHoraria,
    horaApertura: estado.horaApertura,
    horaCierre: estado.horaCierre,
    diaApertura: estado.diaApertura,
    diaCierre: estado.diaCierre,
    mensaje: estado.mensaje,
    evaluadoEn: estado.evaluadoEn.toISOString(),
  };
}

export function aVentanaResponse(ventana: {
  rol: RolDepartamental;
  tipo: TipoVentana;
  diaApertura: number | null;
  horaApertura: string | null;
  diaCierre: number | null;
  horaCierre: string | null;
  zonaHoraria: string;
  mensajeCierre: string;
  activo: boolean;
}): VentanaResponseDto {
  return {
    rol: ventana.rol,
    tipo: ventana.tipo,
    diaApertura: ventana.diaApertura,
    horaApertura: ventana.horaApertura,
    diaCierre: ventana.diaCierre,
    horaCierre: ventana.horaCierre,
    zonaHoraria: ventana.zonaHoraria,
    mensajeCierre: ventana.mensajeCierre,
    activo: ventana.activo,
  };
}

/**
 * Interpreta el rol que llega en la ruta.
 *
 * Sin esta comprobación, un valor cualquiera llegaría hasta Prisma y saldría como
 * error no controlado. El mensaje enumera los seis roles porque quien administra
 * necesita saber cuáles existen, no solo que se equivocó.
 */
export function aRolDepartamental(valor: string): RolDepartamental {
  const roles = Object.values(RolDepartamental);
  if ((roles as string[]).includes(valor)) {
    return valor as RolDepartamental;
  }

  throw new ValidacionError(
    `«${valor}» no es un rol del cuadro. Los roles son: ${roles.join(', ')}.`,
    { rolRecibido: valor },
  );
}
