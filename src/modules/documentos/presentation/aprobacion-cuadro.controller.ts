/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Aprobar y firmar el cuadro
 * Archivo: aprobacion-cuadro.controller.ts
 * Responsabilidad: Exponer el resumen y la acción «Aprobar cuadro» de la Dirección.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-14
 *
 * Vive en `documentos` y no en `cuadro-diario` porque firma el PDF de la matriz con el cliente de
 * firmas de las órdenes, y `cuadro-diario` no puede depender de este submódulo (al revés sí).
 *
 * SOLO LA DIRECCIÓN: el permiso `cuadro:cerrar-reabrir` y además el rol DIRECTOR
 * (`MatrizAccesoGuard`, el mismo de la matriz). Cualquier otro rol recibe 403.
 *
 * SIN `VentanaCargaGuard`: aprobar el cuadro es precisamente lo que se hace con las ventanas
 * vencidas.
 */

import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import { IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';

import { RequierePermiso } from '../../../common/auth/decorators/requiere-permiso.decorator';
import { UsuarioActual } from '../../../common/auth/decorators/usuario-actual.decorator';
import { IdentidadGuard } from '../../../common/auth/guards/identidad.guard';
import { PermisosGuard } from '../../../common/auth/guards/permisos.guard';
import type { UsuarioAutenticado } from '../../../common/auth/interfaces/usuario-autenticado.interface';
import { ValidacionError } from '../../../common/errors/errores-dominio';
import {
  aCuadroResponse,
  type CuadroResponseDto,
} from '../../cuadro-diario/presentation/dto/cuadro.dto';
import {
  AprobacionCuadroService,
  type FirmaDelCuadro,
  type ResumenAprobacionCuadro,
} from '../application/aprobacion-cuadro.service';
import { MatrizAccesoGuard } from './matriz-acceso.guard';

/**
 * Aprobar y firmar. La clave se llama `contrasena` a propósito: la bitácora suprime ese nombre
 * (`logger.service.ts`). No se guarda: vive en memoria mientras dura la petición.
 */
export class AprobarCuadroDto {
  @MaxLength(200, { message: 'La clave de la firma no es válida.' })
  @IsNotEmpty({ message: 'Escriba la clave de su firma electrónica.' })
  @IsString({ message: 'Escriba la clave de su firma electrónica.' })
  contrasena!: string;

  /** Obligatorio solo si hay departamentos sin aprobar: lo exige el servicio. */
  @IsOptional()
  @IsString({ message: 'El motivo debe ser texto.' })
  @MaxLength(1000, { message: 'El motivo admite hasta 1000 caracteres.' })
  motivo?: string;
}

@Controller('cuadros')
@UseGuards(IdentidadGuard, PermisosGuard, MatrizAccesoGuard)
@RequierePermiso('cuadro:cerrar-reabrir')
export class AprobacionCuadroController {
  constructor(private readonly aprobacion: AprobacionCuadroService) {}

  /** El resumen del modal: departamentos, formularios sin información, alertas y la firma. */
  @Get(':fecha/aprobacion')
  async resumen(
    @Param('fecha') fecha: string,
  ): Promise<ResumenAprobacionCuadro> {
    return this.aprobacion.resumen(exigirFecha(fecha));
  }

  /** «Aprobar cuadro»: firma el PDF de la matriz y cierra el cuadro. */
  @Post(':fecha/aprobar-firmar')
  @HttpCode(HttpStatus.OK)
  async aprobar(
    @Param('fecha') fecha: string,
    @Body() cuerpo: AprobarCuadroDto,
    @UsuarioActual() usuario: UsuarioAutenticado,
  ): Promise<{ cuadro: CuadroResponseDto; firma: FirmaDelCuadro }> {
    const { cuadro, firma } = await this.aprobacion.aprobarYFirmar(
      exigirFecha(fecha),
      usuario,
      cuerpo.contrasena,
      cuerpo.motivo?.trim() || null,
    );
    return { cuadro: aCuadroResponse(cuadro), firma };
  }
}

/** `cuad_fecha` es `@db.Date`: se lee en UTC, como en el resto de los controladores. */
function exigirFecha(texto: string): Date {
  const partes = /^(\d{4})-(\d{2})-(\d{2})$/.exec(texto);
  if (!partes) {
    throw new ValidacionError(
      `«${texto}» no es una fecha válida. Se escribe como AAAA-MM-DD.`,
      { fecha: texto },
    );
  }
  const [, anio, mes, dia] = partes.map(Number);
  return new Date(Date.UTC(anio, mes - 1, dia));
}
