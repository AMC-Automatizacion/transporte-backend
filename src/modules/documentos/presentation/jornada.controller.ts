/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Jornada del día (P-13)
 * Archivo: jornada.controller.ts
 * Responsabilidad: Exponer la jornada del día al rol que la consulta.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-08-26
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 * UNA SOLA RUTA, Y LO QUE NO TIENE ES TAN DELIBERADO COMO LO QUE TIENE.
 *
 * **No hay `:fecha/exportar`.** El PDF de la jornada es RN-47 y es de la Dirección: es el
 * artefacto que circulaba por WhatsApp y el que RN-44 retiró de los canales informales.
 * Que el DMIT vea la jornada en pantalla fue una decisión de negocio del 2026-08-26; que
 * pueda llevársela en un archivo firmable no se pidió y no se concede.
 *
 * **No hay cierre de cuadro.** Vive en `POST /cuadros/:fecha/cerrar` y sigue siendo del
 * Director.
 *
 * Si algún día se añade cualquiera de las dos, que sea porque alguien lo decidió, no
 * porque copiar `matriz.controller.ts` las arrastró.
 * ═══════════════════════════════════════════════════════════════════════════════
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 * SOLO `DMIT_INSTRUCTOR`. Y la lista corta es la que se revisa de un vistazo.
 *
 * El Director tiene la suya en `/matriz`, con el documento completo. Los otros dos roles
 * departamentales no lo pidieron: **abrirles esta ruta es un cambio de una línea, y
 * conviene que sea una decisión y no una inercia.**
 * ═══════════════════════════════════════════════════════════════════════════════
 *
 * SIN `VentanaCargaGuard`. Es una consulta, y `VentanaCargaGuard` solo actúa sobre
 * métodos de escritura. La ventana sí gobierna la asignación de personal, pero esa ocurre
 * en `POST /operativos/:id/personal`, que la lleva.
 */

import { Controller, Get, Param, UseGuards } from '@nestjs/common';
import { RolDepartamental } from '@prisma/client';

import { Roles } from '../../../common/auth/decorators/roles.decorator';
import { UsuarioActual } from '../../../common/auth/decorators/usuario-actual.decorator';
import { IdentidadGuard } from '../../../common/auth/guards/identidad.guard';
import { RolesGuard } from '../../../common/auth/guards/roles.guard';
import type { UsuarioAutenticado } from '../../../common/auth/interfaces/usuario-autenticado.interface';
import { ValidacionError } from '../../../common/errors/errores-dominio';
import { JornadaService } from '../application/jornada.service';
import { aJornadaResponse, type JornadaResponseDto } from './dto/jornada.dto';

@Controller('jornada')
@UseGuards(IdentidadGuard, RolesGuard)
@Roles(RolDepartamental.DMIT_INSTRUCTOR)
export class JornadaController {
  constructor(private readonly jornada: JornadaService) {}

  /**
   * La jornada del día, con sus secciones marcadas como editables o de solo lectura.
   *
   * EL ROL SALE DEL USUARIO, NUNCA DE LA PETICIÓN. `RolesGuard` ya lo estrechó al que el
   * endpoint admite, así que `usuario.rol` es el sombrero con el que se está consultando.
   * Aceptarlo por parámetro dejaría que cualquiera pidiera la jornada «como Director».
   */
  @Get(':fecha')
  async consultar(
    @Param('fecha') fecha: string,
    @UsuarioActual() usuario: UsuarioAutenticado,
  ): Promise<JornadaResponseDto> {
    return aJornadaResponse(
      await this.jornada.componer(exigirFecha(fecha), usuario.rol),
    );
  }
}

/** Mismo criterio que en M-13, M-14, M-16, M-17, M-18 y M-19: `@db.Date` se lee en UTC. */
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
