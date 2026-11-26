/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Campana de notificaciones
 * Archivo: campana.module.ts
 * Responsabilidad: Agrupar los avisos de la campana y ofrecer su servicio a quien los emite.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-12
 */

import { Module } from '@nestjs/common';

import { ConfiguracionModule } from '../configuracion/configuracion.module';
import { NotificacionesService } from './application/notificaciones.service';
import { RetencionNotificacionesService } from './application/retencion-notificaciones.service';
import { NotificacionesRepository } from './infrastructure/notificaciones.repository';
import { CampanaController } from './presentation/campana.controller';

@Module({
  // La retención lee su parámetro (`NOTIFICACIONES_RETENCION_DIAS`, 2026-11-23).
  imports: [ConfiguracionModule],
  controllers: [CampanaController],
  providers: [
    NotificacionesService,
    NotificacionesRepository,
    RetencionNotificacionesService,
  ],
  exports: [NotificacionesService],
})
export class CampanaModule {}
