/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Ventanas de carga
 * Archivo: ventanas.controller.ts
 * Responsabilidad: Exponer el estado de la ventana del rol que consulta.
 * Desarrollador: Steven Matute
 * Fecha: 2026-08-05
 *
 * DEVUELVE LA VENTANA PROPIA, NO LA QUE SE PIDA. El rol sale de la identidad resuelta
 * por la guarda, no de un parámetro: si viniera en la petición, cualquiera podría
 * consultar el horario de otro departamento, y el aislamiento de información es el
 * requisito que originó el encargo.
 *
 * Lo consumirá el hook `useVentanaCarga` de M-21 para que la interfaz avise ANTES de
 * capturar un operativo, en lugar de dejar que el funcionario descubra la ventana
 * cerrada al guardar. La guarda sigue siendo la que decide; esto solo se anticipa.
 */

import { Controller, Get, UseGuards } from '@nestjs/common';

import { UsuarioActual } from '../../../common/auth/decorators/usuario-actual.decorator';
import { IdentidadGuard } from '../../../common/auth/guards/identidad.guard';
import { RolesGuard } from '../../../common/auth/guards/roles.guard';
import type { UsuarioAutenticado } from '../../../common/auth/interfaces/usuario-autenticado.interface';
import { VentanaCargaService } from '../application/ventana-carga.service';
import {
  aVentanaEstadoResponse,
  type VentanaEstadoResponseDto,
} from './dto/ventana.dto';

@Controller('ventanas')
@UseGuards(IdentidadGuard, RolesGuard)
export class VentanasController {
  constructor(private readonly ventanas: VentanaCargaService) {}

  @Get('estado')
  async estado(
    @UsuarioActual() usuario: UsuarioAutenticado,
  ): Promise<VentanaEstadoResponseDto> {
    return aVentanaEstadoResponse(
      await this.ventanas.obtenerEstado(usuario.rol),
    );
  }
}
