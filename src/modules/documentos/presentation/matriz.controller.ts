/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Matriz consolidada
 * Archivo: matriz.controller.ts
 * Responsabilidad: Exponer la matriz del día y su exportación.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-08-06
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 * SOLO EL `DIRECTOR`. RN-48 y PER-02.
 *
 * **Es el requisito que originó el encargo.** El cuadro completo circulaba por WhatsApp y
 * los intervenidos se anticipaban al operativo. Cada departamento ve lo suyo en P-02; la
 * vista consolidada no se sirve a perfiles departamentales, y tampoco a la DAF —que ve
 * los nueve formularios, pero solo para asignar transporte—.
 *
 * Un solo rol en el decorador, y ningún «por si acaso» adicional: la lista corta es la que
 * se revisa de un vistazo.
 * ═══════════════════════════════════════════════════════════════════════════════
 *
 * SIN `VentanaCargaGuard`. La matriz es una consulta, y la Dirección tiene que poder
 * revisarla a cualquier hora: precisamente la revisa **cuando las ventanas ya vencieron**.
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
import type { Response } from 'express';

import { RequierePermiso } from '../../../common/auth/decorators/requiere-permiso.decorator';
import { UsuarioActual } from '../../../common/auth/decorators/usuario-actual.decorator';
import { IdentidadGuard } from '../../../common/auth/guards/identidad.guard';
import { PermisosGuard } from '../../../common/auth/guards/permisos.guard';
import type { UsuarioAutenticado } from '../../../common/auth/interfaces/usuario-autenticado.interface';
import { ValidacionError } from '../../../common/errors/errores-dominio';
import { NOMBRE_ROL } from '../../../common/roles/catalogo-roles';
import {
  MatrizConsolidadaService,
  type FormatoMatriz,
} from '../application/matriz-consolidada.service';
import { aMatrizResponse, type MatrizResponseDto } from './dto/matriz.dto';
import { MatrizAccesoGuard } from './matriz-acceso.guard';

/*
  EL PERMISO Y ADEMÁS EL ROL DIRECTOR, EN TODO EL CONTROLADOR (2026-11-13). `MatrizAccesoGuard` va
  detrás de `PermisosGuard` en la clase: ver, PDF y Excel responden 403 a cualquier otro rol aunque
  «Permisos por rol» le conceda `matriz:ver`. El Aprobador ya no la ve (ver la cabecera de la guarda).
*/
@Controller('matriz')
@UseGuards(IdentidadGuard, PermisosGuard, MatrizAccesoGuard)
@RequierePermiso('matriz:ver')
export class MatrizController {
  constructor(private readonly matriz: MatrizConsolidadaService) {}

  /** La matriz del día, con los nueve formularios y sus colores. Solo la Dirección (RN-48). */
  @Get(':fecha')
  async consultar(@Param('fecha') fecha: string): Promise<MatrizResponseDto> {
    return aMatrizResponse(await this.matriz.componer(exigirFecha(fecha)));
  }

  /**
   * RN-47. El documento formal, para archivar y firmar.
   *
   * Se responde como descarga con nombre propio: abrir el PDF en una pestaña dejaría al
   * navegador decidir el nombre del archivo, y el documento se archiva por su fecha.
   *
   * `?formato=xlsx` (2026-11-11) la descarga en Excel; sin él, o con `pdf`, el PDF de siempre.
   * `?formulario=<código>` (2026-11-12) limita el Excel al formulario filtrado en la pantalla, y
   * el libro dice quién lo exportó (nombre y rol activo).
   *
   * `MatrizAccesoGuard` (en la clase) fija el rol activo, el que el libro escribe en «Exportado
   * por»: la Dirección.
   */
  @Get(':fecha/exportar')
  async exportar(
    @Param('fecha') fecha: string,
    @Query('formato') formato: string | undefined,
    @Query('formulario') formulario: string | undefined,
    @UsuarioActual() usuario: UsuarioAutenticado,
    @Res({ passthrough: true }) respuesta: Response,
  ): Promise<StreamableFile> {
    const documento = await this.matriz.exportar(
      exigirFecha(fecha),
      exigirFormato(formato),
      {
        formulario: formulario?.trim() || undefined,
        quien: { nombre: usuario.nombre, rol: NOMBRE_ROL[usuario.rol] },
      },
    );

    respuesta.setHeader('Content-Type', documento.tipo);
    respuesta.setHeader(
      'Content-Disposition',
      `attachment; filename="${documento.nombre}"`,
    );

    return new StreamableFile(documento.contenido);
  }
}

/** `pdf` por omisión; `xlsx` para el Excel. Otro valor es un 400 con palabras. */
function exigirFormato(texto: string | undefined): FormatoMatriz {
  if (texto === undefined || texto === '' || texto === 'pdf') return 'pdf';
  if (texto === 'xlsx') return 'xlsx';
  throw new ValidacionError('El formato admite pdf o xlsx.', {
    formato: texto,
  });
}

/** Mismo criterio que en M-13, M-14, M-16, M-17 y M-18: `@db.Date` se lee en UTC. */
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
