/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Transporte requerido
 * Archivo: reporte-transporte-sin-vehiculo.logica.ts
 * Responsabilidad: Listar lo que la migración del 2026-11-09 corregirá en los formularios sin vehículo.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-09
 *
 * Se corre ANTES de instalar `20261109120000_transporte_segun_politica_formulario`, que pasa a
 * Propios medios el transporte por defecto de los formularios `NO_APLICA` y los operativos activos
 * de esos formularios que piden vehículo. La migración se detiene si alguno ya tiene conductor; este
 * reporte lo muestra antes, sin tocar nada.
 */

import type { PrismaClient } from '@prisma/client';

/** Un formulario sin vehículo cuyo transporte por defecto lo pide. */
export interface FormularioPorCorregir {
  formulario: number;
  codigo: string;
  tipoDefecto: string;
}

/** Un operativo activo de un formulario sin vehículo con un tipo que lo pide. */
export interface OperativoPorCorregir {
  identificador: string;
  formulario: number;
  tipoTransporte: string;
  /** Con conductor (en el operativo o en un tramo): la migración se detiene. */
  conConductor: boolean;
}

export interface ResultadoReporte {
  formularios: FormularioPorCorregir[];
  operativos: OperativoPorCorregir[];
}

/** Lo que el reporte necesita del cliente de Prisma: solo consultas de lectura. */
export type ClienteReporte = Pick<PrismaClient, '$queryRaw'>;

const MIGRACION = '20261109120000_transporte_segun_politica_formulario';

export async function buscarTransporteSinVehiculo(
  db: ClienteReporte,
): Promise<ResultadoReporte> {
  const formularios = await db.$queryRaw<FormularioPorCorregir[]>`
    SELECT form_numero AS formulario,
           form_codigo AS codigo,
           form_tipo_transporte_defecto::text AS "tipoDefecto"
      FROM public.t_formulario
     WHERE form_politica_vehiculo = 'NO_APLICA'
       AND form_tipo_transporte_defecto NOT IN ('PROPIOS_MEDIOS', 'OTRA_INSTITUCION')
     ORDER BY form_numero`;
  const operativos = await db.$queryRaw<OperativoPorCorregir[]>`
    SELECT o.oper_identificador AS identificador,
           f.form_numero AS formulario,
           o.oper_tipo_transporte::text AS "tipoTransporte",
           (o.cond_id IS NOT NULL OR EXISTS (
              SELECT 1 FROM public.t_tramo_transporte t
               WHERE t.oper_id = o.oper_id AND t.cond_id IS NOT NULL)) AS "conConductor"
      FROM public.t_operativo o
      JOIN public.t_formulario f ON f.form_id = o.form_id
     WHERE o.oper_activo
       AND f.form_politica_vehiculo = 'NO_APLICA'
       AND o.oper_tipo_transporte NOT IN ('PROPIOS_MEDIOS', 'OTRA_INSTITUCION')
     ORDER BY f.form_numero, o.oper_identificador`;
  return { formularios, operativos };
}

export function formatearReporte(resultado: ResultadoReporte): string {
  const { formularios, operativos } = resultado;
  if (formularios.length === 0 && operativos.length === 0) {
    return `Nada que corregir: los formularios sin vehículo solo tienen Propios medios u Otra institución. La migración ${MIGRACION} puede aplicarse.`;
  }
  const lineas: string[] = [];
  if (formularios.length > 0) {
    lineas.push(
      `Formularios sin vehículo cuyo transporte por defecto pasará a Propios medios: ${formularios.length}`,
      ...formularios.map(
        (fila) =>
          `  · Formulario ${fila.formulario} · ${fila.codigo} (hoy ${fila.tipoDefecto})`,
      ),
    );
  }
  if (operativos.length > 0) {
    if (lineas.length > 0) lineas.push('');
    lineas.push(
      `Operativos activos que pasarán a Propios medios: ${operativos.length}`,
      ...operativos.map(
        (fila) =>
          `  · ${fila.identificador} (formulario ${fila.formulario}, hoy ${fila.tipoTransporte})${
            fila.conConductor ? ' · CON CONDUCTOR' : ''
          }`,
      ),
    );
  }
  const conConductor = operativos.filter((fila) => fila.conConductor).length;
  lineas.push(
    '',
    conConductor > 0
      ? `La migración ${MIGRACION} se detendrá: ${conConductor} ${
          conConductor === 1 ? 'operativo tiene' : 'operativos tienen'
        } conductor. La DAF debe quitar esa asignación antes.`
      : `La migración ${MIGRACION} puede aplicarse.`,
  );
  return lineas.join('\n');
}
