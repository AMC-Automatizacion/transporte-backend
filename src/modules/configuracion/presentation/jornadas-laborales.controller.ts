/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Jornada laboral
 * Archivo: jornadas-laborales.controller.ts
 * Responsabilidad: Exponer la consulta y la administración del catálogo de jornadas laborales.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-10-23
 *
 * Sin reglas de negocio y sin acceso a datos: recibe, delega y devuelve.
 *
 * LEER PIDE SOLO SESIÓN; ESCRIBIR, `jornadas:administrar`. La lista la necesitan Personal y
 * disponibilidad (sus administradores) y Flota y garajes (la DAF) para elegir la jornada de cada
 * ficha, y solo son nombres, días y horas: nada sensible. Crear, editar y desactivar es de quienes
 * fijaban las horas del nombramiento: el ADMINISTRADOR y el ADMINISTRADOR_DMIP (migración 20261023100000).
 *
 * SIN `VentanaCargaGuard`, como los parámetros: la ventana gobierna la jornada del cuadro, no la
 * administración del sistema.
 */

import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Put,
  UseGuards,
} from '@nestjs/common';

import { RequierePermiso } from '../../../common/auth/decorators/requiere-permiso.decorator';
import { UsuarioActual } from '../../../common/auth/decorators/usuario-actual.decorator';
import { IdentidadGuard } from '../../../common/auth/guards/identidad.guard';
import { PermisosGuard } from '../../../common/auth/guards/permisos.guard';
import type { UsuarioAutenticado } from '../../../common/auth/interfaces/usuario-autenticado.interface';
import { JornadasLaboralesService } from '../application/jornadas-laborales.service';
import {
  aJornadaLaboralResponse,
  CambiarActivoJornadaDto,
  GuardarJornadaLaboralDto,
  type JornadaLaboralResponseDto,
} from './dto/jornada-laboral.dto';

@Controller('administracion/jornadas-laborales')
@UseGuards(IdentidadGuard, PermisosGuard)
export class JornadasLaboralesController {
  constructor(private readonly servicio: JornadasLaboralesService) {}

  @Get()
  async listar(): Promise<JornadaLaboralResponseDto[]> {
    return (await this.servicio.listar()).map(aJornadaLaboralResponse);
  }

  @Post()
  @RequierePermiso('jornadas:administrar')
  async crear(
    @UsuarioActual() usuario: UsuarioAutenticado,
    @Body() dto: GuardarJornadaLaboralDto,
  ): Promise<JornadaLaboralResponseDto> {
    const creada = await this.servicio.crear(
      {
        nombre: dto.nombre,
        dias: dto.dias,
        horaInicio: dto.horaInicio ?? null,
        horaFin: dto.horaFin ?? null,
      },
      { usuarioId: usuario.usuarioId, rol: usuario.rol },
    );
    return aJornadaLaboralResponse(creada);
  }

  @Put(':id')
  @RequierePermiso('jornadas:administrar')
  async actualizar(
    @UsuarioActual() usuario: UsuarioAutenticado,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: GuardarJornadaLaboralDto,
  ): Promise<JornadaLaboralResponseDto> {
    const actualizada = await this.servicio.actualizar(
      id,
      {
        nombre: dto.nombre,
        dias: dto.dias,
        horaInicio: dto.horaInicio ?? null,
        horaFin: dto.horaFin ?? null,
      },
      { usuarioId: usuario.usuarioId, rol: usuario.rol },
    );
    return aJornadaLaboralResponse(actualizada);
  }

  @Patch(':id/activo')
  @RequierePermiso('jornadas:administrar')
  async cambiarActivo(
    @UsuarioActual() usuario: UsuarioAutenticado,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: CambiarActivoJornadaDto,
  ): Promise<JornadaLaboralResponseDto> {
    const jornada = await this.servicio.cambiarActivo(id, dto.activo, {
      usuarioId: usuario.usuarioId,
      rol: usuario.rol,
    });
    return aJornadaLaboralResponse(jornada);
  }
}
