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
 * Los servicios se EXPORTAN porque otros submódulos los consumen por servicio
 * publicado, nunca por su repositorio:
 *
 * | Servicio | Quién lo consume |
 * |---|---|
 * | `ParametroPoliticaService` | `talento-operativo` (M-12) y las ventanas (M-08) |
 * | `FormulariosService` | `operativos` (M-14) para la definición del formulario |
 * | `CatalogosService` | `operativos` (M-14) para validar punto, tipo e institución |
 */

import { Module } from '@nestjs/common';

import { CatalogosService } from './application/catalogos.service';
import { FormulariosService } from './application/formularios.service';
import { ParametroPoliticaService } from './application/parametro-politica.service';
import { CatalogosRepository } from './infrastructure/catalogos.repository';
import { FormulariosRepository } from './infrastructure/formularios.repository';
import { ParametroPoliticaRepository } from './infrastructure/parametro-politica.repository';
import { AdministracionCatalogosController } from './presentation/administracion-catalogos.controller';
import { FormulariosController } from './presentation/formularios.controller';
import { ParametrosController } from './presentation/parametros.controller';
import { ZonalesController } from './presentation/zonales.controller';

@Module({
  controllers: [
    ParametrosController,
    FormulariosController,
    ZonalesController,
    AdministracionCatalogosController,
  ],
  providers: [
    ParametroPoliticaService,
    ParametroPoliticaRepository,
    FormulariosService,
    FormulariosRepository,
    CatalogosService,
    CatalogosRepository,
  ],
  exports: [ParametroPoliticaService, FormulariosService, CatalogosService],
})
export class ConfiguracionModule {}
