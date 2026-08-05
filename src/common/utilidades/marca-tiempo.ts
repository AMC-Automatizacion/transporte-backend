/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Trazabilidad
 * Archivo: marca-tiempo.ts
 * Responsabilidad: Componer marcas de tiempo ISO 8601 con el desfase de la zona
 *                  horaria institucional.
 * Desarrollador: Steven Matute
 * Fecha: 2026-08-05
 *
 * `toISOString()` devuelve siempre UTC, y el formato de error del apartado §11.2
 * de la guía muestra el desfase local: `2026-07-31T09:14:22-05:00`.
 *
 * La zona se toma de la configuración y NO de la del proceso: `dotenv` carga TZ
 * después de que Node haya fijado su zona horaria, de modo que en desarrollo local
 * el proceso puede estar en otra distinta a `America/Guayaquil`. Formatear con la
 * zona explícita hace el resultado independiente de dónde se ejecute.
 */

import { appConfig } from '../../config/app.config';

type ParteFecha = 'year' | 'month' | 'day' | 'hour' | 'minute' | 'second';

/**
 * Devuelve la fecha en ISO 8601 con el desfase de la zona indicada.
 * @example "2026-08-05T09:14:22-05:00"
 */
export function marcaDeTiempo(
  fecha: Date = new Date(),
  zonaHoraria: string = appConfig.zonaHoraria,
): string {
  const formateador = new Intl.DateTimeFormat('en-CA', {
    timeZone: zonaHoraria,
    hour12: false,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    timeZoneName: 'longOffset',
  });

  const partes = new Map<string, string>(
    formateador.formatToParts(fecha).map((parte) => [parte.type, parte.value]),
  );

  const valor = (tipo: ParteFecha): string => partes.get(tipo) ?? '00';

  // Intl entrega el desfase como "GMT-05:00"; el formato ISO lo quiere como "-05:00".
  // Con UTC devuelve "GMT" o "GMT+00:00" según la implementación, y en ISO el desfase
  // nulo se escribe "Z", igual que hace toISOString().
  const desfaseBruto = partes.get('timeZoneName') ?? 'GMT';
  const desfaseNumerico = desfaseBruto.replace('GMT', '');
  const desfase =
    desfaseNumerico === '' || desfaseNumerico === '+00:00'
      ? 'Z'
      : desfaseNumerico;

  const milisegundos = String(fecha.getMilliseconds()).padStart(3, '0');

  return (
    `${valor('year')}-${valor('month')}-${valor('day')}` +
    `T${valor('hour')}:${valor('minute')}:${valor('second')}.${milisegundos}${desfase}`
  );
}
