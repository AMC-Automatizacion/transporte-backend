/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Reportes · generador
 * Archivo: catalogo-reporte.ts
 * Responsabilidad: Decidir qué columnas puede llevar la tabla de cada reporte y cuáles van por defecto.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-10
 *
 * UNA LISTA CERRADA, NUNCA SQL LIBRE. Quien exporta elige columnas de aquí y en el orden que quiera;
 * una clave que no está es 400. El orden recibido es el orden del archivo en PDF, Excel y CSV.
 *
 * NUNCA CÉDULA, TELÉFONO NI CORREO (decisión del 2026-11-09, confirmada el 2026-11-10 al revisar la
 * referencia visual, que traía «Cédula» en Personal).
 *
 * Las columnas y las que van por defecto son las de la referencia «Reportes — generador»; el grano
 * de cada tabla está en `tabla-principal.ts`.
 */

import { ValidacionError } from '../../../../common/errors/errores-dominio';
import type { TipoReporte } from './alcance-reporte';

export interface ColumnaCatalogo {
  clave: string;
  titulo: string;
  /** Números: a la derecha y como número en Excel. */
  numerica?: boolean;
  /** Ancho relativo en el PDF y en Excel (1 por omisión). */
  peso?: number;
  porDefecto: boolean;
}

export const CATALOGO_REPORTES: Record<
  TipoReporte,
  readonly ColumnaCatalogo[]
> = {
  operativos: [
    {
      clave: 'identificador',
      titulo: 'Identificador',
      peso: 1.5,
      porDefecto: true,
    },
    { clave: 'fecha', titulo: 'Fecha', porDefecto: true },
    { clave: 'formulario', titulo: 'Formulario', peso: 1.6, porDefecto: true },
    {
      clave: 'departamento',
      titulo: 'Departamento',
      peso: 1.4,
      porDefecto: false,
    },
    { clave: 'horario', titulo: 'Horario', porDefecto: false },
    { clave: 'personal', titulo: 'Personal', numerica: true, porDefecto: true },
    { clave: 'zonal', titulo: 'Zonal', peso: 1.6, porDefecto: true },
    { clave: 'punto', titulo: 'Punto', peso: 1.8, porDefecto: false },
    {
      clave: 'tipoControl',
      titulo: 'Tipo de control',
      peso: 1.6,
      porDefecto: false,
    },
    { clave: 'transporte', titulo: 'Transporte', peso: 1.2, porDefecto: false },
    { clave: 'conductor', titulo: 'Conductor', peso: 1.6, porDefecto: false },
    { clave: 'placa', titulo: 'Placa', porDefecto: false },
    {
      clave: 'estado',
      titulo: 'Estado del transporte',
      peso: 1.3,
      porDefecto: true,
    },
  ],
  personal: [
    { clave: 'persona', titulo: 'Persona', peso: 2.2, porDefecto: true },
    { clave: 'cargo', titulo: 'Cargo', peso: 1.8, porDefecto: true },
    { clave: 'area', titulo: 'Área', peso: 1.4, porDefecto: false },
    {
      clave: 'operativos',
      titulo: 'Operativos',
      numerica: true,
      porDefecto: true,
    },
    { clave: 'horas', titulo: 'Horas', numerica: true, porDefecto: true },
    { clave: 'nivelCarga', titulo: 'Nivel de carga', porDefecto: true },
    {
      clave: 'ausencias',
      titulo: 'Días de ausencia',
      numerica: true,
      porDefecto: false,
    },
  ],
  transporte: [
    { clave: 'placa', titulo: 'Placa', porDefecto: true },
    { clave: 'conductor', titulo: 'Conductor', peso: 2, porDefecto: true },
    {
      clave: 'traslados',
      titulo: 'Traslados',
      numerica: true,
      porDefecto: true,
    },
    {
      clave: 'horas',
      titulo: 'Jornada más larga (h)',
      numerica: true,
      porDefecto: true,
    },
    {
      clave: 'operativosAtendidos',
      titulo: 'Operativos atendidos',
      numerica: true,
      porDefecto: false,
    },
    { clave: 'hojaRuta', titulo: 'Hoja de ruta', peso: 1.3, porDefecto: true },
    {
      clave: 'guardaFinal',
      titulo: 'Guarda final',
      peso: 1.4,
      porDefecto: false,
    },
  ],
  zonas: [
    { clave: 'zonal', titulo: 'Zonal', peso: 2, porDefecto: true },
    { clave: 'sector', titulo: 'Sector', porDefecto: false },
    {
      clave: 'operativos',
      titulo: 'Operativos',
      numerica: true,
      porDefecto: true,
    },
    { clave: 'personas', titulo: 'Personas', numerica: true, porDefecto: true },
    { clave: 'pct', titulo: '% del total', numerica: true, porDefecto: true },
    {
      clave: 'formularios',
      titulo: 'Formularios',
      peso: 1.8,
      porDefecto: false,
    },
  ],
};

/** Las claves por defecto de un reporte, en el orden del catálogo. */
export const columnasPorDefecto = (tipo: TipoReporte): string[] =>
  CATALOGO_REPORTES[tipo].filter((c) => c.porDefecto).map((c) => c.clave);

/**
 * Las columnas pedidas, validadas y en el orden recibido. Sin pedido, las por defecto. Vacía, una
 * clave que no existe o una repetida → 400.
 */
export function columnasElegidas(
  tipo: TipoReporte,
  claves: readonly string[] | undefined,
): ColumnaCatalogo[] {
  if (claves === undefined) {
    return CATALOGO_REPORTES[tipo].filter((c) => c.porDefecto);
  }
  if (claves.length === 0) {
    throw new ValidacionError('Elija al menos una columna.', { columnas: [] });
  }
  const repetidas = claves.filter((c, i) => claves.indexOf(c) !== i);
  if (repetidas.length > 0) {
    throw new ValidacionError(`La columna «${repetidas[0]}» está repetida.`, {
      columnas: claves,
    });
  }
  return claves.map((clave) => {
    const columna = CATALOGO_REPORTES[tipo].find((c) => c.clave === clave);
    if (!columna) {
      throw new ValidacionError(
        `La columna «${clave}» no existe en este reporte.`,
        { columna: clave, tipo },
      );
    }
    return columna;
  });
}
