/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Estado del servicio
 * Archivo: app.service.ts
 * Responsabilidad: Resolver la respuesta del punto de comprobación del servicio.
 * Desarrollador: Steven Matute
 * Fecha: 2026-08-04
 */

import { Injectable } from '@nestjs/common';

@Injectable()
export class AppService {
  obtenerEstado(): { servicio: string; estado: string } {
    return { servicio: 'transporte-backend', estado: 'operativo' };
  }
}
