/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Identidad y acceso
 * Archivo: directorio.controller.ts
 * Responsabilidad: Exponer el directorio de Auth cruzado con las fichas de personal.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-08-21
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 * RUTA PROPIA, Y NO `administracion/personal/directorio` COMO DECÍA EL PLAN.
 *
 * `AdministracionPersonalController` ya declara `@Get(':id')` con `ParseIntPipe`. Colgar
 * el directorio de esa misma ruta lo dejaría compitiendo con ese comodín: según el orden
 * en que Nest registre los controladores, `directorio` acabaría interpretado como un
 * identificador y respondiendo `400`. Es el tipo de fallo que no aparece en desarrollo y
 * sí el día que alguien reordena un array de `controllers`.
 *
 * Una ruta que no puede colisionar cuesta lo mismo y no depende de un orden.
 * ═══════════════════════════════════════════════════════════════════════════════
 *
 * SOLO EL `ADMINISTRADOR`, y conviene decir por qué se declara aquí aunque Auth no lo
 * exija: `GET /users` de Auth **no comprueba rol**, cualquier sesión de cualquier
 * subsistema puede listar al personal de la institución. Eso está reportado a ese equipo;
 * mientras tanto, **este** módulo no amplía el agujero. El directorio trae correo y cédula
 * de toda la institución, y es la misma clase de dato que P-07 ya restringe.
 */

import { Controller, Get, UseGuards } from '@nestjs/common';
import { RolDepartamental } from '@prisma/client';

import { Roles } from '../../../common/auth/decorators/roles.decorator';
import { UsuarioActual } from '../../../common/auth/decorators/usuario-actual.decorator';
import { IdentidadGuard } from '../../../common/auth/guards/identidad.guard';
import { RolesGuard } from '../../../common/auth/guards/roles.guard';
import type { UsuarioAutenticado } from '../../../common/auth/interfaces/usuario-autenticado.interface';
import { AutorizacionError } from '../../../common/errors/errores-dominio';
import { CODIGOS_ERROR } from '../../../common/errors/codigos-error';
import { DirectorioAuthService } from '../application/directorio-auth.service';
import {
  aDirectorioResponse,
  type FilaDirectorioDto,
} from './dto/directorio.dto';

@Controller('administracion/directorio')
@UseGuards(IdentidadGuard, RolesGuard)
@Roles(RolDepartamental.ADMINISTRADOR)
export class DirectorioController {
  constructor(private readonly directorio: DirectorioAuthService) {}

  /**
   * El personal de la institución, según Auth, cruzado con nuestras fichas.
   *
   * SE CONSULTA CON EL TOKEN DE QUIEN PREGUNTA, porque Auth no tiene otra credencial: no
   * existe token de servicio ni API key. Si la sesión es anterior al 2026-08-21 no lo
   * lleva, y entonces se pide volver a entrar en lugar de fallar con un 500 que nadie
   * sabría interpretar.
   */
  @Get()
  async consultar(
    @UsuarioActual() usuario: UsuarioAutenticado,
  ): Promise<FilaDirectorioDto[]> {
    if (!usuario.tokenAuth) {
      throw new AutorizacionError(
        CODIGOS_ERROR.ROL_NO_AUTORIZADO,
        'Su sesión se abrió antes de que el módulo pudiera consultar el directorio de Auth central. Vuelva a entrar desde el portal institucional.',
        { motivo: 'sesion_sin_token_auth' },
      );
    }

    const filas = await this.directorio.consultar(usuario.tokenAuth);
    return filas.map(aDirectorioResponse);
  }
}
