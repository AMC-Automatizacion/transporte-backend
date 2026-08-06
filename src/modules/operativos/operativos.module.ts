/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Operativos
 * Archivo: operativos.module.ts
 * Responsabilidad: Componer el núcleo del cuadro y publicar su servicio.
 * Desarrollador: Steven Matute
 * Fecha: 2026-08-06
 *
 * CTX-01 · Planificación Operativa, segunda mitad. El cuadro gobierna el ciclo de vida
 * de la jornada (M-13) y aquí viven los operativos, que **no cuelgan de ese agregado**
 * (HAL-02): tres departamentos escriben en paralelo y competirían por la misma fila.
 *
 * IMPORTA DOS SUBMÓDULOS, ambos por servicio publicado:
 *
 * | Módulo | Para qué |
 * |---|---|
 * | `configuracion` | `FormulariosService`, `CatalogosService` y `ParametroPoliticaService` |
 * | `cuadro-diario` | `CuadroDiarioService.exigirEscritura()`, que dice si la jornada admite cambios |
 *
 * NO IMPORTA `talento-operativo`. Las reglas de descanso entran con la asignación de
 * personal, en M-15. Traerlas antes las pondría a mano de un módulo que no debe
 * conocerlas (regla 1 de CLAUDE.md).
 */

import { Module } from '@nestjs/common';

import { ConfiguracionModule } from '../configuracion/configuracion.module';
import { CuadroDiarioModule } from '../cuadro-diario/cuadro-diario.module';
import { GeneradorIdentificadorService } from './application/generador-identificador.service';
import { OperativosService } from './application/operativos.service';
import { OperativosRepository } from './infrastructure/operativos.repository';
import { OperativosController } from './presentation/operativos.controller';

@Module({
  imports: [ConfiguracionModule, CuadroDiarioModule],
  controllers: [OperativosController],
  providers: [
    OperativosService,
    GeneradorIdentificadorService,
    OperativosRepository,
  ],
  /** Lo consumirán M-15, M-17 y M-19 para asignar personal, transporte y apoyo. */
  exports: [OperativosService],
})
export class OperativosModule {}
