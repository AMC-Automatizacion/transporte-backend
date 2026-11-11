/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Reportes · generador
 * Archivo: generador.controller.ts
 * Responsabilidad: Exponer la configuración del generador, la estimación de filas, el centro de
 *                  descargas y las plantillas.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-10
 *
 * POR AHORA SOLO LA DIRECCIÓN: `AlgunReporteGuard` deja pasar a quien tiene al menos uno de los
 * cuatro permisos de reportes (hoy, solo DIRECTOR); cualquier otro rol recibe 403. El servicio
 * vuelve a exigir el permiso del tipo puntual en cada pedido, plantilla y descarga.
 *
 * Cada persona ve solo sus ejecuciones y sus plantillas: lo ajeno es 404. Un id que no es un uuid
 * también es 404, sin distinguirlo de uno que no existe.
 */

import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseIntPipe,
  ParseUUIDPipe,
  Post,
  Query,
  Res,
  StreamableFile,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';

import { UsuarioActual } from '../../../common/auth/decorators/usuario-actual.decorator';
import { IdentidadGuard } from '../../../common/auth/guards/identidad.guard';
import { PermisosGuard } from '../../../common/auth/guards/permisos.guard';
import type { UsuarioAutenticado } from '../../../common/auth/interfaces/usuario-autenticado.interface';
import { RecursoNoEncontradoError } from '../../../common/errors/errores-dominio';
import { EjecucionesReportesService } from '../application/ejecuciones-reportes.service';
import { GeneradorReportesService } from '../application/generador-reportes.service';
import { PlantillasReportesService } from '../application/plantillas-reportes.service';
import { AlgunReporteGuard } from './algun-reporte.guard';
import {
  CrearEjecucionDto,
  CrearPlantillaDto,
  EstimarReporteDto,
} from './dto/generador.dto';
import {
  aCentro,
  aEjecucion,
  aPlantilla,
  type CentroDescargasResponseDto,
  type ConfiguracionReportesResponseDto,
  type EjecucionResponseDto,
  type EstimacionResponseDto,
  type PlantillaResponseDto,
} from './dto/generador-response.dto';

/** Un id que no es uuid se responde como uno que no existe. */
const ID_EJECUCION = new ParseUUIDPipe({
  exceptionFactory: () =>
    new RecursoNoEncontradoError(
      'No encontramos ese reporte en su centro de descargas.',
    ),
});

@Controller('reportes')
@UseGuards(IdentidadGuard, PermisosGuard, AlgunReporteGuard)
export class GeneradorController {
  constructor(
    private readonly generador: GeneradorReportesService,
    private readonly ejecuciones: EjecucionesReportesService,
    private readonly plantillas: PlantillasReportesService,
  ) {}

  /** Topes, y de cada reporte que puede ver: alcance y catálogo de columnas. */
  @Get('configuracion')
  configuracion(
    @UsuarioActual() usuario: UsuarioAutenticado,
  ): Promise<ConfiguracionReportesResponseDto> {
    return this.generador.configuracion(usuario.roles);
  }

  /** Filas que tendría la tabla con esos filtros y un tamaño aproximado. */
  @Get('estimacion')
  estimacion(
    @Query() consulta: EstimarReporteDto,
    @UsuarioActual() usuario: UsuarioAutenticado,
  ): Promise<EstimacionResponseDto> {
    const { tipo, formato, columnas, ...filtros } = consulta;
    return this.generador.estimar({
      tipo,
      formato,
      filtros,
      columnas,
      roles: usuario.roles,
    });
  }

  // ─── Centro de descargas ───────────────────────────────────────────────────

  @Get('ejecuciones')
  async centro(
    @UsuarioActual() usuario: UsuarioAutenticado,
  ): Promise<CentroDescargasResponseDto> {
    return aCentro(await this.ejecuciones.centro(usuario));
  }

  /** Encola un reporte para segundo plano: 202, y aparece en el centro «En cola». */
  @Post('ejecuciones')
  @HttpCode(HttpStatus.ACCEPTED)
  async encolar(
    @Body() pedido: CrearEjecucionDto,
    @UsuarioActual() usuario: UsuarioAutenticado,
  ): Promise<EjecucionResponseDto> {
    const { plantillaId, repetir, ...resto } = pedido;
    return aEjecucion(
      await this.ejecuciones.encolar(resto, usuario, { plantillaId, repetir }),
    );
  }

  /** «Quitar caducados». Va antes que las rutas con `:id`. */
  @Post('ejecuciones/quitar-caducados')
  @HttpCode(HttpStatus.OK)
  async quitarCaducados(
    @UsuarioActual() usuario: UsuarioAutenticado,
  ): Promise<{ quitados: number }> {
    return { quitados: await this.ejecuciones.quitarCaducados(usuario) };
  }

  /** Marca como vistos los listos (al abrir el centro desde la campana). */
  @Post('ejecuciones/vistas')
  @HttpCode(HttpStatus.OK)
  async marcarVistas(
    @UsuarioActual() usuario: UsuarioAutenticado,
  ): Promise<{ marcadas: number }> {
    return { marcadas: await this.ejecuciones.marcarVistas(usuario) };
  }

  @Get('ejecuciones/:id/archivo')
  async descargar(
    @Param('id', ID_EJECUCION) id: string,
    @UsuarioActual() usuario: UsuarioAutenticado,
    @Res({ passthrough: true }) respuesta: Response,
  ): Promise<StreamableFile> {
    const archivo = await this.ejecuciones.descargar(id, usuario);
    respuesta.setHeader('Content-Type', archivo.tipoMime);
    respuesta.setHeader(
      'Content-Disposition',
      `attachment; filename="${archivo.nombre}"`,
    );
    return new StreamableFile(archivo.contenido);
  }

  @Post('ejecuciones/:id/reintentar')
  @HttpCode(HttpStatus.ACCEPTED)
  async reintentar(
    @Param('id', ID_EJECUCION) id: string,
    @UsuarioActual() usuario: UsuarioAutenticado,
  ): Promise<EjecucionResponseDto> {
    return aEjecucion(await this.ejecuciones.reintentar(id, usuario));
  }

  @Post('ejecuciones/:id/cancelar')
  @HttpCode(HttpStatus.OK)
  async cancelar(
    @Param('id', ID_EJECUCION) id: string,
    @UsuarioActual() usuario: UsuarioAutenticado,
  ): Promise<EjecucionResponseDto> {
    return aEjecucion(await this.ejecuciones.cancelar(id, usuario));
  }

  @Delete('ejecuciones/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  quitar(
    @Param('id', ID_EJECUCION) id: string,
    @UsuarioActual() usuario: UsuarioAutenticado,
  ): Promise<void> {
    return this.ejecuciones.quitar(id, usuario);
  }

  // ─── Plantillas ────────────────────────────────────────────────────────────

  @Get('plantillas')
  async listarPlantillas(
    @UsuarioActual() usuario: UsuarioAutenticado,
  ): Promise<PlantillaResponseDto[]> {
    return (await this.plantillas.listar(usuario)).map(aPlantilla);
  }

  @Post('plantillas')
  async crearPlantilla(
    @Body() nueva: CrearPlantillaDto,
    @UsuarioActual() usuario: UsuarioAutenticado,
  ): Promise<PlantillaResponseDto> {
    return aPlantilla(await this.plantillas.crear(nueva, usuario));
  }

  @Delete('plantillas/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  quitarPlantilla(
    @Param('id', ParseIntPipe) id: number,
    @UsuarioActual() usuario: UsuarioAutenticado,
  ): Promise<void> {
    return this.plantillas.quitar(id, usuario);
  }
}
