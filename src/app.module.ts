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
import { TalentoOperativoModule } from './modules/talento-operativo/talento-operativo.module';
import { PrismaModule } from './prisma/prisma.module';

// Submódulos pendientes de las etapas E6 a E8 de docs/IMPLEMENTATION_GUIDE.md §6:
//   OperativosModule · TransporteModule · DocumentosModule
@Module({
  imports: [
    PrismaModule,
    CommonModule,
    AuthModule,
    ConfiguracionModule,
    TalentoOperativoModule,
    CuadroDiarioModule,
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
