/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Documentos
 * Archivo: documentos.module.ts
 * Responsabilidad: Componer el submódulo de entregables y publicar su servicio.
 * Desarrollador: Steven Matute
 * Fecha: 2026-08-06
 *
 * CTX-04 · Documentación Operativa. Produce lo que sale del sistema: la matriz para la
 * Dirección (M-19) y las órdenes de servicio individuales (M-20).
 *
 * IMPORTA TRES SUBMÓDULOS, todos por servicio publicado:
 *
 * | Módulo | Para qué |
 * |---|---|
 * | `cuadro-diario` | `obtenerPorFecha()`, para la cabecera y para exigir que la jornada exista |
 * | `configuracion` | `VentanaCargaService`, que dice si la ventana de un formulario vacío ya venció (RN-53) |
 * | `transporte` | `CapacidadFlotaService`, para el indicador de flota de la cabecera |
 *
 * Y TIENE REPOSITORIO PROPIO, de solo lectura. Es lo que el plan pide para M-19 y lo que
 * el caso 7 exige: la matriz se compone en tres consultas, y pedir los datos pieza por
 * pieza a otros submódulos produciría los cientos de consultas que se quieren evitar.
 */

import { Module } from '@nestjs/common';

import { ConfiguracionModule } from '../configuracion/configuracion.module';
import { CuadroDiarioModule } from '../cuadro-diario/cuadro-diario.module';
import { TransporteModule } from '../transporte/transporte.module';
import { MatrizConsolidadaService } from './application/matriz-consolidada.service';
import { OrdenServicioService } from './application/orden-servicio.service';
import { MatrizRepository } from './infrastructure/matriz.repository';
import { OrdenServicioRepository } from './infrastructure/orden-servicio.repository';
import { MatrizController } from './presentation/matriz.controller';
import { OrdenesServicioController } from './presentation/ordenes-servicio.controller';

@Module({
  imports: [CuadroDiarioModule, ConfiguracionModule, TransporteModule],
  controllers: [MatrizController, OrdenesServicioController],
  providers: [
    MatrizConsolidadaService,
    OrdenServicioService,
    MatrizRepository,
    OrdenServicioRepository,
  ],
  /** Lo consumirán las pantallas de M-25 y M-26. */
  exports: [MatrizConsolidadaService, OrdenServicioService],
})
export class DocumentosModule {}
