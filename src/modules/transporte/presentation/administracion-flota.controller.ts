/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Asignación de transporte
 * Archivo: administracion-flota.controller.ts
 * Responsabilidad: Exponer la administración de conductores y vehículos.
 * Desarrollador: Steven Matute
 * Fecha: 2026-08-06
 *
 * RF-056. **Solo el `ADMINISTRADOR`.** La DAF asigna la flota; quién la compone es
 * configuración institucional, igual que el maestro de personal (M-10).
 *
 * SIN `VentanaCargaGuard`, por el mismo motivo que en M-06 y M-10: la ventana gobierna
 * la carga del cuadro, no la administración de catálogos. Un conductor nuevo tiene que
 * poder darse de alta a las siete de la tarde.
 */

import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { RolDepartamental } from '@prisma/client';

import { Roles } from '../../../common/auth/decorators/roles.decorator';
import { UsuarioActual } from '../../../common/auth/decorators/usuario-actual.decorator';
import { IdentidadGuard } from '../../../common/auth/guards/identidad.guard';
import { RolesGuard } from '../../../common/auth/guards/roles.guard';
import type { UsuarioAutenticado } from '../../../common/auth/interfaces/usuario-autenticado.interface';
import { FlotaService } from '../application/flota.service';
import {
  ActualizarConductorDto,
  ActualizarVehiculoDto,
  aConductorResponse,
  aVehiculoResponse,
  CrearConductorDto,
  CrearVehiculoDto,
  type ConductorResponseDto,
  type VehiculoResponseDto,
} from './dto/transporte.dto';

/** Respuesta de una baja lógica, con el motivo redactado para el administrador. */
interface BajaResponseDto<T> {
  registro: T;
  operativosHistoricos: number;
  mensaje: string;
}

@Controller('administracion')
@UseGuards(IdentidadGuard, RolesGuard)
@Roles(RolDepartamental.ADMINISTRADOR)
export class AdministracionFlotaController {
  constructor(private readonly flota: FlotaService) {}

  // ─────────────────────────── Conductores ───────────────────────────

  @Get('conductores')
  async listarConductores(
    @Query('incluirInactivos') incluirInactivos?: string,
  ): Promise<ConductorResponseDto[]> {
    const conductores = await this.flota.listarConductores(
      incluirInactivos === 'true',
    );

    return conductores.map(aConductorResponse);
  }

  @Post('conductores')
  async crearConductor(
    @Body() dto: CrearConductorDto,
    @UsuarioActual() usuario: UsuarioAutenticado,
  ): Promise<{ id: number; nombreCompleto: string }> {
    const conductor = await this.flota.crearConductor(dto, usuario.usuarioId);

    return { id: conductor.id, nombreCompleto: conductor.nombreCompleto };
  }

  @Patch('conductores/:id')
  async actualizarConductor(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: ActualizarConductorDto,
    @UsuarioActual() usuario: UsuarioAutenticado,
  ): Promise<{ id: number; nombreCompleto: string }> {
    const conductor = await this.flota.actualizarConductor(
      id,
      dto,
      usuario.usuarioId,
    );

    return { id: conductor.id, nombreCompleto: conductor.nombreCompleto };
  }

  @Delete('conductores/:id')
  async desactivarConductor(
    @Param('id', ParseIntPipe) id: number,
    @UsuarioActual() usuario: UsuarioAutenticado,
  ): Promise<BajaResponseDto<{ id: number; activo: boolean }>> {
    const baja = await this.flota.desactivarConductor(id, usuario.usuarioId);

    return {
      registro: { id: baja.registro.id, activo: baja.registro.activo },
      operativosHistoricos: baja.operativosHistoricos,
      mensaje: baja.mensaje,
    };
  }

  // ─────────────────────────── Vehículos ───────────────────────────

  @Get('vehiculos')
  async listarVehiculos(
    @Query('incluirInactivos') incluirInactivos?: string,
  ): Promise<VehiculoResponseDto[]> {
    const vehiculos = await this.flota.listarVehiculos(
      incluirInactivos === 'true',
    );

    return vehiculos.map(aVehiculoResponse);
  }

  @Post('vehiculos')
  async crearVehiculo(
    @Body() dto: CrearVehiculoDto,
    @UsuarioActual() usuario: UsuarioAutenticado,
  ): Promise<VehiculoResponseDto> {
    return aVehiculoResponse(
      await this.flota.crearVehiculo(dto, usuario.usuarioId),
    );
  }

  @Patch('vehiculos/:id')
  async actualizarVehiculo(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: ActualizarVehiculoDto,
    @UsuarioActual() usuario: UsuarioAutenticado,
  ): Promise<VehiculoResponseDto> {
    return aVehiculoResponse(
      await this.flota.actualizarVehiculo(id, dto, usuario.usuarioId),
    );
  }

  @Delete('vehiculos/:id')
  async desactivarVehiculo(
    @Param('id', ParseIntPipe) id: number,
    @UsuarioActual() usuario: UsuarioAutenticado,
  ): Promise<BajaResponseDto<VehiculoResponseDto>> {
    const baja = await this.flota.desactivarVehiculo(id, usuario.usuarioId);

    return {
      registro: aVehiculoResponse(baja.registro),
      operativosHistoricos: baja.operativosHistoricos,
      mensaje: baja.mensaje,
    };
  }
}
