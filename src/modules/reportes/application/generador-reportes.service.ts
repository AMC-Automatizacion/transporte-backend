/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Reportes · generador
 * Archivo: generador-reportes.service.ts
 * Responsabilidad: Llevar un pedido (tipo, filtros, columnas, formato) hasta el archivo: datos, tabla,
 *                  documento y exportador. Lo usan la descarga directa y el trabajador.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-10
 *
 * REEMPLAZA A `ExportacionReportesService` (2026-11-09), que armaba el documento en memoria y lo
 * devolvía como Buffer. Ahora el exportador escribe en un stream (el almacén cifrado) e informa el
 * avance, y la traza la escribe quien guarda la ejecución (`EjecucionesReportesService`).
 *
 * El periodo, el alcance y las columnas se validan SIEMPRE aquí, también al encolar: un pedido que
 * va a fallar se rechaza en el momento con su 400 o su 403.
 */

import { Injectable } from '@nestjs/common';
import type { RolDepartamental } from '@prisma/client';
import type { Writable } from 'node:stream';

import { PermisosService } from '../../../common/auth/application/permisos.service';
import { ApplicationError } from '../../../common/errors/application.error';
import { CODIGOS_ERROR } from '../../../common/errors/codigos-error';
import { AutorizacionError } from '../../../common/errors/errores-dominio';
import { ParametroPoliticaService } from '../../configuracion/application/parametro-politica.service';
import { AlcanceReportesService } from './alcance-reportes.service';
import { exportarReporteCsv } from './exportador-reporte-csv';
import { exportarReportePdf, type AlAvanzar } from './exportador-reporte-pdf';
import { exportarReporteXlsx } from './exportador-reporte-xlsx';
import { tieneRolDeReportes } from './politicas/acceso-reportes';
import {
  TIPOS_REPORTE,
  type Alcance,
  type TipoReporte,
} from './politicas/alcance-reporte';
import {
  CATALOGO_REPORTES,
  columnasElegidas,
  type ColumnaCatalogo,
} from './politicas/catalogo-reporte';
import { documentoDe } from './politicas/documento-reporte';
import { bytesEstimados } from './politicas/ejecucion-reporte';
import type { Periodo } from './politicas/periodo-reporte';
import { proyectar } from './politicas/tabla-principal';
import { ReportesService, type FiltrosReporte } from './reportes.service';

export type FormatoExportacion = 'pdf' | 'xlsx' | 'csv';

export const FORMATOS_EXPORTACION: readonly FormatoExportacion[] = [
  'pdf',
  'xlsx',
  'csv',
];

export const TIPO_MIME: Record<FormatoExportacion, string> = {
  pdf: 'application/pdf',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  csv: 'text/csv; charset=utf-8',
};

/** Lo que alguien pide exportar. */
export interface PedidoReporte {
  tipo: TipoReporte;
  formato: FormatoExportacion;
  filtros: FiltrosReporte;
  /** Claves del catálogo en orden; sin ellas, las por defecto. */
  columnas?: readonly string[];
  roles: readonly RolDepartamental[];
}

/** Un pedido ya validado. */
export interface PedidoValidado {
  alcance: Alcance;
  periodo: Periodo & { dias: number };
  columnas: ColumnaCatalogo[];
}

/** Los topes que la pantalla necesita conocer (todos parametrizados). */
export interface LimitesReportes {
  rangoMaxDias: number;
  descargaDirectaMaxDias: number;
  caducidadDias: number;
  enCursoMax: number;
}

/** Valores de siembra, por si un parámetro aún no existe en la base. */
const POR_DEFECTO = {
  REPORTES_DESCARGA_DIRECTA_MAX_DIAS: 31,
  REPORTES_CADUCIDAD_DIAS: 7,
  REPORTES_EN_CURSO_MAX_USUARIO: 3,
} as const;

/** «10/11/2026 16:40», en la hora de Quito. */
const ahoraEnQuito = (momento: Date): string =>
  new Intl.DateTimeFormat('es-EC', {
    timeZone: 'America/Guayaquil',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(momento);

const FORMATO_DE_ESTIMACION = {
  pdf: 'PDF',
  xlsx: 'XLSX',
  csv: 'CSV',
} as const;

@Injectable()
export class GeneradorReportesService {
  constructor(
    private readonly reportes: ReportesService,
    private readonly parametros: ParametroPoliticaService,
    private readonly permisos: PermisosService,
    private readonly alcances: AlcanceReportesService,
  ) {}

  /**
   * ¿Los roles dados pueden pedir este reporte? Hace falta el rol de reportes (por ahora DIRECTOR,
   * `acceso-reportes.ts`) Y el permiso del reporte. Se pregunta en cada paso.
   */
  async tienePermiso(
    tipo: TipoReporte,
    roles: readonly RolDepartamental[],
  ): Promise<boolean> {
    if (!tieneRolDeReportes(roles)) return false;
    return (await this.permisos.permisosDeRoles([...roles])).has(
      `reportes:${tipo}`,
    );
  }

  /** 403 si los roles no tienen el permiso de este reporte. */
  async exigirPermiso(
    tipo: TipoReporte,
    roles: readonly RolDepartamental[],
  ): Promise<void> {
    if (!(await this.tienePermiso(tipo, roles))) {
      throw new AutorizacionError(
        CODIGOS_ERROR.PERMISO_INSUFICIENTE,
        'Su perfil no tiene el permiso necesario para realizar esta acción.',
        { permisos: [`reportes:${tipo}`] },
      );
    }
  }

  /**
   * Lo que la pantalla necesita para armar el generador: los topes y, de cada reporte que puede
   * ver, su alcance (los formularios que el filtro ofrece) y su catálogo de columnas.
   */
  async configuracion(roles: readonly RolDepartamental[]) {
    const tipos: {
      tipo: TipoReporte;
      alcance: Alcance;
      columnas: ColumnaCatalogo[];
    }[] = [];
    for (const tipo of TIPOS_REPORTE) {
      if (!(await this.tienePermiso(tipo, roles))) continue;
      try {
        const alcance = await this.alcances.resolver(tipo, roles);
        tipos.push({ tipo, alcance, columnas: [...CATALOGO_REPORTES[tipo]] });
      } catch (error) {
        // Sin formularios en su alcance, ese reporte no tiene nada que mostrar: no se ofrece.
        if (!(error instanceof ApplicationError)) throw error;
      }
    }
    return { ...(await this.limites()), tipos };
  }

  /** Permiso, columnas, periodo y alcance; 400 o 403 si algo no corresponde. */
  async validar(pedido: PedidoReporte): Promise<PedidoValidado> {
    await this.exigirPermiso(pedido.tipo, pedido.roles);
    const columnas = columnasElegidas(pedido.tipo, pedido.columnas);
    const { alcance, periodo } = await this.reportes.contexto(
      pedido.tipo,
      pedido.filtros,
      pedido.roles,
    );
    return { alcance, periodo, columnas };
  }

  /** Cuántas filas tendría la tabla y un tamaño aproximado del archivo. */
  async estimar(
    pedido: PedidoReporte,
  ): Promise<{ filas: number; bytes: number; dias: number }> {
    await this.exigirPermiso(pedido.tipo, pedido.roles);
    const columnas = columnasElegidas(pedido.tipo, pedido.columnas);
    const tabla = await this.reportes.tabla(
      pedido.tipo,
      pedido.filtros,
      pedido.roles,
    );
    return {
      filas: tabla.filas.length,
      bytes: bytesEstimados(
        FORMATO_DE_ESTIMACION[pedido.formato],
        tabla.filas.length,
        columnas.length,
      ),
      dias: tabla.periodo.dias,
    };
  }

  /**
   * Genera el archivo en `destino`. `alAvanzar` recibe la fracción de filas escritas; la consulta
   * ocurre antes de la primera llamada.
   */
  async generar(
    pedido: PedidoReporte,
    destino: Writable,
    alAvanzar: AlAvanzar = () => undefined,
  ): Promise<{ filas: number; periodo: Periodo; alcance: Alcance }> {
    const columnas = columnasElegidas(pedido.tipo, pedido.columnas);
    const tabla = await this.reportes.tabla(
      pedido.tipo,
      pedido.filtros,
      pedido.roles,
    );
    const zona =
      pedido.filtros.zonaId !== undefined
        ? await this.reportes.nombreDeZona(pedido.filtros.zonaId)
        : null;
    const documento = documentoDe(
      pedido.tipo,
      tabla,
      { columnas, filas: proyectar(tabla.filas, columnas) },
      { zona, generadoEn: ahoraEnQuito(new Date()) },
    );
    alAvanzar(0);
    const exportador = {
      pdf: exportarReportePdf,
      xlsx: exportarReporteXlsx,
      csv: exportarReporteCsv,
    }[pedido.formato];
    await exportador(documento, destino, alAvanzar);
    return {
      filas: tabla.filas.length,
      periodo: tabla.periodo,
      alcance: tabla.alcance,
    };
  }

  /** El nombre de una zonal, para el título de la ejecución. */
  nombreDeZona(zonaId: number): Promise<string | null> {
    return this.reportes.nombreDeZona(zonaId);
  }

  async limites(): Promise<LimitesReportes> {
    const [rangoMaxDias, descargaDirectaMaxDias, caducidadDias, enCursoMax] =
      await Promise.all([
        this.reportes.maxDias(),
        this.entero('REPORTES_DESCARGA_DIRECTA_MAX_DIAS'),
        this.entero('REPORTES_CADUCIDAD_DIAS'),
        this.entero('REPORTES_EN_CURSO_MAX_USUARIO'),
      ]);
    return { rangoMaxDias, descargaDirectaMaxDias, caducidadDias, enCursoMax };
  }

  private async entero(clave: keyof typeof POR_DEFECTO): Promise<number> {
    try {
      return await this.parametros.obtenerEntero(clave);
    } catch {
      return POR_DEFECTO[clave];
    }
  }
}
