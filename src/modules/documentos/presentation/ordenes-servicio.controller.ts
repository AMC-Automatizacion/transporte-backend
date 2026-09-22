/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Órdenes de servicio
 * Archivo: ordenes-servicio.controller.ts
 * Responsabilidad: Exponer la emisión y la consulta de las órdenes propias.
 * Desarrollador: Jose Sosa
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
  Body,
  Controller,
  Get,
  Header,
  Param,
  ParseIntPipe,
  Post,
  Put,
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
import { ValidacionError } from '../../../common/errors/errores-dominio';
import { exportarOrden } from '../application/exportador-orden';
import type {
  Apartado,
  DatosOrdenMemorando,
} from '../application/exportador-orden-memorando';
import { OrdenServicioService } from '../application/orden-servicio.service';
import { EditarMemorandoDto } from './dto/editar-memorando.dto';
import { GuardarPlantillaDto } from './dto/guardar-plantilla.dto';
import { enLenguajeNatural } from '../application/reglas-matriz';
import { esDatoAisladoValido } from '../domain/dato-aislado';
import {
  aOrdenServicioResponse,
  type OrdenServicioResponseDto,
} from './dto/orden-servicio.dto';

@Controller()
@UseGuards(IdentidadGuard, PermisosGuard)
export class OrdenesServicioController {
  constructor(private readonly ordenes: OrdenServicioService) {}

  /** CU-09. Una orden por cada funcionario asignado. Solo la Dirección emite. */
  @Post('operativos/:id/ordenes-servicio')
  @RequierePermiso('ordenes:gestionar')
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
  @RequierePermiso('ordenes:gestionar')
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

  /**
   * El memorando de una orden emitida, para que la Dirección lo vea desde P-05.
   *
   * A DIFERENCIA DE `/documento` (que es del destinatario), este es de la **Dirección**:
   * enumera los operativos de esa persona en su jornada, en el formato oficial. Reintroduce
   * la vista del PDF que la app había retirado el 2026-09-10, ahora en formato memorando y
   * solo para quien emite. Sigue siendo de ESA persona (RN-51): no menciona a las demás.
   */
  @Get('ordenes-servicio/:codigo/memorando')
  @RequierePermiso('ordenes:gestionar')
  @Header('Content-Type', 'application/pdf')
  async memorando(
    @Param('codigo') codigo: string,
    @Res({ passthrough: true }) respuesta: Response,
  ): Promise<StreamableFile> {
    const contenido = await this.ordenes.componerMemorando(codigo);

    respuesta.setHeader(
      'Content-Disposition',
      `attachment; filename="orden-memorando-${codigo}.pdf"`,
    );

    return new StreamableFile(contenido);
  }

  /**
   * Los datos base del memorando, para que el editor de la Dirección los precargue.
   *
   * Lleva lo que el sistema conoce (nombre, operativos, fecha) y los valores por omisión
   * (huecos `XXXX`, textos legales). El editor cambia lo editable y lo devuelve por POST.
   */
  @Get('ordenes-servicio/:codigo/memorando/datos')
  @RequierePermiso('ordenes:gestionar')
  async datosMemorando(
    @Param('codigo') codigo: string,
  ): Promise<DatosOrdenMemorando> {
    return this.ordenes.datosDeMemorando(codigo);
  }

  /**
   * El memorando con lo que la Dirección completó en el editor.
   *
   * El cuerpo solo trae los campos editables; los operativos y el nombre se re-derivan del
   * código, así que editar el documento no permite inventar la asignación (RN-51).
   */
  @Post('ordenes-servicio/:codigo/memorando')
  @RequierePermiso('ordenes:gestionar')
  @Header('Content-Type', 'application/pdf')
  async memorandoEditado(
    @Param('codigo') codigo: string,
    @Body() editables: EditarMemorandoDto,
    @Res({ passthrough: true }) respuesta: Response,
  ): Promise<StreamableFile> {
    const contenido = await this.ordenes.componerMemorando(codigo, editables);

    respuesta.setHeader(
      'Content-Disposition',
      `attachment; filename="orden-memorando-${codigo}.pdf"`,
    );

    return new StreamableFile(contenido);
  }

  /**
   * La plantilla editable de la orden de servicio, compartida por todas. Solo Dirección.
   *
   * Es la lista de apartados con sus tokens `{{...}}`; el editor la carga, la modifica y la
   * guarda con `PUT`. Se aplica a TODAS las órdenes que se generen después.
   */
  @Get('plantilla-orden')
  @RequierePermiso('ordenes:gestionar')
  async obtenerPlantilla(): Promise<Apartado[]> {
    return this.ordenes.obtenerPlantilla();
  }

  @Put('plantilla-orden')
  @RequierePermiso('ordenes:gestionar')
  async guardarPlantilla(
    @Body() dto: GuardarPlantillaDto,
    @UsuarioActual() usuario: UsuarioAutenticado,
  ): Promise<Apartado[]> {
    return this.ordenes.guardarPlantilla(
      dto.apartados as Apartado[],
      usuario.usuarioId,
    );
  }

  /**
   * El PDF de la plantilla EN EDICIÓN, con datos de muestra, para la vista previa real del editor.
   *
   * Recibe los apartados que la Dirección tiene en pantalla (aún sin guardar) y devuelve el
   * memorando renderizado con ejemplos, para verlo tal cual saldrá. No se persiste ni se firma.
   */
  @Post('plantilla-orden/previsualizar')
  @RequierePermiso('ordenes:gestionar')
  @Header('Content-Type', 'application/pdf')
  async previsualizarPlantilla(
    @Body() dto: GuardarPlantillaDto,
    @Res({ passthrough: true }) respuesta: Response,
  ): Promise<StreamableFile> {
    const contenido = await this.ordenes.previsualizarPlantilla(
      dto.apartados as Apartado[],
    );

    respuesta.setHeader(
      'Content-Disposition',
      'inline; filename="plantilla-orden.pdf"',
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
