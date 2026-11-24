/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Campana de notificaciones
 * Archivo: campana.controller.ts
 * Responsabilidad: Servir a cada usuario SUS avisos y marcarlos leídos.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-12
 *
 * Sin permiso propio: cada quien lee solo lo suyo, por el `usuarioId` de la sesión, nunca por
 * un parámetro. No hay forma de pedir los avisos de otro.
 *
 * CICLO DE VIDA (2026-11-19): `GET /campana` devuelve el panel (7 días, máx. 50, con `sinLeer` y
 * `masAntiguas`); `GET /campana/todas` pagina todos los del usuario.
 *
 * PANEL COMPACTO (2026-11-23, `docs/PLAN-notificaciones-panel-compacto.md` §2.3 a §2.5): `GET /campana`
 * devuelve `{ atencion, hoy, anteriores, masEnVerTodas, sinLeer }`; `GET /campana/todas` filtra por
 * tipo, departamento, estado y fecha de jornada y agrupa por semana; marcar leídas pasa a `PATCH`
 * (`/campana/:id/leida`, una; `/campana/leidas`, todas o `ids`). El `POST /campana/leidas` se retiró.
 */

import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  Patch,
  Query,
  UseGuards,
} from '@nestjs/common';

import { UsuarioActual } from '../../../common/auth/decorators/usuario-actual.decorator';
import { IdentidadGuard } from '../../../common/auth/guards/identidad.guard';
import type { UsuarioAutenticado } from '../../../common/auth/interfaces/usuario-autenticado.interface';
import { MarcarLeidasDto } from './dto/marcar-leidas.dto';
import { PaginaCampanaDto } from './dto/pagina-campana.dto';
import type {
  PaginaCampana,
  PanelCampana,
} from '../application/agrupacion-campana';
import { NotificacionesService } from '../application/notificaciones.service';

@Controller('campana')
@UseGuards(IdentidadGuard)
export class CampanaController {
  constructor(private readonly notificaciones: NotificacionesService) {}

  @Get()
  async listar(
    @UsuarioActual() usuario: UsuarioAutenticado,
  ): Promise<PanelCampana> {
    return this.notificaciones.listar(usuario.usuarioId);
  }

  @Get('todas')
  async todas(
    @UsuarioActual() usuario: UsuarioAutenticado,
    @Query() consulta: PaginaCampanaDto,
  ): Promise<PaginaCampana> {
    const { pagina, tamano, tipo, departamento, estado, fechaJornada } =
      consulta;
    return this.notificaciones.todas(
      usuario.usuarioId,
      { tipo, departamento, estado, fechaJornada },
      pagina,
      tamano,
    );
  }

  @Patch('leidas')
  @HttpCode(200)
  async marcarLeidas(
    @UsuarioActual() usuario: UsuarioAutenticado,
    @Body() cuerpo: MarcarLeidasDto = {},
  ): Promise<{ marcadas: number }> {
    // Sin `ids`, todas; con `ids`, solo esas, y siempre del propio usuario (2026-11-13).
    return this.notificaciones.marcarLeidas(usuario.usuarioId, cuerpo?.ids);
  }

  /** Una, del propio usuario: la de la fila pulsada (2026-11-23). Ajena o inexistente: 404. */
  @Patch(':id/leida')
  @HttpCode(200)
  async marcarLeida(
    @UsuarioActual() usuario: UsuarioAutenticado,
    @Param('id', ParseIntPipe) id: number,
  ): Promise<{ marcadas: number }> {
    return this.notificaciones.marcarLeida(usuario.usuarioId, id);
  }
}
