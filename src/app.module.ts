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
import { PrismaModule } from './prisma/prisma.module';

// Los seis submódulos del Cuadro de Colores se incorporan en las etapas E3 a E8 de
// docs/IMPLEMENTATION_GUIDE.md §6:
//   ConfiguracionModule · TalentoOperativoModule · CuadroDiarioModule
//   OperativosModule · TransporteModule · DocumentosModule · AuthModule
@Module({
  imports: [PrismaModule],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
