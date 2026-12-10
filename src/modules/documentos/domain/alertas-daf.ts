/**
 * App: Cuadro de Colores
 * Módulo: Documentos
 * Feature: Jornada del Día y Matriz Consolidada
 * Archivo: alertas-daf.ts
 * Responsabilidad: Las alertas que resuelve la DAF y su ocultamiento mientras la jornada no está
 *   aprobada por completo.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-12-09
 *
 * Plan `docs/PLAN-daf-tras-aprobacion.md` (D3, D4). La DAF asigna vehículo y conductor recién
 * cuando todas las áreas aprobaron su parte. Antes de eso, la falta de conductor no es pendiente
 * de ningún departamento ni Aprobador: la Jornada, la Matriz y sus exportaciones no la muestran.
 * Las alertas siguen guardadas y naciendo como siempre (Planificar el día no cambia); solo se
 * ocultan al componer.
 */

/** ALV-02 sin conductor, ALV-03 sin placa, ALV-04 nocturno sin conductor, ALV-07 transporte liberado. */
export const CODIGOS_DAF: readonly string[] = [
  'ALV-02',
  'ALV-03',
  'ALV-04',
  'ALV-07',
];

/** Lo que se escribe en Conductor y Placa mientras la DAF espera la aprobación. */
export const TEXTO_VEHICULO_DAF_EN_ESPERA =
  'Vehículo DAF - se asigna cuando se apruebe la jornada';

/** Un operativo con sus alertas guardadas (JSON de `oper_alertas`). */
interface ConAlertas {
  alertas: unknown;
}

/** La marca que deja `sinAlertasDaf`: pide vehículo DAF y espera la aprobación. */
export interface ConEsperaDaf {
  esperaDaf?: boolean;
}

const codigoDe = (alerta: unknown): string | null =>
  typeof alerta === 'object' && alerta !== null && 'codigo' in alerta
    ? String((alerta as { codigo: unknown }).codigo)
    : null;

/**
 * Sin la jornada aprobada, quita de cada operativo las alertas de la DAF y marca `esperaDaf` en
 * los que tenían alguna. Aprobada, los devuelve tal cual.
 */
export function sinAlertasDaf<T extends ConAlertas>(
  operativos: readonly T[],
  jornadaAprobada: boolean,
): (T & ConEsperaDaf)[] {
  if (jornadaAprobada) return [...operativos];
  return operativos.map((operativo) => {
    const alertas = Array.isArray(operativo.alertas) ? operativo.alertas : [];
    const propias = alertas.filter(
      (alerta) => !CODIGOS_DAF.includes(codigoDe(alerta) ?? ''),
    );
    if (propias.length === alertas.length) return operativo;
    return { ...operativo, alertas: propias, esperaDaf: true };
  });
}
