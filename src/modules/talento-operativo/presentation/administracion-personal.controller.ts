/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Maestro de personal
 * Archivo: administracion-personal.controller.ts
 * Responsabilidad: Exponer la administración del personal y sus ausencias.
 * Desarrollador: Steven Matute
 * Fecha: 2026-08-05
 *
 * EXCLUSIVO DEL ADMINISTRADOR, y aquí eso pesa más que en los catálogos: es el único
 * endpoint del módulo que devuelve cédulas y teléfonos de personas reales. Un rol de
 * más en el decorador `@Roles()` sería una filtración de datos personales, no una
 * molestia de permisos.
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
import { IdentidadGuard } from '../../../common/auth/guards/identidad.guard';
import { RolesGuard } from '../../../common/auth/guards/roles.guard';
import type { UsuarioAutenticado } from '../../../common/auth/interfaces/usuario-autenticado.interface';
import { ValidacionError } from '../../../common/errors/errores-dominio';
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
@Roles(RolDepartamental.ADMINISTRADOR)
export class AdministracionPersonalController {
  constructor(
    private readonly funcionarios: FuncionariosService,
    private readonly disponibilidad: DisponibilidadService,
  ) {}

  // ─────────────────────────── Personal ───────────────────────────

  @Get()
  async listar(
    @Query('direccion') direccion?: string,
    @Query('area') area?: string,
    @Query('incluirInactivos') incluirInactivos?: string,
  ): Promise<FuncionarioResponseDto[]> {
    const personal = await this.funcionarios.listar({
      direccion: interpretar(direccion, RolDepartamental, 'dirección'),
      area: interpretar(area, AreaPersonal, 'área'),
      soloActivos: incluirInactivos === 'true' ? false : undefined,
    });

    return personal.map(aFuncionarioResponse);
  }

  @Get(':id')
  async obtener(
    @Param('id', ParseIntPipe) id: number,
  ): Promise<FuncionarioResponseDto> {
    return aFuncionarioResponse(await this.funcionarios.obtener(id));
  }

  @Post()
  async crear(
    @Body() dto: CrearFuncionarioDto,
    @UsuarioActual() usuario: UsuarioAutenticado,
  ): Promise<FuncionarioResponseDto> {
    return aFuncionarioResponse(
      await this.funcionarios.crear(dto, usuario.usuarioId),
    );
  }

  @Put(':id')
  async actualizar(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: ActualizarFuncionarioDto,
    @UsuarioActual() usuario: UsuarioAutenticado,
  ): Promise<FuncionarioResponseDto> {
    return aFuncionarioResponse(
      await this.funcionarios.actualizar(id, dto, usuario.usuarioId),
    );
  }

  @Delete(':id')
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
    await this.funcionarios.obtener(id);
    await this.disponibilidad.retirar(periodoId, usuario.usuarioId);
  }
}

/**
 * Interpreta un valor de enumerado que llega como parámetro de consulta.
 * Un valor desconocido se rechaza con el listado de los válidos: quien filtra necesita
 * saber qué puede pedir, no solo que se equivocó.
 */
function interpretar<T extends Record<string, string>>(
  valor: string | undefined,
  enumerado: T,
  nombre: string,
): T[keyof T] | undefined {
  if (valor === undefined || valor === '') return undefined;

  const valores = Object.values(enumerado);
  if (!valores.includes(valor)) {
    throw new ValidacionError(
      `«${valor}» no es un valor de ${nombre}. Los valores son: ${valores.join(', ')}.`,
      { valor },
    );
  }

  return valor as T[keyof T];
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
