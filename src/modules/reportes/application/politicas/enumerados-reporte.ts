/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Reportes · generador
 * Archivo: enumerados-reporte.ts
 * Responsabilidad: Traducir tipo y formato entre la API (minúsculas, como las rutas) y la base.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-10
 *
 * La API usa `operativos` y `pdf` desde el 2026-11-09 (`/reportes/operativos/pdf`); los enumerados
 * de la base van en mayúsculas como todos los del esquema. La traducción vive en un solo sitio.
 */

import type { FormatoReporte, TipoReporte as TipoPrisma } from '@prisma/client';

import type { FormatoExportacion } from '../generador-reportes.service';
import type { TipoReporte } from './alcance-reporte';

export const aTipoPrisma = (tipo: TipoReporte): TipoPrisma =>
  tipo.toUpperCase() as TipoPrisma;

export const deTipoPrisma = (tipo: TipoPrisma): TipoReporte =>
  tipo.toLowerCase() as TipoReporte;

export const aFormatoPrisma = (formato: FormatoExportacion): FormatoReporte =>
  formato.toUpperCase() as FormatoReporte;

export const deFormatoPrisma = (formato: FormatoReporte): FormatoExportacion =>
  formato.toLowerCase() as FormatoExportacion;
