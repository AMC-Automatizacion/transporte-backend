/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Parámetros de política
 * Archivo: parametros.controller.ts
 * Responsabilidad: Exponer la consulta y la modificación de los umbrales de política.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-08-05
 *
 * Sin reglas de negocio y sin acceso a datos: recibe, delega y devuelve.
 *
 * NO LLEVA VentanaCargaGuard, y es deliberado. La ventana de carga gobierna la
 * jornada del cuadro —quién puede registrar operativos y hasta qué hora—, no la
 * administración del sistema. Además, aplicarla aquí crearía un cepo: si alguna vez
 * se activara la ventana del ADMINISTRADOR_DMIP, quedaría sin poder abrir la pantalla que
 * configura precisamente las ventanas, y no habría forma de recuperarse desde la
 * aplicación.
 */

import { Body, Controller, Get, Param, Put, UseGuards } from '@nestjs/common';
import { RolDepartamental } from '@prisma/client';

import { Roles } from '../../../common/auth/decorators/roles.decorator';
import { UsuarioActual } from '../../../common/auth/decorators/usuario-actual.decorator';
import { IdentidadGuard } from '../../../common/auth/guards/identidad.guard';
import { RolesGuard } from '../../../common/auth/guards/roles.guard';
import type { UsuarioAutenticado } from '../../../common/auth/interfaces/usuario-autenticado.interface';
import { ParametroPoliticaService } from '../application/parametro-politica.service';
import {
  aParametroResponse,
  type ParametroResponseDto,
} from './dto/parametro-response.dto';
import { ActualizarParametroDto } from './dto/actualizar-parametro.dto';

/** PER · La configuración de política es exclusiva del ADMINISTRADOR_DMIP. */
@Controller('parametros')
@UseGuards(IdentidadGuard, RolesGuard)
@Roles(RolDepartamental.ADMINISTRADOR_DMIP, RolDepartamental.ADMINISTRADOR)
export class ParametrosController {
  constructor(private readonly servicio: ParametroPoliticaService) {}

  @Get()
  async listar(): Promise<ParametroResponseDto[]> {
    const parametros = await this.servicio.listar();
    return parametros.map(aParametroResponse);
  }

  @Get(':clave')
  async obtener(@Param('clave') clave: string): Promise<ParametroResponseDto> {
    return aParametroResponse(await this.servicio.obtener(clave));
  }

  @Put(':clave')
  async actualizar(
    @Param('clave') clave: string,
    @Body() dto: ActualizarParametroDto,
    @UsuarioActual() usuario: UsuarioAutenticado,
  ): Promise<ParametroResponseDto> {
    const actualizado = await this.servicio.actualizar(
      clave,
      dto.valor,
      usuario.usuarioId,
    );
    return aParametroResponse(actualizado);
  }
}
