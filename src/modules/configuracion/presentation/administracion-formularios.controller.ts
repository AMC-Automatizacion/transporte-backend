/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Formularios y catálogos
 * Archivo: administracion-formularios.controller.ts
 * Responsabilidad: Exponer el alta, la edición y la baja de formularios por pantalla.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-09-29
 *
 * MISMO PERMISO QUE EL RESTO DE LA ADMINISTRACIÓN DEL CUADRO (`catalogos:administrar`): quien
 * administra zonales, puntos, tipos e instituciones —y las áreas de un formulario— administra
 * también los formularios. SIN `VentanaCargaGuard` (esto es configuración, no la jornada) y sin
 * `FormularioRolGuard` (el administrador no participa en ningún formulario: los administra todos).
 *
 * Convive con `AdministracionAreasController` bajo la misma base `administracion/formularios`:
 * las rutas no chocan (`:codigo/areas` allí; aquí `GET`, `GET paleta`, `GET numero-libre`,
 * `POST`, `PUT :codigo`, `DELETE :codigo`).
 *
 * LAS ÁREAS SE ESCRIBEN SOLO EN `:codigo/areas` (2026-10-13). Crear y editar el formulario ya no
 * las aceptan: la respuesta las trae, para mostrarlas en solo lectura.
 */

import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Put,
  UseGuards,
} from '@nestjs/common';

import { RequierePermiso } from '../../../common/auth/decorators/requiere-permiso.decorator';
import { UsuarioActual } from '../../../common/auth/decorators/usuario-actual.decorator';
import { IdentidadGuard } from '../../../common/auth/guards/identidad.guard';
import { PermisosGuard } from '../../../common/auth/guards/permisos.guard';
import type { UsuarioAutenticado } from '../../../common/auth/interfaces/usuario-autenticado.interface';
import {
  FormulariosAdminService,
  type ResultadoBajaFormulario,
} from '../application/formularios-admin.service';
import {
  PALETA_FORMULARIOS,
  type ColorFormulario,
} from '../domain/paleta-formularios';
import {
  prefijoGeneral,
  prefijoMostrado,
} from '../application/politicas/formulario-admin';
import type { FormularioCompleto } from '../infrastructure/formularios.repository';
import {
  ActualizarFormularioDto,
  CrearFormularioDto,
} from './dto/administrar-formularios.dto';
import { ConfiguracionIdOperativoDto } from './dto/configuracion-id-operativo.dto';
import { aConfiguracionId } from '../application/configuracion-id';
import type { ConfiguracionIdOperativo } from '../domain/configuracion-id-operativo';

/** La definición del formulario que la pantalla de administración necesita para listar y editar. */
interface FormularioResponseDto {
  id: number;
  numero: number;
  codigo: string;
  nombre: string;
  colorFondo: string;
  colorAcento: string;
  colorNombre: string;
  rolDueno: string;
  politicaVehiculo: string;
  /** Tipo de transporte de un operativo nuevo que no lo indica (2026-10-07). */
  tipoTransportePorDefecto: string;
  /** Tipos que admite (2026-11-24, plan registro configurable B5). */
  transportesPermitidos: string[];
  /** Nombre de «Recientes»; `null` si no tiene. */
  nombreCorto: string | null;
  condicionanteNoct: boolean;
  esPatrulla: boolean;
  capturaLibrePunto: boolean;
  capturaLibreTipo: boolean;
  puntoManual: boolean;
  filtraPersonalPorRol: boolean;
  tipoControlMultiple: boolean;
  variosPorPersona: boolean;
  cantidadPorPersona: boolean;
  /** Tope de personas por operativo; `null` sin tope (2026-10-28). */
  maxPersonas: number | null;
  /** Si el registro elige primero UN tipo de personal (2026-10-28). */
  elegirUnaArea: boolean;
  /** Registro por zonas (2026-10-28). */
  cantidadPorZona: boolean;
  /** Trámite por identificador (2026-12-10). */
  tramitePorIdentificador: boolean;
  orden: number;
  activo: boolean;
  areas: string[];
  /** El prefijo GENERAL (sin área, ordinario): el único editable. `null` si numera solo por área. */
  prefijo: string | null;
  /** El que se muestra en la tabla: el general o, si no lo hay, el primero. */
  prefijoMostrado: string | null;
  /** Todos sus prefijos, para mostrarlos en solo lectura y validar en vivo entre formularios. */
  prefijos: PrefijoResponseDto[];
  /**
   * Cómo arma el prefijo del Id Operativo (2026-11-18): prefijo fijo o tipo elegible, con todos
   * sus tipos (activos e inactivos) y la regla del tipo por defecto.
   */
  idOperativo: ConfiguracionIdOperativo;
}

/** Una fila de `t_formulario_prefijo`. */
interface PrefijoResponseDto {
  prefijo: string;
  /** Área a la que aplica, o `null` si es general. */
  area: string | null;
  predeterminado: boolean;
  adicional: boolean;
}

/** Convierte la fila completa (con áreas y prefijos) al contrato que consume la pantalla. */
function aRespuesta(formulario: FormularioCompleto): FormularioResponseDto {
  return {
    id: formulario.id,
    numero: formulario.numero,
    codigo: formulario.codigo,
    nombre: formulario.nombre,
    colorFondo: formulario.colorFondo,
    colorAcento: formulario.colorAcento,
    colorNombre: formulario.colorNombre,
    rolDueno: formulario.rolDueno,
    politicaVehiculo: formulario.politicaVehiculo,
    tipoTransportePorDefecto: formulario.tipoTransporteDefecto,
    transportesPermitidos: formulario.transportesPermitidos,
    nombreCorto: formulario.nombreCorto,
    condicionanteNoct: formulario.condicionanteNoct,
    esPatrulla: formulario.esPatrulla,
    capturaLibrePunto: formulario.capturaLibrePunto,
    capturaLibreTipo: formulario.capturaLibreTipo,
    puntoManual: formulario.puntoManual,
    filtraPersonalPorRol: formulario.filtraPersonalPorRol,
    tipoControlMultiple: formulario.tipoControlMultiple,
    variosPorPersona: formulario.variosPorPersona,
    cantidadPorPersona: formulario.cantidadPorPersona,
    maxPersonas: formulario.maxPersonas,
    elegirUnaArea: formulario.elegirUnaArea,
    cantidadPorZona: formulario.cantidadPorZona,
    tramitePorIdentificador: formulario.tramitePorIdentificador,
    orden: formulario.orden,
    activo: formulario.activo,
    areas: formulario.areas.map((area) => area.area),
    prefijo: prefijoGeneral(formulario.prefijos)?.prefijo ?? null,
    prefijoMostrado: prefijoMostrado(formulario.prefijos),
    prefijos: formulario.prefijos
      .slice()
      .sort((a, b) => a.id - b.id)
      .map((fila) => ({
        prefijo: fila.prefijo,
        area: fila.areaAplica,
        predeterminado: fila.esPredeterminado,
        adicional: fila.esAdicional,
      })),
    idOperativo: aConfiguracionId(formulario),
  };
}

@Controller('administracion/formularios')
@UseGuards(IdentidadGuard, PermisosGuard)
@RequierePermiso('catalogos:administrar')
export class AdministracionFormulariosController {
  constructor(private readonly formularios: FormulariosAdminService) {}

  /** Todos los formularios (incluidos los dados de baja), para la tabla de administración. */
  @Get()
  async listar(): Promise<FormularioResponseDto[]> {
    const formularios = await this.formularios.listarTodos();
    return formularios.map(aRespuesta);
  }

  /** La paleta institucional de colores, para que la pantalla ofrezca las muestras a elegir. */
  @Get('paleta')
  obtenerPaleta(): readonly ColorFormulario[] {
    return PALETA_FORMULARIOS;
  }

  /** El número libre más bajo (1..99) que la pantalla sugiere al crear; `null` si no queda. */
  @Get('numero-libre')
  async numeroLibre(): Promise<{ numero: number | null }> {
    return { numero: await this.formularios.numeroLibre() };
  }

  @Post()
  async crear(
    @Body() dto: CrearFormularioDto,
    @UsuarioActual() usuario: UsuarioAutenticado,
  ): Promise<FormularioResponseDto> {
    const formulario = await this.formularios.crear(dto, usuario.usuarioId);
    return aRespuesta(formulario);
  }

  @Put(':codigo')
  async actualizar(
    @Param('codigo') codigo: string,
    @Body() dto: ActualizarFormularioDto,
    @UsuarioActual() usuario: UsuarioAutenticado,
  ): Promise<FormularioResponseDto> {
    const formulario = await this.formularios.actualizar(
      codigo,
      dto,
      usuario.usuarioId,
    );
    return aRespuesta(formulario);
  }

  /**
   * El Id Operativo del formulario (2026-11-18): «Prefijo fijo» o «Tipo elegible» con sus tipos y
   * la regla del tipo por defecto. Aplica solo a los operativos nuevos.
   */
  @Put(':codigo/id-operativo')
  async actualizarIdOperativo(
    @Param('codigo') codigo: string,
    @Body() dto: ConfiguracionIdOperativoDto,
    @UsuarioActual() usuario: UsuarioAutenticado,
  ): Promise<FormularioResponseDto> {
    const formulario = await this.formularios.actualizarConfiguracionId(
      codigo,
      dto,
      usuario.usuarioId,
    );
    return aRespuesta(formulario);
  }

  @Delete(':codigo')
  async darDeBaja(
    @Param('codigo') codigo: string,
    @UsuarioActual() usuario: UsuarioAutenticado,
  ): Promise<ResultadoBajaFormulario> {
    return this.formularios.darDeBaja(codigo, usuario.usuarioId);
  }
}
