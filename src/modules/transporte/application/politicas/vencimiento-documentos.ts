/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Transporte DAF · versión consolidada
 * Archivo: vencimiento-documentos.ts
 * Responsabilidad: Avisar de la matrícula y el SOAT vencidos o por vencer de un vehículo.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-10-07
 *
 * Los vencimientos son columnas `@db.Date` (sin hora ni huso) y se comparan como días de
 * calendario contra el HOY DE QUITO (America/Guayaquil), nunca contra el día UTC: a las 20H00 de
 * Quito ya es mañana en UTC y un SOAT que vence hoy saldría «vencido». La anticipación del aviso es
 * el parámetro DAF_DIAS_AVISO_VENCIMIENTO (regla 2).
 *
 * `alertasDeVencimiento` es pura; `hoyEnGuayaquil` solo formatea el instante que recibe.
 */

export type DocumentoVehiculo = 'SOAT' | 'MATRICULA';

export interface AlertaVencimiento {
  documento: DocumentoVehiculo;
  /** AAAA-MM-DD. */
  vence: string;
  /** Días que faltan (negativo si ya venció; 0 = vence hoy). */
  dias: number;
  estado: 'VENCIDO' | 'POR_VENCER';
}

const ZONA = 'America/Guayaquil';
const MS_DIA = 86_400_000;

const formatoDia = new Intl.DateTimeFormat('en-CA', {
  timeZone: ZONA,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** El día de calendario de Quito para un instante, como AAAA-MM-DD. */
export function hoyEnGuayaquil(ahora: Date = new Date()): string {
  return formatoDia.format(ahora);
}

/** Días de calendario entre dos AAAA-MM-DD (b − a). */
function diasEntre(a: string, b: string): number {
  const utc = (t: string) => {
    const [anio, mes, dia] = t.split('-').map(Number);
    return Date.UTC(anio, mes - 1, dia);
  };
  return Math.round((utc(b) - utc(a)) / MS_DIA);
}

/** Una columna @db.Date (medianoche UTC) → AAAA-MM-DD sin desplazarla. */
function claveDia(fecha: Date): string {
  return fecha.toISOString().slice(0, 10);
}

/**
 * Las alertas de un vehículo: VENCIDO si la fecha ya pasó, POR_VENCER si vence hoy o dentro de
 * `diasAviso` días. Sin fecha registrada no hay alerta. Orden: SOAT, MATRICULA.
 */
export function alertasDeVencimiento(
  vehiculo: { soatVencimiento: Date | null; matriculaVencimiento: Date | null },
  hoy: string,
  diasAviso: number,
): AlertaVencimiento[] {
  const documentos: [DocumentoVehiculo, Date | null][] = [
    ['SOAT', vehiculo.soatVencimiento],
    ['MATRICULA', vehiculo.matriculaVencimiento],
  ];
  const alertas: AlertaVencimiento[] = [];
  for (const [documento, fecha] of documentos) {
    if (!fecha) continue;
    const vence = claveDia(fecha);
    const dias = diasEntre(hoy, vence);
    if (dias < 0) alertas.push({ documento, vence, dias, estado: 'VENCIDO' });
    else if (dias <= diasAviso)
      alertas.push({ documento, vence, dias, estado: 'POR_VENCER' });
  }
  return alertas;
}
