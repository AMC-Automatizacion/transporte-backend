/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Aprobación de la Jornada del Día
 * Archivo: aprobacion.module.ts
 * Responsabilidad: Agrupar el flujo de aprobación y ofrecerlo a la jornada, la matriz, el
 *   cierre del cuadro y el bloqueo de las escrituras.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-12
 *
 * NO IMPORTA `CuadroDiarioModule`: ese módulo lo importa a él (el cierre pregunta por los
 * departamentos sin aprobar, y cada escritura por el bloqueo). El cuadro se lee por su fecha en
 * el repositorio propio.
 */

import { Module } from '@nestjs/common';

import { CampanaModule } from '../campana/campana.module';
import { ConfiguracionModule } from '../configuracion/configuracion.module';
import { AprobacionJornadaService } from './application/aprobacion-jornada.service';
import { AprobacionRepository } from './infrastructure/aprobacion.repository';
import { AprobacionController } from './presentation/aprobacion.controller';
import { ReconciliarAprobacionInterceptor } from './presentation/reconciliar-aprobacion.interceptor';

@Module({
  imports: [ConfiguracionModule, CampanaModule],
  controllers: [AprobacionController],
  providers: [
    AprobacionJornadaService,
    AprobacionRepository,
    ReconciliarAprobacionInterceptor,
  ],
  exports: [AprobacionJornadaService, ReconciliarAprobacionInterceptor],
})
export class AprobacionModule {}
