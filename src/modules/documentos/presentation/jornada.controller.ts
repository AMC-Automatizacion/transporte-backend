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
 * **No hay PDF.** El PDF de la jornada es RN-47 y es de la Dirección: es el artefacto que
 * circulaba por WhatsApp y el que RN-44 retiró de los canales informales. Que el DMIT vea la
 * jornada en pantalla fue una decisión de negocio del 2026-08-26; que pueda llevársela en un
 * archivo firmable no se pidió y no se concede.
 *
 * **Sí hay Excel desde el 2026-11-12, decidido por el usuario** (`:fecha/exportar`, el libro de la
 * Matriz). No es el documento firmable ni el cuadro entero: lleva SOLO lo que `componer` ya le
 * muestra al rol en pantalla (sus formularios, RN-48), con la COMPARTIDA ajena oculta.
 *
 * **No hay cierre de cuadro.** Vive en `POST /cuadros/:fecha/cerrar` y sigue siendo del
 * Director.
 *
 * Si algún día se añade cualquiera de las dos, que sea porque alguien lo decidió, no
 * porque copiar `matriz.controller.ts` las arrastró.
 * ═══════════════════════════════════════════════════════════════════════════════
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 * LOS TRES ROLES DEPARTAMENTALES DESDE EL 2026-09-01. FUE LA DECISIÓN QUE ESTO PEDÍA.
 *
 * Aquí decía: «SOLO `DMIT_INSTRUCTOR`… los otros dos no lo pidieron: **abrirles esta ruta
 * es un cambio de una línea, y conviene que sea una decisión y no una inercia**». El
 * negocio la tomó: quien registra necesita una visión general del día para saber dónde
 * encaja lo suyo.
 *
 * Y DESDE EL 2026-09-15, CADA ROL VE SOLO SUS FORMULARIOS. Al principio (2026-08-26/09-01) la
 * jornada mostraba los nueve formularios «solo en lectura y sin el personal ajeno». El negocio
 * revirtió esa apertura: `componer` descarta las secciones que el rol solo lee (contra
 * `t_formulario_rol`), así que el resto no aparece. Pesa más el aislamiento que ver el volumen
 * ajeno.
 *
 * PER-02 vuelve a ser casi la de siempre: cada departamento ve la rejilla del día **de lo
 * suyo**, no la ajena. El aislamiento de la información es el requisito que originó este
 * encargo —el cuadro circulaba por WhatsApp y los intervenidos se anticipaban—, no una cautela
 * genérica.
 *
 * El Director sigue teniendo la suya en `/matriz`, con el documento completo.
 * ═══════════════════════════════════════════════════════════════════════════════
 *
 * SIN `VentanaCargaGuard`. Es una consulta, y `VentanaCargaGuard` solo actúa sobre
 * métodos de escritura. La ventana sí gobierna la asignación de personal, pero esa ocurre
 * en `POST /operativos/:id/personal`, que la lleva.
 */

import {
  Controller,
  Get,
  Param,
  Query,
  Res,
  StreamableFile,
  UseGuards,
} from '@nestjs/common';
import { RolDepartamental } from '@prisma/client';
import type { Response } from 'express';

import { RequierePermiso } from '../../../common/auth/decorators/requiere-permiso.decorator';
import { UsuarioActual } from '../../../common/auth/decorators/usuario-actual.decorator';
import { IdentidadGuard } from '../../../common/auth/guards/identidad.guard';
import { PermisosGuard } from '../../../common/auth/guards/permisos.guard';
import type { UsuarioAutenticado } from '../../../common/auth/interfaces/usuario-autenticado.interface';
import { departamentosQueAprueba } from '../../../common/roles/catalogo-roles';
import { ValidacionError } from '../../../common/errors/errores-dominio';
import { JornadaService } from '../application/jornada.service';
import { aJornadaResponse, type JornadaResponseDto } from './dto/jornada.dto';

@Controller('jornada')
@UseGuards(IdentidadGuard, PermisosGuard)
@RequierePermiso('jornada:ver')
export class JornadaController {
  constructor(private readonly jornada: JornadaService) {}

  /**
   * La jornada del día, con sus secciones marcadas como editables o de solo lectura.
   *
   * LOS ROLES SALEN DEL USUARIO, NUNCA DE LA PETICIÓN. Aceptarlos por parámetro dejaría que
   * cualquiera pidiera la jornada «como Director».
   *
   * SE USA LA UNIÓN `usuario.roles`, no `usuario.rol` (2026-09-14). El acceso de cada sección
   * —y por tanto si se publica su personal— es el MÁS FUERTE entre todos los roles del usuario,
   * igual que P-01 y P-02. Con un solo rol (`usuario.rol`, el primero que estrecha `RolesGuard`),
   * quien tenía varios roles veía «No se publica» en los formularios que escriben sus OTROS roles.
   */
  @Get(':fecha')
  async consultar(
    @Param('fecha') fecha: string,
    @Query('departamento') departamento: string | undefined,
    @UsuarioActual() usuario: UsuarioAutenticado,
  ): Promise<JornadaResponseDto> {
    const { jornada, aprobacion, perspectiva, departamentos, jornadasDelDia } =
      await this.jornada.componerPara(
        exigirFecha(fecha),
        usuario,
        departamentoPedido(departamento),
      );
    const aprueba = departamentosQueAprueba(usuario.roles);
    return aJornadaResponse(
      jornada,
      aprobacion,
      departamentos.map(({ departamentoNombre, ...resumen }) => ({
        ...resumen,
        nombre: departamentoNombre,
        papel:
          aprueba.includes(resumen.departamento) &&
          !usuario.roles.includes(resumen.departamento)
            ? 'APRUEBA'
            : 'LLENA',
      })),
      perspectiva.departamento,
      jornadasDelDia,
    );
  }

  /**
   * La jornada en Excel (2026-11-12): Resumen, Jornada y Datos, con el alcance del usuario.
   * `?formulario=<código>` la limita al formulario filtrado en la pantalla. Mismo permiso que
   * consultarla: quien ve su jornada puede llevársela, y nada más que eso.
   */
  @Get(':fecha/exportar')
  async exportar(
    @Param('fecha') fecha: string,
    @Query('formulario') formulario: string | undefined,
    @Query('departamento') departamento: string | undefined,
    @UsuarioActual() usuario: UsuarioAutenticado,
    @Res({ passthrough: true }) respuesta: Response,
  ): Promise<StreamableFile> {
    const documento = await this.jornada.exportar(
      exigirFecha(fecha),
      usuario,
      formulario?.trim() || undefined,
      undefined,
      departamentoPedido(departamento),
    );

    respuesta.setHeader('Content-Type', documento.tipo);
    respuesta.setHeader(
      'Content-Disposition',
      `attachment; filename="${documento.nombre}"`,
    );

    return new StreamableFile(documento.contenido);
  }
}

/**
 * El departamento que elige la pantalla (2026-11-13). Un valor que no es un departamento se ignora:
 * el servicio decide igual con los roles del usuario, y un pedido ajeno nunca amplía el alcance.
 */
function departamentoPedido(
  texto: string | undefined,
): RolDepartamental | null {
  const valor = texto?.trim();
  return valor && (Object.values(RolDepartamental) as string[]).includes(valor)
    ? (valor as RolDepartamental)
    : null;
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
