/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Configuración institucional
 * Archivo: configuracion.module.ts
 * Responsabilidad: Componer el submódulo de configuración y publicar sus servicios.
 * Desarrollador: Steven Matute
 * Fecha: 2026-08-05
 *
 * CTX-05 · Configuración Institucional. Define el marco normativo del cuadro para
 * que se modifique sin intervención técnica.
 *
 * `ParametroPoliticaService` se EXPORTA porque lo consumen otros submódulos por
 * servicio publicado, nunca por su repositorio: `talento-operativo` para las
 * políticas de descanso (M-12) y este mismo submódulo para las ventanas (M-08).
 */

import { Module } from '@nestjs/common';

import { ParametroPoliticaService } from './application/parametro-politica.service';
import { ParametroPoliticaRepository } from './infrastructure/parametro-politica.repository';
import { ParametrosController } from './presentation/parametros.controller';

@Module({
  controllers: [ParametrosController],
  providers: [ParametroPoliticaService, ParametroPoliticaRepository],
  exports: [ParametroPoliticaService],
})
export class ConfiguracionModule {}
