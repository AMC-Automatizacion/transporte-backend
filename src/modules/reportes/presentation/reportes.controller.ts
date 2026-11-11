/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Reportes
 * Archivo: reportes.controller.ts
 * Responsabilidad: Exponer los reportes de solo lectura y sus exportaciones, cada uno con su permiso.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-09
 *
 * UN PERMISO POR REPORTE (`reportes:operativos`, …), el mismo para verlo y para exportarlo. El
 * permiso abre el reporte; QUÉ formularios entran lo decide el servicio con los roles de la sesión
 * (`usuario.roles`, la unión), nunca el cuerpo ni la consulta: un `formularioId` ajeno es 403.
 *
 * POR AHORA SOLO LA DIRECCIÓN: hace falta el rol DIRECTOR (`AlgunReporteGuard`, 2026-11-10) además
 * del permiso de cada ruta; cualquier otro rol recibe 403, aunque «Permisos por rol» le conceda un
 * reporte. Con DIRECTOR entre sus roles, el alcance es toda la AMC aunque tenga además un rol
 * departamental. El recorte por formularios (`obtenerPermitidos`) sigue construido para cuando se
 * abra a otros roles.
 *
 * DESCARGAR AHORA: `GET /reportes/:tipo/{pdf|xlsx|csv}`, con los mismos filtros y `columnas` en
 * orden (generador, 2026-11-10). Hasta 31 días; el archivo también queda en el centro de descargas.
 * Se declaran por reporte (y no con `:tipo` libre) para que cada ruta lleve su `@RequierePermiso`.
 * La configuración del generador, la estimación de filas y el centro de descargas viven en
 * `generador.controller.ts`.
 *
 * SIN `VentanaCargaGuard`: es una consulta, y se revisa a cualquier hora.
 */

import {
  Controller,
  Get,
  Param,
  Query,
  Res,
  StreamableFile,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';

import { RequierePermiso } from '../../../common/auth/decorators/requiere-permiso.decorator';
import { UsuarioActual } from '../../../common/auth/decorators/usuario-actual.decorator';
import { IdentidadGuard } from '../../../common/auth/guards/identidad.guard';
import { PermisosGuard } from '../../../common/auth/guards/permisos.guard';
import type { UsuarioAutenticado } from '../../../common/auth/interfaces/usuario-autenticado.interface';
import { EjecucionesReportesService } from '../application/ejecuciones-reportes.service';
import type { FormatoExportacion } from '../application/generador-reportes.service';
import type { TipoReporte } from '../application/politicas/alcance-reporte';
import { ReportesService } from '../application/reportes.service';
import { FiltrosReporteDto } from './dto/filtros-reporte.dto';
import { DescargarAhoraDto } from './dto/generador.dto';
import {
  aReporte,
  type ReporteOperativosResponseDto,
  type ReportePersonalResponseDto,
  type ReporteTransporteResponseDto,
  type ReporteZonasResponseDto,
} from './dto/reportes-response.dto';
import { AlgunReporteGuard } from './algun-reporte.guard';
import { FormatoExportacionPipe } from './formato-exportacion.pipe';

@Controller('reportes')
@UseGuards(IdentidadGuard, PermisosGuard, AlgunReporteGuard)
export class ReportesController {
  constructor(
    private readonly reportes: ReportesService,
    private readonly ejecuciones: EjecucionesReportesService,
  ) {}

  /** Operativos del periodo: indicadores, por día y departamento, y por formulario. */
  @Get('operativos')
  @RequierePermiso('reportes:operativos')
  async operativos(
    @Query() filtros: FiltrosReporteDto,
    @UsuarioActual() usuario: UsuarioAutenticado,
  ): Promise<ReporteOperativosResponseDto> {
    return aReporte(await this.reportes.operativos(filtros, usuario.roles));
  }

  /** Personal y carga: por persona, con la regla de carga semanal. */
  @Get('personal')
  @RequierePermiso('reportes:personal')
  async personal(
    @Query() filtros: FiltrosReporteDto,
    @UsuarioActual() usuario: UsuarioAutenticado,
  ): Promise<ReportePersonalResponseDto> {
    return aReporte(await this.reportes.personal(filtros, usuario.roles));
  }

  /** Transporte: solicitudes por registro y una fila por placa. */
  @Get('transporte')
  @RequierePermiso('reportes:transporte')
  async transporte(
    @Query() filtros: FiltrosReporteDto,
    @UsuarioActual() usuario: UsuarioAutenticado,
  ): Promise<ReporteTransporteResponseDto> {
    return aReporte(await this.reportes.transporte(filtros, usuario.roles));
  }

  /** Zonas: operativos y personas por zona de la ciudad. */
  @Get('zonas')
  @RequierePermiso('reportes:zonas')
  async zonas(
    @Query() filtros: FiltrosReporteDto,
    @UsuarioActual() usuario: UsuarioAutenticado,
  ): Promise<ReporteZonasResponseDto> {
    return aReporte(await this.reportes.zonas(filtros, usuario.roles));
  }

  @Get('operativos/:formato')
  @RequierePermiso('reportes:operativos')
  exportarOperativos(
    @Param('formato', FormatoExportacionPipe) formato: FormatoExportacion,
    @Query() filtros: DescargarAhoraDto,
    @UsuarioActual() usuario: UsuarioAutenticado,
    @Res({ passthrough: true }) respuesta: Response,
  ): Promise<StreamableFile> {
    return this.exportar('operativos', formato, filtros, usuario, respuesta);
  }

  @Get('personal/:formato')
  @RequierePermiso('reportes:personal')
  exportarPersonal(
    @Param('formato', FormatoExportacionPipe) formato: FormatoExportacion,
    @Query() filtros: DescargarAhoraDto,
    @UsuarioActual() usuario: UsuarioAutenticado,
    @Res({ passthrough: true }) respuesta: Response,
  ): Promise<StreamableFile> {
    return this.exportar('personal', formato, filtros, usuario, respuesta);
  }

  @Get('transporte/:formato')
  @RequierePermiso('reportes:transporte')
  exportarTransporte(
    @Param('formato', FormatoExportacionPipe) formato: FormatoExportacion,
    @Query() filtros: DescargarAhoraDto,
    @UsuarioActual() usuario: UsuarioAutenticado,
    @Res({ passthrough: true }) respuesta: Response,
  ): Promise<StreamableFile> {
    return this.exportar('transporte', formato, filtros, usuario, respuesta);
  }

  @Get('zonas/:formato')
  @RequierePermiso('reportes:zonas')
  exportarZonas(
    @Param('formato', FormatoExportacionPipe) formato: FormatoExportacion,
    @Query() filtros: DescargarAhoraDto,
    @UsuarioActual() usuario: UsuarioAutenticado,
    @Res({ passthrough: true }) respuesta: Response,
  ): Promise<StreamableFile> {
    return this.exportar('zonas', formato, filtros, usuario, respuesta);
  }

  /** La descarga, con nombre propio: el archivo se archiva por su reporte y periodo. */
  private async exportar(
    tipo: TipoReporte,
    formato: FormatoExportacion,
    consulta: DescargarAhoraDto,
    usuario: UsuarioAutenticado,
    respuesta: Response,
  ): Promise<StreamableFile> {
    const { columnas, plantillaId, repetir, ...filtros } = consulta;
    const archivo = await this.ejecuciones.descargarAhora(
      { tipo, formato, filtros, columnas },
      usuario,
      { plantillaId, repetir },
    );
    respuesta.setHeader('Content-Type', archivo.tipoMime);
    respuesta.setHeader(
      'Content-Disposition',
      `attachment; filename="${archivo.nombre}"`,
    );
    return new StreamableFile(archivo.contenido);
  }
}
