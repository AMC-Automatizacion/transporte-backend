/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Órdenes de servicio
 * Archivo: ordenes-servicio.controller.ts
 * Responsabilidad: Exponer la emisión y la consulta de las órdenes propias.
 * Desarrollador: Steven Matute
 * Fecha: 2026-08-06
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 * DOS ENDPOINTS CON DOS LÓGICAS DE ACCESO OPUESTAS.
 *
 *   · **Emitir** es exclusivo del `DIRECTOR` (PER-05). Es un acto de la Dirección.
 *   · **Consultar las propias** lo hace **cualquier usuario autenticado**, y por eso no
 *     lleva `@Roles`: el filtro no es el rol, es la identidad. Cada quien ve las suyas.
 *
 * `/ordenes-servicio/mias` NO ACEPTA NINGÚN PARÁMETRO QUE DIGA DE QUIÉN SON. El
 * funcionario sale del usuario autenticado y de ningún otro sitio: es el caso 6 del plan
 * y la única forma de que manipular la petición no sirva de nada. Si el identificador
 * viajara en la ruta o en la consulta, bastaría cambiarlo para leer las órdenes de otro.
 * ═══════════════════════════════════════════════════════════════════════════════
 */

import {
  Controller,
  Get,
  Header,
  Param,
  ParseIntPipe,
  Post,
  Query,
  Res,
  StreamableFile,
  UseGuards,
} from '@nestjs/common';
import { RolDepartamental } from '@prisma/client';
import type { Response } from 'express';

import { Roles } from '../../../common/auth/decorators/roles.decorator';
import { UsuarioActual } from '../../../common/auth/decorators/usuario-actual.decorator';
import { IdentidadGuard } from '../../../common/auth/guards/identidad.guard';
import { RolesGuard } from '../../../common/auth/guards/roles.guard';
import type { UsuarioAutenticado } from '../../../common/auth/interfaces/usuario-autenticado.interface';
import { ValidacionError } from '../../../common/errors/errores-dominio';
import { exportarOrden } from '../application/exportador-orden';
import { OrdenServicioService } from '../application/orden-servicio.service';
import { enLenguajeNatural } from '../application/reglas-matriz';
import { esDatoAisladoValido } from '../domain/dato-aislado';
import {
  aOrdenServicioResponse,
  type OrdenServicioResponseDto,
} from './dto/orden-servicio.dto';

@Controller()
@UseGuards(IdentidadGuard, RolesGuard)
export class OrdenesServicioController {
  constructor(private readonly ordenes: OrdenServicioService) {}

  /** CU-09. Una orden por cada funcionario asignado. Solo la Dirección emite. */
  @Post('operativos/:id/ordenes-servicio')
  @Roles(RolDepartamental.DIRECTOR)
  async emitir(
    @Param('id', ParseIntPipe) id: number,
    @UsuarioActual() usuario: UsuarioAutenticado,
  ): Promise<OrdenServicioResponseDto[]> {
    const emitidas = await this.ordenes.emitir(id, {
      usuarioId: usuario.usuarioId,
    });

    return emitidas.map(aOrdenServicioResponse);
  }

  /** Lo ya emitido para un operativo. Pantalla P-05. */
  @Get('operativos/:id/ordenes-servicio')
  @Roles(RolDepartamental.DIRECTOR)
  async consultarDeOperativo(
    @Param('id', ParseIntPipe) id: number,
  ): Promise<OrdenServicioResponseDto[]> {
    const emitidas = await this.ordenes.consultarDeOperativo(id);
    return emitidas.map(aOrdenServicioResponse);
  }

  /**
   * RN-49. Las órdenes de quien consulta. Pantalla P-06.
   *
   * **Sin `@Roles`, y es deliberado**: el destinatario de una orden es un funcionario,
   * no un rol. Cualquier usuario autenticado puede pedir las suyas, y «las suyas» lo
   * decide el servidor.
   */
  @Get('ordenes-servicio/mias')
  async consultarPropias(
    @UsuarioActual() usuario: UsuarioAutenticado,
    @Query('desde') desde?: string,
  ): Promise<OrdenServicioResponseDto[]> {
    const propias = await this.ordenes.consultarPropias(
      usuario.usuarioId,
      desde ? exigirFecha(desde) : undefined,
    );

    return propias.map(aOrdenServicioResponse);
  }

  /**
   * El documento de una orden propia, en PDF.
   *
   * Se comprueba que la orden **sea de quien la pide**: sin esa comprobación, conocer un
   * código bastaría para descargar la asignación de otra persona, que es exactamente lo
   * que RN-49 impide.
   */
  @Get('ordenes-servicio/:codigo/documento')
  @Header('Content-Type', 'application/pdf')
  async descargar(
    @Param('codigo') codigo: string,
    @UsuarioActual() usuario: UsuarioAutenticado,
    @Res({ passthrough: true }) respuesta: Response,
  ): Promise<StreamableFile> {
    const propias = await this.ordenes.consultarPropias(usuario.usuarioId);
    const orden = propias.find((candidata) => candidata.codigo === codigo);

    if (!orden) {
      // Se responde igual que si no existiera: decir «existe, pero no es suya» ya sería
      // confirmar que esa persona tiene un operativo ese día.
      throw new ValidacionError(
        `No existe una orden de servicio suya con el código ${codigo}.`,
        { codigo },
      );
    }

    const dato = orden.datoAislado as unknown;

    if (!esDatoAisladoValido(dato)) {
      throw new ValidacionError(
        `La orden ${codigo} tiene un contenido que no corresponde a los cuatro campos autorizados.`,
        { codigo },
      );
    }

    const contenido = await exportarOrden(
      {
        codigo: orden.codigo,
        fechaNatural: enLenguajeNatural(orden.operativo.cuadro.fecha),
        emitidaEn: orden.emitidaEn,
      },
      dato,
    );

    respuesta.setHeader(
      'Content-Disposition',
      `attachment; filename="orden-${codigo}.pdf"`,
    );

    return new StreamableFile(contenido);
  }
}

/** Mismo criterio que en el resto del módulo: `@db.Date` se interpreta en UTC. */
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
    throw new ValidacionError(`La fecha ${texto} no existe.`, { fecha: texto });
  }

  return fecha;
}
