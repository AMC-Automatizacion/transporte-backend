/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Formularios y catálogos
 * Archivo: administracion-catalogos.controller.ts
 * Responsabilidad: Exponer la administración de puntos, tipos de control e instituciones.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-08-05
 *
 * PER · Exclusivo del ADMINISTRADOR_DMIP. El catálogo es el marco dentro del cual los
 * departamentos registran: quien lo edita decide qué opciones existen para todos.
 *
 * SIN `VentanaCargaGuard`, por el mismo motivo que en M-06: la ventana gobierna la
 * jornada del cuadro, no la administración del sistema.
 *
 * `DELETE` DESACTIVA, NO BORRA (RF-058 e INV-22). La ruta se conserva porque es la
 * que el administrador espera; la respuesta explica qué ocurrió realmente y cuántos
 * operativos anteriores usan el valor.
 */

import {
  Body,
  Controller,
  Delete,
  HttpCode,
  HttpStatus,
  Param,
  ParseIntPipe,
  Post,
  Put,
  UseGuards,
} from '@nestjs/common';
import { RolDepartamental } from '@prisma/client';

import { Roles } from '../../../common/auth/decorators/roles.decorator';
import { UsuarioActual } from '../../../common/auth/decorators/usuario-actual.decorator';
import { IdentidadGuard } from '../../../common/auth/guards/identidad.guard';
import { RolesGuard } from '../../../common/auth/guards/roles.guard';
import type { UsuarioAutenticado } from '../../../common/auth/interfaces/usuario-autenticado.interface';
import { CatalogosService } from '../application/catalogos.service';
import {
  ActualizarInstitucionDto,
  ActualizarPuntoDto,
  ActualizarTipoControlDto,
  CrearInstitucionDto,
  CrearPuntoDto,
  CrearTipoControlDto,
} from './dto/administrar-catalogos.dto';
import {
  aInstitucionResponse,
  aPuntoResponse,
  aTipoControlResponse,
  type InstitucionResponseDto,
  type PuntoResponseDto,
  type TipoControlResponseDto,
} from './dto/catalogos-response.dto';

/** Respuesta de una baja lógica: qué quedó y por qué no se eliminó. */
interface BajaResponseDto {
  id: number;
  activo: boolean;
  usosHistoricos: number;
  mensaje: string;
}

@Controller('administracion/catalogos')
@UseGuards(IdentidadGuard, RolesGuard)
@Roles(RolDepartamental.ADMINISTRADOR_DMIP)
export class AdministracionCatalogosController {
  constructor(private readonly catalogos: CatalogosService) {}

  // ─────────────────────────── Puntos ───────────────────────────

  @Post('puntos')
  async crearPunto(
    @Body() dto: CrearPuntoDto,
    @UsuarioActual() usuario: UsuarioAutenticado,
  ): Promise<PuntoResponseDto> {
    return aPuntoResponse(
      await this.catalogos.crearPunto(dto, usuario.usuarioId),
    );
  }

  @Put('puntos/:id')
  async actualizarPunto(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: ActualizarPuntoDto,
    @UsuarioActual() usuario: UsuarioAutenticado,
  ): Promise<PuntoResponseDto> {
    return aPuntoResponse(
      await this.catalogos.actualizarPunto(id, dto, usuario.usuarioId),
    );
  }

  @Delete('puntos/:id')
  @HttpCode(HttpStatus.OK)
  async desactivarPunto(
    @Param('id', ParseIntPipe) id: number,
    @UsuarioActual() usuario: UsuarioAutenticado,
  ): Promise<BajaResponseDto> {
    const baja = await this.catalogos.desactivarPunto(id, usuario.usuarioId);
    return {
      id: baja.registro.id,
      activo: baja.registro.activo,
      usosHistoricos: baja.usosHistoricos,
      mensaje: baja.mensaje,
    };
  }

  // ─────────────────────── Tipos de control ───────────────────────

  @Post('tipos-control')
  async crearTipoControl(
    @Body() dto: CrearTipoControlDto,
    @UsuarioActual() usuario: UsuarioAutenticado,
  ): Promise<TipoControlResponseDto> {
    return aTipoControlResponse(
      await this.catalogos.crearTipoControl(dto, usuario.usuarioId),
    );
  }

  @Put('tipos-control/:id')
  async actualizarTipoControl(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: ActualizarTipoControlDto,
    @UsuarioActual() usuario: UsuarioAutenticado,
  ): Promise<TipoControlResponseDto> {
    return aTipoControlResponse(
      await this.catalogos.actualizarTipoControl(id, dto, usuario.usuarioId),
    );
  }

  @Delete('tipos-control/:id')
  @HttpCode(HttpStatus.OK)
  async desactivarTipoControl(
    @Param('id', ParseIntPipe) id: number,
    @UsuarioActual() usuario: UsuarioAutenticado,
  ): Promise<BajaResponseDto> {
    const baja = await this.catalogos.desactivarTipoControl(
      id,
      usuario.usuarioId,
    );
    return {
      id: baja.registro.id,
      activo: baja.registro.activo,
      usosHistoricos: baja.usosHistoricos,
      mensaje: baja.mensaje,
    };
  }

  // ─────────────────────── Instituciones ───────────────────────

  @Post('instituciones')
  async crearInstitucion(
    @Body() dto: CrearInstitucionDto,
    @UsuarioActual() usuario: UsuarioAutenticado,
  ): Promise<InstitucionResponseDto> {
    return aInstitucionResponse(
      await this.catalogos.crearInstitucion(dto, usuario.usuarioId),
    );
  }

  @Put('instituciones/:id')
  async actualizarInstitucion(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: ActualizarInstitucionDto,
    @UsuarioActual() usuario: UsuarioAutenticado,
  ): Promise<InstitucionResponseDto> {
    return aInstitucionResponse(
      await this.catalogos.actualizarInstitucion(id, dto, usuario.usuarioId),
    );
  }

  @Delete('instituciones/:id')
  @HttpCode(HttpStatus.OK)
  async desactivarInstitucion(
    @Param('id', ParseIntPipe) id: number,
    @UsuarioActual() usuario: UsuarioAutenticado,
  ): Promise<BajaResponseDto> {
    const baja = await this.catalogos.desactivarInstitucion(
      id,
      usuario.usuarioId,
    );
    return {
      id: baja.registro.id,
      activo: baja.registro.activo,
      usosHistoricos: baja.usosHistoricos,
      mensaje: baja.mensaje,
    };
  }
}
