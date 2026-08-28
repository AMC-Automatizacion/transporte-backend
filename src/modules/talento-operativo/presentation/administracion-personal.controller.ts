/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Maestro de personal
 * Archivo: administracion-personal.controller.ts
 * Responsabilidad: Exponer la administración del personal y sus ausencias.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-08-05
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 * DEJÓ DE SER EXCLUSIVO DEL ADMINISTRADOR EL 2026-08-27, POR DECISIÓN DEL NEGOCIO.
 *
 * Hasta ese día la cabecera decía que un rol de más aquí sería «una filtración de datos
 * personales, no una molestia de permisos», y **el argumento sigue siendo cierto**: es el
 * único endpoint del módulo que devuelve cédulas, teléfonos y motivos de ausencia, y el
 * motivo puede describir una condición de salud.
 *
 * El negocio pidió que los tres departamentos vieran a su personal desde la bandeja del
 * Cuadro y lo confirmó con esa consecuencia delante. Queda dicho aquí porque quien lea
 * este archivo mañana merece saber que la línea se movió a propósito y no por descuido.
 *
 * LO QUE **NO** SE ABRIÓ: el maestro sigue siendo del administrador. Dar de alta, editar
 * una ficha y darla de baja llevan su propio `@Roles` a nivel de método. Editar toca el
 * área —que decide en qué formularios aparece esa persona— y el tipo de contrato —que
 * gobierna RN-26, quién puede salir de noche—.
 *
 * LO ÚNICO QUE ESCRIBEN es la ausencia de **su** gente, acotada en el servicio por
 * `func_direccion`, y solo retiran la que ellos mismos anotaron.
 * ═══════════════════════════════════════════════════════════════════════════════
 *
 * `DELETE` DA DE BAJA, NO BORRA. La ficha se conserva porque el histórico de quién
 * salió en cada operativo depende de ella, y porque la rotación del personal es
 * mensual: quien sale hoy puede reingresar el mes que viene con su historial intacto.
 * `fk_asignacion_funcionario` es RESTRICT, de modo que la base tampoco lo permitiría.
 *
 * SIN `VentanaCargaGuard`: la ventana gobierna la jornada del cuadro, no la
 * administración del sistema. Mismo criterio que en M-06, M-07 y M-08.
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
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { AreaPersonal, RolDepartamental } from '@prisma/client';

import { Roles } from '../../../common/auth/decorators/roles.decorator';
import { UsuarioActual } from '../../../common/auth/decorators/usuario-actual.decorator';
import { direccionesDeLosRoles } from '../domain/areas-del-rol';
import { IdentidadGuard } from '../../../common/auth/guards/identidad.guard';
import { RolesGuard } from '../../../common/auth/guards/roles.guard';
import type { UsuarioAutenticado } from '../../../common/auth/interfaces/usuario-autenticado.interface';
import { ValidacionError } from '../../../common/errors/errores-dominio';
import { interpretarEnumerado } from '../../../common/utilidades/enumerado';
import { DisponibilidadService } from '../application/disponibilidad.service';
import { FuncionariosService } from '../application/funcionarios.service';
import { aFechaUtc } from '../application/reglas-personal';
import {
  ActualizarFuncionarioDto,
  CrearDisponibilidadDto,
  CrearFuncionarioDto,
  aDisponibilidadResponse,
  aFuncionarioResponse,
  type DisponibilidadResponseDto,
  type FuncionarioResponseDto,
} from './dto/personal.dto';

/** Respuesta de la baja lógica: qué quedó y por qué no se elimina. */
interface BajaPersonalResponseDto {
  id: number;
  activo: boolean;
  operativosHistoricos: number;
  mensaje: string;
}

@Controller('administracion/personal')
@UseGuards(IdentidadGuard, RolesGuard)
@Roles(
  RolDepartamental.ADMINISTRADOR,
  RolDepartamental.DMIP_OPERATIVOS,
  RolDepartamental.DMIP_INSPECCIONES,
  RolDepartamental.DMIT_INSTRUCTOR,
)
export class AdministracionPersonalController {
  constructor(
    private readonly funcionarios: FuncionariosService,
    private readonly disponibilidad: DisponibilidadService,
  ) {}

  // ─────────────────────────── Personal ───────────────────────────

  /**
   * ═══════════════════════════════════════════════════════════════════════════════
   * CADA DEPARTAMENTO VE A SU GENTE. EL ADMINISTRADOR, A TODA. PER-09, 2026-08-27.
   *
   * EL FILTRO SALE DE QUIEN PREGUNTA, NO DE LO QUE MANDE. Hasta hoy `direccion` y
   * `area` se tomaban del `query` tal cual y **nadie miraba al usuario**: los tres roles
   * departamentales se descargaban el maestro entero —cédulas y teléfonos de toda la
   * AMC— y la pantalla se limitaba a filtrar en memoria lo que ya tenía en el navegador.
   * Un filtro de cliente no es una restricción: es una cortina.
   *
   * Por eso a un rol departamental **se le descarta el parámetro** en lugar de
   * combinárselo. Combinarlo dejaría la puerta de que un `?direccion=` vacío o mal
   * interpretado se leyera como «sin filtro», y ese es justo el descuido que este cambio
   * viene a cerrar. Hay una prueba que manda la dirección de otro departamento a mano.
   *
   * `area` se le sigue admitiendo: es el desplegable de la pantalla, acota **dentro** de
   * lo que ya puede ver y no puede ensanchar nada.
   * ═══════════════════════════════════════════════════════════════════════════════
   */
  @Get()
  async listar(
    @UsuarioActual() usuario: UsuarioAutenticado,
    @Query('direccion') direccion?: string,
    @Query('area') area?: string,
    @Query('incluirInactivos') incluirInactivos?: string,
  ): Promise<FuncionarioResponseDto[]> {
    const esAdministrador = usuario.roles.includes(
      RolDepartamental.ADMINISTRADOR,
    );

    const personal = await this.funcionarios.listar({
      direccion: esAdministrador
        ? interpretarEnumerado(direccion, RolDepartamental, 'dirección')
        : direccionesDeLosRoles(usuario.roles),
      area: interpretarEnumerado(area, AreaPersonal, 'área'),
      incluirInactivos: incluirInactivos === 'true',
    });

    return personal.map(aFuncionarioResponse);
  }

  @Get(':id')
  async obtener(
    @Param('id', ParseIntPipe) id: number,
  ): Promise<FuncionarioResponseDto> {
    return aFuncionarioResponse(await this.funcionarios.obtener(id));
  }

  /** El alta del maestro sigue siendo del administrador. Ver la cabecera. */
  @Post()
  @Roles(RolDepartamental.ADMINISTRADOR)
  async crear(
    @Body() dto: CrearFuncionarioDto,
    @UsuarioActual() usuario: UsuarioAutenticado,
  ): Promise<FuncionarioResponseDto> {
    return aFuncionarioResponse(
      await this.funcionarios.crear(dto, usuario.usuarioId),
    );
  }

  /**
   * La edición sigue siendo del administrador, y no es una cautela genérica: aquí se
   * cambian el **área** —que decide en qué formularios aparece esa persona— y el **tipo
   * de contrato** —que gobierna RN-26, quién puede salir de noche—.
   */
  @Put(':id')
  @Roles(RolDepartamental.ADMINISTRADOR)
  async actualizar(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: ActualizarFuncionarioDto,
    @UsuarioActual() usuario: UsuarioAutenticado,
  ): Promise<FuncionarioResponseDto> {
    return aFuncionarioResponse(
      await this.funcionarios.actualizar(id, dto, usuario.usuarioId),
    );
  }

  /** La baja sigue siendo del administrador. Ver la cabecera. */
  @Delete(':id')
  @Roles(RolDepartamental.ADMINISTRADOR)
  @HttpCode(HttpStatus.OK)
  async desactivar(
    @Param('id', ParseIntPipe) id: number,
    @UsuarioActual() usuario: UsuarioAutenticado,
  ): Promise<BajaPersonalResponseDto> {
    const baja = await this.funcionarios.desactivar(id, usuario.usuarioId);

    return {
      id: baja.funcionario.id,
      activo: baja.funcionario.activo,
      operativosHistoricos: baja.operativosHistoricos,
      mensaje: baja.mensaje,
    };
  }

  // ─────────────────────── Disponibilidad ───────────────────────

  @Get(':id/disponibilidad')
  async listarAusencias(
    @Param('id', ParseIntPipe) id: number,
  ): Promise<DisponibilidadResponseDto[]> {
    const periodos = await this.disponibilidad.listarDe(id);
    return periodos.map(aDisponibilidadResponse);
  }

  @Post(':id/disponibilidad')
  async registrarAusencia(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: CrearDisponibilidadDto,
    @UsuarioActual() usuario: UsuarioAutenticado,
  ): Promise<DisponibilidadResponseDto> {
    const registrada = await this.disponibilidad.registrar(
      id,
      {
        estado: dto.estado,
        desde: exigirFecha(dto.desde, 'desde'),
        hasta: exigirFecha(dto.hasta, 'hasta'),
        motivo: dto.motivo,
      },
      usuario.usuarioId,
      usuario.roles,
    );

    return aDisponibilidadResponse(registrada);
  }

  @Delete(':id/disponibilidad/:periodoId')
  @HttpCode(HttpStatus.NO_CONTENT)
  async retirarAusencia(
    @Param('id', ParseIntPipe) id: number,
    @Param('periodoId', ParseIntPipe) periodoId: number,
    @UsuarioActual() usuario: UsuarioAutenticado,
  ): Promise<void> {
    await this.disponibilidad.retirar(
      id,
      periodoId,
      usuario.usuarioId,
      usuario.roles,
    );
  }
}

function exigirFecha(texto: string, cual: string): Date {
  const fecha = aFechaUtc(texto);
  if (!fecha) {
    throw new ValidacionError(
      `La fecha «${cual}» no es válida. Se escribe como AAAA-MM-DD.`,
      { [cual]: texto },
    );
  }
  return fecha;
}
