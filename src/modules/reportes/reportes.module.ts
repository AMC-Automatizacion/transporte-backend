/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Reportes
 * Archivo: reportes.module.ts
 * Responsabilidad: Componer el submódulo de reportes: consultas de solo lectura, generador y centro
 *                  de descargas.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-09
 *
 * CTX-07 · Reportes. Cuatro reportes —Operativos, Personal y carga, Transporte y Zonas— que no
 * escriben nada en el cuadro. Desde el 2026-11-10 los exporta un generador (columnas, plantillas,
 * PDF/Excel/CSV) con su centro de descargas: solo escribe sus propias tablas `t_reporte_*`. Importa UN submódulo, por servicio publicado:
 *
 * | Módulo | Para qué |
 * |---|---|
 * | `configuracion` | `FormulariosService.obtenerPermitidos` (el alcance, RN-48) y `ParametroPoliticaService` (el tope de días) |
 *
 * Las reglas de dominio que reutiliza (`esLoteDeRegistro`, `pideVehiculoDaf`) son funciones puras
 * de `operativos/domain`, como ya hacen `transporte` y `documentos`; también `nivelPorOperativos`
 * (talento-operativo), la huella de la hoja de ruta y `franjaDe` (transporte) y el membrete de
 * `documentos`. La auditoría de las exportaciones es la común (`AuditoriaService`, global). Tiene repositorio propio de
 * solo lectura, como la Matriz: leer pieza a pieza de otros submódulos sería una consulta por fila.
 */

import { Module } from '@nestjs/common';

import { ConfiguracionModule } from '../configuracion/configuracion.module';
import { AlcanceReportesService } from './application/alcance-reportes.service';
import { CaducidadReportesService } from './application/caducidad-reportes.service';
import { EjecucionesReportesService } from './application/ejecuciones-reportes.service';
import { GeneradorReportesService } from './application/generador-reportes.service';
import { PlantillasReportesService } from './application/plantillas-reportes.service';
import { ReportesService } from './application/reportes.service';
import { TrabajadorReportesService } from './application/trabajador-reportes.service';
import { AlmacenReportes } from './infrastructure/almacen-reportes';
import { EjecucionesRepository } from './infrastructure/ejecuciones.repository';
import { PlantillasRepository } from './infrastructure/plantillas.repository';
import { ReportesRepository } from './infrastructure/reportes.repository';
import { AlgunReporteGuard } from './presentation/algun-reporte.guard';
import { GeneradorController } from './presentation/generador.controller';
import { ReportesController } from './presentation/reportes.controller';

@Module({
  imports: [ConfiguracionModule],
  controllers: [ReportesController, GeneradorController],
  providers: [
    ReportesService,
    AlcanceReportesService,
    ReportesRepository,
    // Generador y centro de descargas (2026-11-10).
    GeneradorReportesService,
    EjecucionesReportesService,
    PlantillasReportesService,
    TrabajadorReportesService,
    CaducidadReportesService,
    AlmacenReportes,
    EjecucionesRepository,
    PlantillasRepository,
    AlgunReporteGuard,
  ],
})
export class ReportesModule {}
