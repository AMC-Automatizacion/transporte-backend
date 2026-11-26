/**
 * Microservicio: transporte
 * Módulo: Transporte (DAF)
 * Feature: Flota y garajes
 * Archivo: eliminacion-flota.ts
 * Responsabilidad: Decidir si un conductor, un vehículo o un garaje se puede ELIMINAR y, si no,
 *                  decir por qué.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-25
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 * SOLO SE BORRA LO QUE NO TIENE HISTORIAL (plan `docs/PLAN-flota-acciones-eliminar.md`).
 *
 * La baja sigue siendo lógica (`DELETE /administracion/<recurso>/:id`). El borrado físico es para
 * el registro que nunca llegó a usarse —típicamente, un alta equivocada— y se decide con estas
 * reglas únicas: las usan el listado (que apaga «Eliminar» con este motivo) y la escritura (que
 * responde 409 `FLOTA_CON_HISTORIAL` con el mismo texto). Así no pueden contradecirse. Es el mismo
 * patrón que `eliminacion-personal.policy.ts`.
 *
 *   - Conductor: operativos (también los que tienen orden de servicio), traslados, turnos
 *     PUBLICADOS, hojas de ruta, guardas de vehículo, checklists, kilometrajes, vales y libres
 *     activados. Sus ausencias y los turnos sin publicar NO impiden: se borran con él.
 *   - Vehículo: operativos, traslados, paradas y citas de taller, uso de garaje, salidas
 *     confirmadas, checklists, kilometrajes y vales; y ser el habitual de algún conductor (D4).
 *   - Garaje: algún uso registrado (guardas de vehículo).
 * ═══════════════════════════════════════════════════════════════════════════════
 */

/** Lo que cuelga de un conductor. */
export interface HistorialConductor {
  operativos: number;
  tramos: number;
  turnosPublicados: number;
  hojasRuta: number;
  destinos: number;
  checklists: number;
  kilometrajes: number;
  vales: number;
  activaciones: number;
}

/** Lo que cuelga de un vehículo. */
export interface HistorialVehiculo {
  operativos: number;
  tramos: number;
  disponibilidades: number;
  destinos: number;
  jornadas: number;
  checklists: number;
  kilometrajes: number;
  vales: number;
  conductores: number;
}

/** Lo que cuelga de un garaje. */
export interface HistorialGaraje {
  destinos: number;
}

/** El cierre de todo motivo: la alternativa que sí se puede. */
const USE_BAJA = 'Use «Dar de baja».';

function contar(cantidad: number, singular: string, plural: string): string {
  return `${cantidad} ${cantidad === 1 ? singular : plural}`;
}

/** «a», «a y b», «a, b y c». */
function enumerar(partes: string[]): string {
  if (partes.length <= 1) return partes.join('');
  return `${partes.slice(0, -1).join(', ')} y ${partes[partes.length - 1]}`;
}

/** Junta las partes con cantidad > 0 en «Tiene … Use «Dar de baja».», o `null` si no hay. */
function motivoDe(
  partes: readonly [number, string, string][],
  extra: string | null = null,
): string | null {
  const textos = partes
    .filter(([cantidad]) => cantidad > 0)
    .map(([cantidad, singular, plural]) => contar(cantidad, singular, plural));
  if (textos.length === 0 && !extra) return null;
  const tiene = textos.length > 0 ? `Tiene ${enumerar(textos)}. ` : '';
  return `${tiene}${extra ? `${extra} ` : ''}${USE_BAJA}`;
}

/** `null` si el conductor se puede eliminar; si no, lo que tiene. */
export function motivoNoEliminableConductor(
  h: HistorialConductor,
): string | null {
  return motivoDe([
    [h.operativos, 'operativo', 'operativos'],
    [h.tramos, 'traslado', 'traslados'],
    [h.turnosPublicados, 'turno publicado', 'turnos publicados'],
    [h.hojasRuta, 'hoja de ruta', 'hojas de ruta'],
    [h.destinos, 'guarda de vehículo', 'guardas de vehículo'],
    [h.checklists, 'checklist', 'checklists'],
    [h.kilometrajes, 'registro de kilometraje', 'registros de kilometraje'],
    [h.vales, 'vale de combustible', 'vales de combustible'],
    [h.activaciones, 'libre activado', 'libres activados'],
  ]);
}

/** `null` si el vehículo se puede eliminar; si no, lo que tiene. */
export function motivoNoEliminableVehiculo(
  h: HistorialVehiculo,
): string | null {
  return motivoDe(
    [
      [h.operativos, 'operativo', 'operativos'],
      [h.tramos, 'traslado', 'traslados'],
      [h.disponibilidades, 'parada de taller', 'paradas de taller'],
      [h.destinos, 'uso de garaje', 'usos de garaje'],
      [h.jornadas, 'salida confirmada', 'salidas confirmadas'],
      [h.checklists, 'checklist', 'checklists'],
      [h.kilometrajes, 'registro de kilometraje', 'registros de kilometraje'],
      [h.vales, 'vale de combustible', 'vales de combustible'],
    ],
    h.conductores > 0
      ? `Es el vehículo habitual de ${contar(h.conductores, 'un conductor', 'conductores').replace(/^1 /, '')}: quíteselo primero.`
      : null,
  );
}

/** `null` si el garaje se puede eliminar; si no, lo que tiene. */
export function motivoNoEliminableGaraje(h: HistorialGaraje): string | null {
  return motivoDe([[h.destinos, 'uso registrado', 'usos registrados']]);
}
