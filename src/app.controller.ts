/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Estado del servicio
 * Archivo: app.controller.ts
 * Responsabilidad: Exponer el punto de comprobación de que el servicio responde.
 * Desarrollador: Steven Matute
 * Fecha: 2026-08-04
 */

import { Controller, Get } from '@nestjs/common';
import { AppService } from './app.service';

@Controller()
export class AppController {
  constructor(private readonly appService: AppService) {}

  @Get('estado')
  obtenerEstado(): { servicio: string; estado: string } {
    return this.appService.obtenerEstado();
  }
}
