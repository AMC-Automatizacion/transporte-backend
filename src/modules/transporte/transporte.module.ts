/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Asignación de transporte
 * Archivo: transporte.module.ts
 * Responsabilidad: Componer el submódulo logístico y publicar su servicio.
 * Desarrollador: Steven Matute
 * Fecha: 2026-08-06
 *
 * CTX-02 · Logística de Transporte. **Su responsabilidad son dos campos** de los nueve
 * formularios, y esa estrechez es deliberada: el análisis la señaló como la garantía de
 * que la DAF no vuelva a tocar el resto del operativo.
 *
 * IMPORTA TRES SUBMÓDULOS, todos por servicio publicado:
 *
 * | Módulo | Para qué |
 * |---|---|
 * | `operativos` | `consultarPendientesDeTransporte()` y `asignarTransporte()`, que es el contrato declarado en CLAUDE.md §4 |
 * | `talento-operativo` | `ElegibilidadService.verificarConductor()` (POL-02) |
 * | `cuadro-diario` | `exigirEscritura()`, para no tocar una jornada cerrada |
 *
 * NO ESCRIBE `t_operativo` POR SU CUENTA. `FlotaRepository` toca `t_conductor`,
 * `t_vehiculo` y `t_disponibilidad`; la columna del operativo la escribe su dueño. Es lo
 * que hace verdadero el cuarto nivel de la restricción.
 */

import { Module } from '@nestjs/common';

import { CuadroDiarioModule } from '../cuadro-diario/cuadro-diario.module';
import { OperativosModule } from '../operativos/operativos.module';
import { TalentoOperativoModule } from '../talento-operativo/talento-operativo.module';
import { FlotaService } from './application/flota.service';
import { TransporteService } from './application/transporte.service';
import { FlotaRepository } from './infrastructure/flota.repository';
import { AdministracionFlotaController } from './presentation/administracion-flota.controller';
import { TransporteController } from './presentation/transporte.controller';

@Module({
  imports: [OperativosModule, TalentoOperativoModule, CuadroDiarioModule],
  controllers: [TransporteController, AdministracionFlotaController],
  providers: [TransporteService, FlotaService, FlotaRepository],
  /** Lo consumirán M-18 (capacidad de flota) y M-24 (matriz consolidada). */
  exports: [TransporteService, FlotaService],
})
export class TransporteModule {}
