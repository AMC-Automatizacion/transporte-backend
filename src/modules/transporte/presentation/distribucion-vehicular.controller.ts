/**
 * App: Transporte
 * Módulo: Transporte (DAF)
 * Feature: Planificar el día · Reporte de distribución
 * Archivo: distribucion-vehicular.controller.ts
 * Responsabilidad: Rutas del reporte «Distribución personal - vehicular»: la vista previa (JSON), el
 *   Excel del día y del mes, el PDF del día y las notas y citas de taller de la jornada.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-12-02
 *
 * Plan `docs/PLAN-reporte-distribucion.md`. Mismo permiso que «Planificar el día»
 * (`transporte:asignar`): el reporte es su Paso 4.
 */

import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseIntPipe,
  Post,
  Res,
  StreamableFile,
  UseGuards,
} from '@nestjs/common';
import { Type } from 'class-transformer';
import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import type { Response } from 'express';

import { RequierePermiso } from '../../../common/auth/decorators/requiere-permiso.decorator';
import { UsuarioActual } from '../../../common/auth/decorators/usuario-actual.decorator';
import { IdentidadGuard } from '../../../common/auth/guards/identidad.guard';
import { PermisosGuard } from '../../../common/auth/guards/permisos.guard';
import type { UsuarioAutenticado } from '../../../common/auth/interfaces/usuario-autenticado.interface';
import { ValidacionError } from '../../../common/errors/errores-dominio';
import { DistribucionVehicularService } from '../application/distribucion-vehicular.service';

const MIME_XLSX =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/** Cuerpo de `POST /transporte/distribucion/:fecha/notas`. */
export class NuevaNotaDistribucionDto {
  @IsIn(['NOTA', 'CITA'], { message: 'El tipo es NOTA o CITA.' })
  tipo!: 'NOTA' | 'CITA';

  @IsOptional()
  @IsString({ message: 'El conductor debe ser texto.' })
  @MaxLength(160, { message: 'El conductor no supera los 160 caracteres.' })
  conductor?: string | null;

  @IsOptional()
  @IsString({ message: 'La placa debe ser texto.' })
  @MaxLength(12, { message: 'La placa no supera los 12 caracteres.' })
  placa?: string | null;

  @Type(() => String)
  @IsString({ message: 'Escriba el detalle de la nota.' })
  @MaxLength(300, { message: 'El detalle no supera los 300 caracteres.' })
  detalle!: string;
}

@Controller('transporte')
@UseGuards(IdentidadGuard, PermisosGuard)
export class DistribucionVehicularController {
  constructor(private readonly distribucion: DistribucionVehicularService) {}

  /** El Excel del mes: una hoja por día con algo planificado. */
  @Get('distribucion/mes/:mes/xlsx')
  @RequierePermiso('transporte:asignar')
  async excelDelMes(
    @Param('mes') mes: string,
    @Res({ passthrough: true }) respuesta: Response,
  ): Promise<StreamableFile> {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(mes)) {
      throw new ValidacionError(
        `«${mes}» no es un mes válido. Se escribe como AAAA-MM.`,
        { mes },
      );
    }
    const contenido = await this.distribucion.excelDelMes(mes);
    respuesta.setHeader('Content-Type', MIME_XLSX);
    respuesta.setHeader(
      'Content-Disposition',
      `attachment; filename="distribucion-vehicular-${mes}.xlsx"`,
    );
    return new StreamableFile(contenido);
  }

  /** La vista previa del reporte del día. */
  @Get('distribucion/:fecha')
  @RequierePermiso('transporte:asignar')
  async modelo(@Param('fecha') fecha: string) {
    return this.distribucion.modelo(exigirFecha(fecha));
  }

  @Get('distribucion/:fecha/xlsx')
  @RequierePermiso('transporte:asignar')
  async excelDelDia(
    @Param('fecha') fecha: string,
    @Res({ passthrough: true }) respuesta: Response,
  ): Promise<StreamableFile> {
    const contenido = await this.distribucion.excelDelDia(exigirFecha(fecha));
    respuesta.setHeader('Content-Type', MIME_XLSX);
    respuesta.setHeader(
      'Content-Disposition',
      `attachment; filename="distribucion-vehicular-${fecha}.xlsx"`,
    );
    return new StreamableFile(contenido);
  }

  @Get('distribucion/:fecha/pdf')
  @RequierePermiso('transporte:asignar')
  async pdfDelDia(
    @Param('fecha') fecha: string,
    @Res({ passthrough: true }) respuesta: Response,
  ): Promise<StreamableFile> {
    const contenido = await this.distribucion.pdfDelDia(exigirFecha(fecha));
    respuesta.setHeader('Content-Type', 'application/pdf');
    respuesta.setHeader(
      'Content-Disposition',
      `attachment; filename="distribucion-vehicular-${fecha}.pdf"`,
    );
    return new StreamableFile(contenido);
  }

  @Get('distribucion/:fecha/notas')
  @RequierePermiso('transporte:asignar')
  async notas(@Param('fecha') fecha: string) {
    return this.distribucion.listarNotas(exigirFecha(fecha));
  }

  @Post('distribucion/:fecha/notas')
  @RequierePermiso('transporte:asignar')
  async agregarNota(
    @Param('fecha') fecha: string,
    @Body() dto: NuevaNotaDistribucionDto,
    @UsuarioActual() usuario: UsuarioAutenticado,
  ) {
    return this.distribucion.agregarNota(exigirFecha(fecha), dto, {
      usuarioId: usuario.usuarioId,
      rol: usuario.rol,
    });
  }

  @Delete('distribucion/notas/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @RequierePermiso('transporte:asignar')
  async quitarNota(
    @Param('id', ParseIntPipe) id: number,
    @UsuarioActual() usuario: UsuarioAutenticado,
  ): Promise<void> {
    await this.distribucion.quitarNota(id, {
      usuarioId: usuario.usuarioId,
      rol: usuario.rol,
    });
  }
}

function exigirFecha(texto: string): Date {
  const partes = /^(\d{4})-(\d{2})-(\d{2})$/.exec(texto ?? '');
  if (!partes) {
    throw new ValidacionError(
      `«${texto}» no es una fecha válida. Se escribe como AAAA-MM-DD.`,
      {
        fecha: texto,
      },
    );
  }
  const [, anio, mes, dia] = partes.map(Number);
  const fecha = new Date(Date.UTC(anio, mes - 1, dia));
  if (fecha.getUTCMonth() !== mes - 1 || fecha.getUTCDate() !== dia) {
    throw new ValidacionError(`La fecha ${texto} no existe.`, { fecha: texto });
  }
  return fecha;
}
