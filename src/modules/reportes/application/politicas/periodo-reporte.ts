/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Reportes
 * Archivo: periodo-reporte.ts
 * Responsabilidad: Validar el periodo Desde–Hasta de un reporte y derivar el anterior de igual largo.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-09
 *
 * ES UNA FUNCIÓN PURA. Las fechas viajan como texto AAAA-MM-DD (regla de las columnas `@db.Date`):
 * convertirlas a `Date` en Quito las desplazaría un día. El calendario lo resuelven las utilidades de
 * «Mis operativos» (`rango-consulta.ts`), que ya hacen exactamente esto.
 *
 * EL TOPE ES UN PARÁMETRO (`REPORTES_RANGO_MAX_DIAS`, siembra 92), no una constante: un trimestre
 * entero se consulta de una vez y la DAF o la Dirección lo cambian sin desplegar.
 */

import { ValidacionError } from '../../../../common/errors/errores-dominio';
import {
  diasDelRango,
  esFechaValida,
  sumarDiasIso,
} from '../../../operativos/application/politicas/rango-consulta';

/** Clave del parámetro con el máximo de días por consulta. */
export const CLAVE_RANGO_REPORTES = 'REPORTES_RANGO_MAX_DIAS';

/** Valor si el parámetro aún no está sembrado (la migración lo siembra con este mismo valor). */
export const RANGO_REPORTES_POR_DEFECTO = 92;

/** Un periodo, los dos extremos inclusive. */
export interface Periodo {
  desde: string;
  hasta: string;
}

/**
 * El periodo pedido, validado. Fecha mal escrita, «hasta» antes de «desde» o más días que el tope
 * → 400, con un mensaje para quien consulta.
 */
export function exigirPeriodo(
  desde: string,
  hasta: string,
  maxDias: number,
): Periodo & { dias: number } {
  for (const [campo, texto] of [
    ['desde', desde],
    ['hasta', hasta],
  ] as const) {
    if (!esFechaValida(texto)) {
      throw new ValidacionError(
        `«${texto}» no es una fecha válida. Se escribe como AAAA-MM-DD.`,
        { [campo]: texto },
      );
    }
  }
  if (hasta < desde) {
    throw new ValidacionError(
      'La fecha «Hasta» no puede ser anterior a «Desde».',
      { desde, hasta },
    );
  }
  const dias = diasDelRango(desde, hasta);
  if (dias > maxDias) {
    throw new ValidacionError(
      `El periodo no puede pasar de ${maxDias} días (pidió ${dias}). Acórtelo o consulte por partes.`,
      { desde, hasta, dias, maxDias },
    );
  }
  return { desde, hasta, dias };
}

/** El periodo inmediatamente anterior, del mismo largo: contra él se mide la variación. */
export function periodoAnterior(periodo: Periodo): Periodo {
  const dias = diasDelRango(periodo.desde, periodo.hasta);
  return {
    desde: sumarDiasIso(periodo.desde, -dias),
    hasta: sumarDiasIso(periodo.desde, -1),
  };
}

/** Todas las fechas del periodo, en orden: el gráfico muestra también los días sin operativos. */
export function fechasDelPeriodo(periodo: Periodo): string[] {
  const dias = diasDelRango(periodo.desde, periodo.hasta);
  return Array.from({ length: dias }, (_, indice) =>
    sumarDiasIso(periodo.desde, indice),
  );
}
