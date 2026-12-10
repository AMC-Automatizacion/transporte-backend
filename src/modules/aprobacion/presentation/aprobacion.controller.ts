/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Aprobación de la Jornada del Día
 * Archivo: aprobacion.controller.ts
 * Responsabilidad: Exponer el estado, las acciones, las observaciones y el historial de la
 *   aprobación de la jornada de un departamento.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-12
 *
 * `jornada:ver` en la clase: quien no ve la jornada no la aprueba ni la envía. QUIÉN PUEDE CADA
 * ACCIÓN lo decide el servicio por rol y departamento (403), y SI EL ESTADO LA ADMITE, la política
 * (409). Aquí solo se valida la forma del pedido.
 */

import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { RolDepartamental } from '@prisma/client';

import { RequierePermiso } from '../../../common/auth/decorators/requiere-permiso.decorator';
import { UsuarioActual } from '../../../common/auth/decorators/usuario-actual.decorator';
import { IdentidadGuard } from '../../../common/auth/guards/identidad.guard';
import { PermisosGuard } from '../../../common/auth/guards/permisos.guard';
import type { UsuarioAutenticado } from '../../../common/auth/interfaces/usuario-autenticado.interface';
import { ValidacionError } from '../../../common/errors/errores-dominio';
import {
  AprobacionJornadaService,
  type EstadoAprobacionVista,
  type EventoHistorial,
} from '../application/aprobacion-jornada.service';
import type { AccionPedida } from '../domain/politica-aprobacion';
import {
  AccionAprobacionDto,
  ObservacionOperativoDto,
} from './dto/aprobacion.dto';

const ACCIONES: readonly AccionPedida[] = [
  'enviar',
  'retirar',
  'aprobar',
  'devolver',
  'reabrir',
];

@Controller('jornada')
@UseGuards(IdentidadGuard, PermisosGuard)
@RequierePermiso('jornada:ver')
export class AprobacionController {
  constructor(private readonly aprobacion: AprobacionJornadaService) {}

  /** El estado de la jornada del departamento: la barra de la pantalla. */
  @Get(':fecha/aprobacion')
  async estado(
    @Param('fecha') fecha: string,
    @Query('departamento') departamento: string,
  ): Promise<EstadoAprobacionVista> {
    return this.aprobacion.vista(
      exigirFecha(fecha),
      exigirDepartamento(departamento),
    );
  }

  /** La línea de tiempo: envíos, retiros, devoluciones y aprobaciones. */
  @Get(':fecha/aprobacion/historial')
  async historial(
    @Param('fecha') fecha: string,
    @Query('departamento') departamento: string,
  ): Promise<EventoHistorial[]> {
    return this.aprobacion.historial(
      exigirFecha(fecha),
      exigirDepartamento(departamento),
    );
  }

  /** Enviar, retirar, aprobar, devolver o reabrir (2026-11-18). */
  @Post(':fecha/aprobacion/:accion')
  @HttpCode(200)
  async ejecutar(
    @Param('fecha') fecha: string,
    @Param('accion') accion: string,
    @Body() cuerpo: AccionAprobacionDto,
    @UsuarioActual() usuario: UsuarioAutenticado,
  ): Promise<EstadoAprobacionVista> {
    if (!ACCIONES.includes(accion as AccionPedida)) {
      throw new ValidacionError(
        'La acción admite enviar, retirar, aprobar, devolver o reabrir.',
        { accion },
      );
    }
    return this.aprobacion.ejecutar(
      exigirFecha(fecha),
      cuerpo.departamento,
      accion as AccionPedida,
      cuerpo.comentario ?? null,
      usuario,
      cuerpo.asignacionIds ?? null,
      cuerpo.alertas ?? null,
    );
  }

  /** El Aprobador observa un operativo durante la revisión. */
  @Post(':fecha/aprobacion-observaciones')
  @HttpCode(200)
  async observar(
    @Param('fecha') fecha: string,
    @Body() cuerpo: ObservacionOperativoDto,
    @UsuarioActual() usuario: UsuarioAutenticado,
  ): Promise<EstadoAprobacionVista> {
    return this.aprobacion.observar(
      exigirFecha(fecha),
      cuerpo.departamento,
      cuerpo.operativoId,
      cuerpo.texto,
      usuario,
      cuerpo.funcionarioId ?? null,
    );
  }

  /** Quien llena marca resuelta una observación de la devolución. */
  @Patch('aprobacion-observaciones/:id/resuelta')
  async resolver(
    @Param('id', ParseIntPipe) id: number,
    @UsuarioActual() usuario: UsuarioAutenticado,
  ): Promise<{ resuelta: true }> {
    return this.aprobacion.resolver(id, usuario);
  }
}

function exigirDepartamento(texto: string): RolDepartamental {
  if (!Object.values(RolDepartamental).includes(texto as RolDepartamental)) {
    throw new ValidacionError('El departamento no es válido.', {
      departamento: texto,
    });
  }
  return texto as RolDepartamental;
}

/** `@db.Date` se lee en UTC, como en el resto de rutas por fecha. */
function exigirFecha(texto: string): Date {
  const partes = /^(\d{4})-(\d{2})-(\d{2})$/.exec(texto);
  if (!partes) {
    throw new ValidacionError(
      `«${texto}» no es una fecha válida. Se escribe como AAAA-MM-DD.`,
      { fecha: texto },
    );
  }
  const [, anio, mes, dia] = partes.map(Number);
  const fecha = new Date(Date.UTC(anio, mes - 1, dia));
  if (
    fecha.getUTCFullYear() !== anio ||
    fecha.getUTCMonth() !== mes - 1 ||
    fecha.getUTCDate() !== dia
  ) {
    throw new ValidacionError(`La fecha ${texto} no existe.`, {
      fecha: texto,
    });
  }
  return fecha;
}
