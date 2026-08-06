/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Módulo raíz
 * Archivo: app.module.ts
 * Responsabilidad: Componer los módulos del Cuadro de Colores Operativo.
 * Desarrollador: Steven Matute
 * Fecha: 2026-08-04
 */

import { Module } from '@nestjs/common';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { AuthModule } from './common/auth/auth.module';
import { CommonModule } from './common/common.module';
import { ConfiguracionModule } from './modules/configuracion/configuracion.module';
import { CuadroDiarioModule } from './modules/cuadro-diario/cuadro-diario.module';
import { OperativosModule } from './modules/operativos/operativos.module';
import { TalentoOperativoModule } from './modules/talento-operativo/talento-operativo.module';
import { TransporteModule } from './modules/transporte/transporte.module';
import { PrismaModule } from './prisma/prisma.module';

// Submódulo pendiente de la etapa E8 de docs/IMPLEMENTATION_GUIDE.md §6:
//   DocumentosModule
@Module({
  imports: [
    PrismaModule,
    CommonModule,
    AuthModule,
    ConfiguracionModule,
    TalentoOperativoModule,
    CuadroDiarioModule,
    OperativosModule,
    TransporteModule,
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
