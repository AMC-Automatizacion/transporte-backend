/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Asignación de transporte
 * Archivo: transporte.controller.ts
 * Responsabilidad: Exponer la asignación logística de la DAF.
 * Desarrollador: Steven Matute
 * Fecha: 2026-08-06
 *
 * PRIMER NIVEL DE LA RESTRICCIÓN DE LA DAF: **endpoints propios**.
 *
 * La asignación no es un `PATCH` más sobre `/operativos/:id` con un rol distinto: vive
 * bajo `/transporte`, con `@Roles(DAF)`. Compartir la ruta con la edición departamental
 * dejaría que un solo descuido en el DTO o en la guarda abriera todo el operativo a un
 * rol que solo debe escribir dos campos.
 *
 * La consulta de pendientes la comparte con el `DIRECTOR`, que revisa lo que falta antes
 * de cerrar la jornada. Escribir, solo la DAF.
 */

import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Query,
  UseGuards,
} from '@nestjs/common';
import { RolDepartamental } from '@prisma/client';

import { Roles } from '../../../common/auth/decorators/roles.decorator';
import { UsuarioActual } from '../../../common/auth/decorators/usuario-actual.decorator';
import { IdentidadGuard } from '../../../common/auth/guards/identidad.guard';
import { RolesGuard } from '../../../common/auth/guards/roles.guard';
import { VentanaCargaGuard } from '../../../common/auth/guards/ventana-carga.guard';
import type { UsuarioAutenticado } from '../../../common/auth/interfaces/usuario-autenticado.interface';
import { ValidacionError } from '../../../common/errors/errores-dominio';
import type { Autor } from '../../operativos/application/operativos.service';
import { TransporteService } from '../application/transporte.service';
import {
  ActualizarTransporteDto,
  aPendienteResponse,
  aTransporteResponse,
  type ConductorDisponibleDto,
  type PendienteResponseDto,
  type TransporteResponseDto,
} from './dto/transporte.dto';

@Controller('transporte')
@UseGuards(IdentidadGuard, RolesGuard, VentanaCargaGuard)
export class TransporteController {
  constructor(private readonly transporte: TransporteService) {}

  /** Lo que la DAF tiene por resolver ese día. Los nocturnos primero. */
  @Get('pendientes/:fecha')
  @Roles(RolDepartamental.DAF, RolDepartamental.DIRECTOR)
  async pendientes(
    @Param('fecha') fecha: string,
  ): Promise<PendienteResponseDto[]> {
    const operativos = await this.transporte.consultarPendientes(
      exigirFecha(fecha),
    );

    return operativos.map(aPendienteResponse);
  }

  /**
   * RN-45. El desplegable llega **ya filtrado** desde el servidor.
   *
   * Cada conductor viaja con su vehículo habitual: es de ahí de donde la pantalla
   * propone la placa (caso 9 del plan).
   */
  @Get('conductores')
  @Roles(RolDepartamental.DAF, RolDepartamental.DIRECTOR)
  async conductoresDisponibles(
    @Query('fecha') fecha: string,
  ): Promise<ConductorDisponibleDto[]> {
    return this.transporte.conductoresDisponibles(exigirFecha(fecha));
  }

  /** RN-40. Los dos únicos campos que la DAF escribe. */
  @Patch('operativos/:id')
  @Roles(RolDepartamental.DAF)
  async asignar(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: ActualizarTransporteDto,
    @UsuarioActual() usuario: UsuarioAutenticado,
  ): Promise<TransporteResponseDto> {
    const resultado = await this.transporte.asignar(
      id,
      dto,
      comoAutor(usuario),
    );

    return aTransporteResponse(
      resultado.operativo,
      resultado.conductor,
      resultado.vehiculo,
    );
  }

  /**
   * RN-41. El operativo se cubre por propios medios.
   *
   * **Sin cuerpo**: no hay nada que enviar. La decisión es el propio acto, y un cuerpo
   * vacío es una superficie menos que vigilar.
   */
  @Patch('operativos/:id/propios-medios')
  @Roles(RolDepartamental.DAF)
  async declararPropiosMedios(
    @Param('id', ParseIntPipe) id: number,
    @UsuarioActual() usuario: UsuarioAutenticado,
  ): Promise<TransporteResponseDto> {
    const resultado = await this.transporte.declararPropiosMedios(
      id,
      comoAutor(usuario),
    );

    return aTransporteResponse(resultado.operativo, null, null);
  }
}

function comoAutor(usuario: UsuarioAutenticado): Autor {
  return { usuarioId: usuario.usuarioId, rol: usuario.rol };
}

/** Mismo criterio que en M-13, M-14 y M-16: `@db.Date` se interpreta en UTC. */
function exigirFecha(texto: string): Date {
  const partes = /^(\d{4})-(\d{2})-(\d{2})$/.exec(texto ?? '');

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
    throw new ValidacionError(`La fecha ${texto} no existe.`, { fecha: texto });
  }

  return fecha;
}
