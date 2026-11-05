/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Formularios y catálogos
 * Archivo: reporte-nombres-zonales.logica.ts
 * Responsabilidad: Listar las zonales de formulario cuyo nombre difiere del de su zona de la ciudad.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-05
 *
 * Se corre ANTES de instalar la migración `20261105120000_zonal_formulario_sin_nombre`, que borra
 * `zofo_nombre` porque el nombre de una zonal pasa a ser el de «Zonas de la ciudad». La migración
 * se detiene si hay diferencias; este reporte las muestra antes, sin tocar nada, para decidir cada
 * caso. Después de la migración la columna ya no existe y el reporte lo dice.
 */

import type { PrismaClient } from '@prisma/client';

/** Una zonal de formulario con un nombre distinto al de su zona. */
export interface NombreDistinto {
  formulario: number;
  zonaId: number;
  nombreEnFormulario: string;
  nombreDeLaZona: string;
}

export type ResultadoReporte =
  | { estado: 'SIN_COLUMNA' }
  | { estado: 'LISTO'; distintos: NombreDistinto[] };

/** Lo que el reporte necesita del cliente de Prisma: solo consultas de lectura. */
export type ClienteReporte = Pick<PrismaClient, '$queryRaw'>;

export async function buscarNombresDistintos(
  db: ClienteReporte,
): Promise<ResultadoReporte> {
  const [columna] = await db.$queryRaw<{ existe: boolean }[]>`
    SELECT EXISTS (
      SELECT 1 FROM information_schema.columns
       WHERE table_schema = 'public'
         AND table_name = 't_zonal_formulario'
         AND column_name = 'zofo_nombre'
    ) AS existe`;
  if (!columna?.existe) return { estado: 'SIN_COLUMNA' };

  // SQL crudo: el cliente de Prisma ya no conoce la columna.
  const distintos = await db.$queryRaw<NombreDistinto[]>`
    SELECT f.form_numero  AS formulario,
           z.zona_id      AS "zonaId",
           zf.zofo_nombre AS "nombreEnFormulario",
           z.zona_nombre  AS "nombreDeLaZona"
      FROM public.t_zonal_formulario zf
      JOIN public.t_zonal z ON z.zona_id = zf.zona_id
      JOIN public.t_formulario f ON f.form_id = zf.form_id
     WHERE zf.zofo_nombre <> z.zona_nombre
     ORDER BY f.form_numero, z.zona_orden`;
  return { estado: 'LISTO', distintos };
}

export function formatearReporte(resultado: ResultadoReporte): string {
  if (resultado.estado === 'SIN_COLUMNA') {
    return 'La migración 20261105120000_zonal_formulario_sin_nombre ya se aplicó: las zonales toman el nombre de «Zonas de la ciudad».';
  }
  if (resultado.distintos.length === 0) {
    return 'Todas las zonales de formulario tienen el nombre de su zona. La migración 20261105120000_zonal_formulario_sin_nombre puede aplicarse.';
  }
  const lineas = resultado.distintos.map(
    (fila) =>
      `  · Formulario ${fila.formulario}, zona ${fila.zonaId}: «${fila.nombreEnFormulario}» (la zona se llama «${fila.nombreDeLaZona}»)`,
  );
  return [
    `Zonales de formulario con un nombre distinto al de su zona: ${resultado.distintos.length}`,
    ...lineas,
    '',
    'La migración 20261105120000_zonal_formulario_sin_nombre se detendrá hasta decidir cada caso:',
    'renombrar la zona en «Zonas de la ciudad» o aceptar el nombre del maestro.',
  ].join('\n');
}
