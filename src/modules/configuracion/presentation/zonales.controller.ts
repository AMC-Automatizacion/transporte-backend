/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Formularios y catálogos
 * Archivo: zonales.controller.ts
 * Responsabilidad: Exponer el catálogo de zonales administrativas.
 * Desarrollador: Steven Matute
 * Fecha: 2026-08-05
 *
 * RN-18. Las zonales se ofrecen SIEMPRE completas: las diez del Distrito más el
 * ámbito DMQ. No se filtran por formulario ni por operativo. El matrizador fue
 * explícito en las entrevistas: la lista no cambia de una pantalla a otra.
 *
 * Endpoint propio y no anidado bajo formularios porque el catálogo no depende de
 * ninguno: la pantalla lo consulta una vez y lo reutiliza.
 */

import { Controller, Get, UseGuards } from '@nestjs/common';

import { IdentidadGuard } from '../../../common/auth/guards/identidad.guard';
import { RolesGuard } from '../../../common/auth/guards/roles.guard';
import { CatalogosService } from '../application/catalogos.service';
import {
  aZonalResponse,
  type ZonalResponseDto,
} from './dto/catalogos-response.dto';

@Controller('zonales')
@UseGuards(IdentidadGuard, RolesGuard)
export class ZonalesController {
  constructor(private readonly catalogos: CatalogosService) {}

  @Get()
  async listar(): Promise<ZonalResponseDto[]> {
    const zonales = await this.catalogos.listarZonales();
    return zonales.map(aZonalResponse);
  }
}
