/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Operativos
 * Archivo: operativos.controller.ts
 * Responsabilidad: Exponer el registro, la consulta, la edición y la baja.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-08-06
 *
 * LA CADENA COMPLETA, POR PRIMERA VEZ EN EL SISTEMA:
 *
 *   IdentidadGuard → RolesGuard → FormularioRolGuard → VentanaCargaGuard → DTO → Servicio
 *        401            403             403                 423            400     409
 *
 * QUIÉN ESCRIBE. Solo los tres roles de carga. La DAF **no crea ni elimina operativos**
 * (PER-03): su escritura son dos campos y llega en M-17. El `DIRECTOR` tampoco: es el
 * caso 11 del plan, y su papel es revisar y cerrar, no cargar.
 *
 * QUIÉN CONSULTA. Los tres de carga ven lo suyo; la DAF y la Dirección ven la jornada
 * completa, porque la primera asigna transporte en los nueve formularios y la segunda
 * responde por el cuadro entero. El filtrado ocurre en la consulta, no en el cliente
 * (PER-02).
 *
 * `FormularioRolGuard` SOLO PUEDE ACTUAR EN EL REGISTRO, donde el código del formulario
 * viaja en el cuerpo. En `PATCH` y `DELETE` la ruta lleva el identificador del operativo
 * y la propiedad la comprueba el servicio, con el mismo 403. Ver `exigirPropiedad`.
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
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { RolDepartamental } from '@prisma/client';

import {
  componerPaginada,
  type RespuestaPaginada,
} from '../../../common/dto/respuesta.dto';
import { FormularioDesde } from '../../../common/auth/decorators/formulario-desde.decorator';
import { Roles } from '../../../common/auth/decorators/roles.decorator';
import { UsuarioActual } from '../../../common/auth/decorators/usuario-actual.decorator';
import { FormularioRolGuard } from '../../../common/auth/guards/formulario-rol.guard';
import { IdentidadGuard } from '../../../common/auth/guards/identidad.guard';
import { RolesGuard } from '../../../common/auth/guards/roles.guard';
import { VentanaCargaGuard } from '../../../common/auth/guards/ventana-carga.guard';
import type { UsuarioAutenticado } from '../../../common/auth/interfaces/usuario-autenticado.interface';
import { ValidacionError } from '../../../common/errors/errores-dominio';
import {
  OperativosService,
  type Autor,
} from '../application/operativos.service';
import {
  ActualizarOperativoDto,
  ActualizarTurnoPersonalDto,
  aOperativoResponse,
  AsignacionPersonalDto,
  CrearOperativoDto,
  FiltroOperativosDto,
  RetirarOperativoDto,
  type OperativoResponseDto,
} from './dto/operativo.dto';

/** Los tres roles que cargan operativos. La DAF y la Dirección no escriben aquí. */
const ROLES_DE_CARGA = [
  RolDepartamental.DMIP_OPERATIVOS,
  RolDepartamental.DMIP_INSPECCIONES,
  RolDepartamental.DMIT_INSTRUCTOR,
] as const;

@Controller('operativos')
@UseGuards(IdentidadGuard, RolesGuard, FormularioRolGuard, VentanaCargaGuard)
export class OperativosController {
  constructor(private readonly operativos: OperativosService) {}

  /** PER-02. Cada perfil recibe ya filtrado lo que le corresponde. */
  @Get()
  @Roles(...ROLES_DE_CARGA, RolDepartamental.DAF, RolDepartamental.DIRECTOR)
  async consultar(
    @Query() filtro: FiltroOperativosDto,
    @UsuarioActual() usuario: UsuarioAutenticado,
  ): Promise<RespuestaPaginada<OperativoResponseDto>> {
    const pagina = filtro.pagina ?? 1;
    const tamanio = filtro.tamanio ?? 25;

    const { datos, total } = await this.operativos.consultar(
      {
        fecha: filtro.fecha ? exigirFecha(filtro.fecha) : undefined,
        formularioCodigo: filtro.formulario,
        pagina,
        tamanio,
      },
      // PER-02 con varios roles: el listado muestra la UNIÓN de lo que el usuario ve. Se pasan
      // TODOS sus roles, no `usuario.rol` (que la guarda estrechó al primero de la lista).
      usuario.roles,
    );

    return componerPaginada(
      datos.map(aOperativoResponse),
      total,
      pagina,
      tamanio,
    );
  }

  @Get(':id')
  @Roles(...ROLES_DE_CARGA, RolDepartamental.DAF, RolDepartamental.DIRECTOR)
  async obtener(
    @Param('id', ParseIntPipe) id: number,
    @UsuarioActual() usuario: UsuarioAutenticado,
  ): Promise<OperativoResponseDto> {
    return aOperativoResponse(
      await this.operativos.obtener(id, comoAutor(usuario), usuario.roles),
    );
  }

  /** RN-09 a RN-20. El identificador y el secuencial los pone el servidor. */
  @Post()
  @Roles(...ROLES_DE_CARGA)
  @FormularioDesde('body', 'formularioCodigo')
  async registrar(
    @Body() dto: CrearOperativoDto,
    @UsuarioActual() usuario: UsuarioAutenticado,
  ): Promise<OperativoResponseDto> {
    return aOperativoResponse(
      await this.operativos.registrar(
        {
          ...dto,
          cuadroFecha: exigirFecha(dto.cuadroFecha),
        },
        comoAutor(usuario),
      ),
    );
  }

  /** RN-13. El identificador no cambia; el resto sí. */
  @Patch(':id')
  @Roles(...ROLES_DE_CARGA)
  async editar(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: ActualizarOperativoDto,
    @UsuarioActual() usuario: UsuarioAutenticado,
  ): Promise<OperativoResponseDto> {
    return aOperativoResponse(
      await this.operativos.editar(id, dto, comoAutor(usuario), usuario.roles),
    );
  }

  /**
   * PER-06. Asigna una persona. El rol COMPARTIDO también, dentro de su cupo.
   *
   * La verificación del cupo **no puede ir en una guarda**: depende del área de la
   * persona y de cuántas lleva asignadas el rol en ese operativo, dos datos que la
   * petición no trae. Va en la capa de aplicación, como dice el plan.
   */
  @Post(':id/personal')
  @Roles(...ROLES_DE_CARGA)
  async asignarPersonal(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: AsignacionPersonalDto,
    @UsuarioActual() usuario: UsuarioAutenticado,
  ): Promise<OperativoResponseDto> {
    return aOperativoResponse(
      await this.operativos.asignarPersonal(
        id,
        dto,
        comoAutor(usuario),
        usuario.roles,
      ),
    );
  }

  /**
   * RN-66. Cambia el horario (turno) de una persona ya asignada, al corregir un operativo.
   *
   * El operativo re-deriva su ventana de los turnos de su gente; la validación del descanso
   * y del cruce de esa persona vive en la capa de aplicación, no en una guarda, porque
   * depende de sus otras asignaciones del día.
   */
  @Patch(':id/personal/:funcionarioId')
  @Roles(...ROLES_DE_CARGA)
  async actualizarTurnoPersonal(
    @Param('id', ParseIntPipe) id: number,
    @Param('funcionarioId', ParseIntPipe) funcionarioId: number,
    @Body() dto: ActualizarTurnoPersonalDto,
    @UsuarioActual() usuario: UsuarioAutenticado,
  ): Promise<OperativoResponseDto> {
    return aOperativoResponse(
      await this.operativos.actualizarTurnoPersonal(
        id,
        funcionarioId,
        dto,
        comoAutor(usuario),
        usuario.roles,
      ),
    );
  }

  /** Caso 7 del plan: al retirar al último, la alerta de personal vuelve sola. */
  @Delete(':id/personal/:funcionarioId')
  @Roles(...ROLES_DE_CARGA)
  @HttpCode(HttpStatus.OK)
  async retirarPersonal(
    @Param('id', ParseIntPipe) id: number,
    @Param('funcionarioId', ParseIntPipe) funcionarioId: number,
    @UsuarioActual() usuario: UsuarioAutenticado,
  ): Promise<OperativoResponseDto> {
    return aOperativoResponse(
      await this.operativos.retirarPersonal(
        id,
        funcionarioId,
        comoAutor(usuario),
        usuario.roles,
      ),
    );
  }

  /**
   * PV-10. Baja. **Borra la fila si el operativo no tiene órdenes emitidas**; si las
   * tiene, la conserva desactivada, porque la base lo impide y una orden sin origen no
   * se podría explicar. `eliminado` dice cuál de las dos ocurrió.
   */
  @Delete(':id')
  @Roles(...ROLES_DE_CARGA)
  @HttpCode(HttpStatus.OK)
  async retirar(
    @Param('id', ParseIntPipe) id: number,
    @Query() dto: RetirarOperativoDto,
    @UsuarioActual() usuario: UsuarioAutenticado,
  ): Promise<{
    id: number;
    identificador: string;
    retirado: boolean;
    eliminado: boolean;
    ordenesEmitidas: number;
  }> {
    const retirado = await this.operativos.retirar(
      id,
      dto.version,
      comoAutor(usuario),
      usuario.roles,
    );

    return {
      id: retirado.id,
      identificador: retirado.identificador,
      retirado: true,
      eliminado: retirado.eliminado,
      ordenesEmitidas: retirado.ordenesEmitidas,
    };
  }
}

function comoAutor(usuario: UsuarioAutenticado): Autor {
  return { usuarioId: usuario.usuarioId, rol: usuario.rol };
}

/**
 * Interpreta la fecha de la jornada en UTC.
 *
 * `cuad_fecha` es `@db.Date`: una fecha de calendario. Interpretarla con el huso del
 * proceso desplazaría la jornada un día en cualquier servidor al oeste de Greenwich, y
 * Quito lo está. Mismo criterio que en M-10, M-11 y M-13.
 */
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
