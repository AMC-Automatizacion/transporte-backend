/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Zonas de la ciudad
 * Archivo: zonas-ciudad.controller.ts
 * Responsabilidad: Exponer la administración de las zonas de la ciudad (t_zonal).
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-05
 *
 * Mismo permiso que Catálogos del cuadro (`catalogos:administrar`): quien administra las zonales de
 * cada formulario administra también la tabla de la que salen. La lectura pública de las zonas
 * sigue en `GET /zonales` (`zonales.controller.ts`), que solo pide sesión.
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
  Put,
  UseGuards,
} from '@nestjs/common';

import { RequierePermiso } from '../../../common/auth/decorators/requiere-permiso.decorator';
import { UsuarioActual } from '../../../common/auth/decorators/usuario-actual.decorator';
import { IdentidadGuard } from '../../../common/auth/guards/identidad.guard';
import { PermisosGuard } from '../../../common/auth/guards/permisos.guard';
import type { UsuarioAutenticado } from '../../../common/auth/interfaces/usuario-autenticado.interface';
import {
  ZonasCiudadService,
  type AutorZona,
} from '../application/zonas-ciudad.service';
import {
  ActualizarZonaCiudadDto,
  aZonaCiudadResponse,
  CrearZonaCiudadDto,
  type ZonaCiudadResponseDto,
} from './dto/zona-ciudad.dto';

const autorDe = (usuario: UsuarioAutenticado): AutorZona => ({
  usuarioId: usuario.usuarioId,
  rol: usuario.rol,
});

@Controller('administracion/zonas')
@UseGuards(IdentidadGuard, PermisosGuard)
@RequierePermiso('catalogos:administrar')
export class ZonasCiudadController {
  constructor(private readonly servicio: ZonasCiudadService) {}

  /** Todas, activas e inactivas, con su uso y lo que se puede hacer con cada una. */
  @Get()
  async listar(): Promise<ZonaCiudadResponseDto[]> {
    return (await this.servicio.listar()).map(aZonaCiudadResponse);
  }

  @Post()
  async crear(
    @UsuarioActual() usuario: UsuarioAutenticado,
    @Body() dto: CrearZonaCiudadDto,
  ): Promise<ZonaCiudadResponseDto> {
    return aZonaCiudadResponse(
      await this.servicio.crear(
        { nombre: dto.nombre, sector: dto.sector, orden: dto.orden },
        autorDe(usuario),
      ),
    );
  }

  @Put(':id')
  async actualizar(
    @UsuarioActual() usuario: UsuarioAutenticado,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: ActualizarZonaCiudadDto,
  ): Promise<ZonaCiudadResponseDto> {
    return aZonaCiudadResponse(
      await this.servicio.actualizar(
        id,
        { nombre: dto.nombre, sector: dto.sector, orden: dto.orden },
        autorDe(usuario),
      ),
    );
  }

  /** Baja lógica. 409 `CATALOGO_EN_USO` si algún formulario la tiene activa. */
  @Delete(':id')
  @HttpCode(HttpStatus.OK)
  async desactivar(
    @UsuarioActual() usuario: UsuarioAutenticado,
    @Param('id', ParseIntPipe) id: number,
  ): Promise<ZonaCiudadResponseDto> {
    return aZonaCiudadResponse(
      await this.servicio.desactivar(id, autorDe(usuario)),
    );
  }

  @Post(':id/reactivar')
  async reactivar(
    @UsuarioActual() usuario: UsuarioAutenticado,
    @Param('id', ParseIntPipe) id: number,
  ): Promise<ZonaCiudadResponseDto> {
    return aZonaCiudadResponse(
      await this.servicio.reactivar(id, autorDe(usuario)),
    );
  }

  /** Borrado definitivo, como el `/permanente` de Catálogos. 409 `CATALOGO_EN_USO` si tiene algún uso. */
  @Delete(':id/permanente')
  @HttpCode(HttpStatus.OK)
  async eliminar(
    @UsuarioActual() usuario: UsuarioAutenticado,
    @Param('id', ParseIntPipe) id: number,
  ): Promise<{ id: number; mensaje: string }> {
    const nombre = await this.servicio.eliminar(id, autorDe(usuario));
    return { id, mensaje: `Se eliminó la zona «${nombre}».` };
  }
}
