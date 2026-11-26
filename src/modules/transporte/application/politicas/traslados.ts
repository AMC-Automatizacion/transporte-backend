/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Transporte DAF · traslados entre zonales
 * Archivo: traslados.ts
 * Responsabilidad: Decir cuántos minutos tarda un conductor en ir de un lugar a otro.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-10-06
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 * IMPORTA EL TRASLADO, NO SOLO EL HORARIO. Un conductor que termina a las 18H00 en Eloy Alfaro no
 * puede empezar a las 18H00 en la Matriz, y desde el Chocó Andino son ~1h30 (reunión DAF).
 *
 * Orden de prioridad (regla 2: los tres valores por defecto son parámetros):
 *   1. la matriz `t_traslado_zonal` (origen → destino), si tiene ese par;
 *   2. misma zonal → TRASLADO_MISMA_ZONA_MIN;
 *   3. mismo sector de la ciudad → TRASLADO_MISMO_SECTOR_MIN;
 *   4. en otro caso → TRASLADO_OTRO_SECTOR_MIN.
 *
 * Si no se sabe dónde está uno de los dos lugares, no hay distancia que medir: 0 minutos. Si se sabe
 * la zonal pero no el sector, se toma el caso CONSERVADOR (otro sector), porque subestimar un
 * traslado deja a un funcionario esperando.
 *
 * DMQ (TODO EL DISTRITO, 2026-11-24, plan de Traslados D3): no tiene tiempos propios. Al crear los
 * tramos, un operativo DMQ toma la zonal de su punto de encuentro si no es DMQ. Si no hay otra, su
 * traslado es el MAYOR tiempo propio desde la otra zonal (sin las que están `fueraDelMaximo`, el
 * Chocó Andino), un tiempo ESTIMADO: `tablaConEstimadosDmq` lo pone en la tabla como un par más.
 *
 * ES PURA.
 * ═══════════════════════════════════════════════════════════════════════════════
 */

/** Un lugar en la ciudad: una zonal (si se sabe) y su sector (si se sabe). */
export interface Lugar {
  zonalId: number | null;
  sector: string | null;
  /**
   * Lugar CONOCIDO pero sin sector (2026-10-06): un garaje autorizado sin zonal —«Matriz»— o un
   * punto que vale para todo el distrito. No es «no sé dónde está» (eso da 0 para no inventar un
   * "no llega"), sino «está, pero no en un sector»: se le aplica la regla de OTRO sector.
   */
  sinSector?: boolean;
}

export interface ParametrosTraslado {
  mismaZona: number;
  mismoSector: number;
  otroSector: number;
}

/** La matriz de traslados explícitos, por clave `origen-destino`. */
export type TablaTraslados = ReadonlyMap<string, number>;

/** La clave de un par de la matriz. */
export function claveTraslado(origenId: number, destinoId: number): string {
  return `${origenId}-${destinoId}`;
}

/** Minutos de traslado entre dos lugares. Ver la prioridad en la cabecera. */
export function minutosTraslado(
  origen: Lugar | null,
  destino: Lugar | null,
  tabla: TablaTraslados,
  parametros: ParametrosTraslado,
): number {
  if (!origen || !destino) return 0;
  // Sin zonal ni sector y SIN marca de «conocido»: no se sabe dónde está → no se inventa un traslado.
  const desconocido = (lugar: Lugar): boolean =>
    lugar.zonalId === null && lugar.sector === null && lugar.sinSector !== true;
  if (desconocido(origen) || desconocido(destino)) return 0;

  if (origen.zonalId !== null && destino.zonalId !== null) {
    const explicito = tabla.get(claveTraslado(origen.zonalId, destino.zonalId));
    if (explicito !== undefined) return explicito;
    if (origen.zonalId === destino.zonalId) return parametros.mismaZona;
  }

  if (origen.sector !== null && origen.sector === destino.sector) {
    return parametros.mismoSector;
  }

  return parametros.otroSector;
}

/**
 * Cuántos pares dirigidos (origen ≠ destino) de las zonales dadas NO tienen tiempo en la matriz
 * (G7, 2026-10-15): esos usan la regla general. Es un dato pendiente de la DAF, no un error. Los pares
 * que miran a zonales fuera de la lista (inactivas, o el DMQ que se excluye) no cuentan.
 */
export function paresSinTiempo(
  zonalIds: readonly number[],
  pares: readonly { zonalOrigenId: number; zonalDestinoId: number }[],
): { posibles: number; sinTiempo: number } {
  const ids = new Set(zonalIds);
  const posibles = ids.size > 1 ? ids.size * (ids.size - 1) : 0;
  const conTiempo = new Set(
    pares
      .filter(
        (p) =>
          p.zonalOrigenId !== p.zonalDestinoId &&
          ids.has(p.zonalOrigenId) &&
          ids.has(p.zonalDestinoId),
      )
      .map((p) => claveTraslado(p.zonalOrigenId, p.zonalDestinoId)),
  );
  return { posibles, sinTiempo: posibles - conTiempo.size };
}

/** Las zonales que no cuentan para el máximo estimado de DMQ: el Chocó Andino (su tiempo es atípico). */
export const CODIGOS_FUERA_DEL_MAXIMO: readonly string[] = ['CHOCO_ANDINO'];

/**
 * La tabla con los pares ESTIMADOS de DMQ (2026-11-24, D3): para cada zonal Z con tiempos propios,
 * Z → DMQ y DMQ → Z valen el mayor tiempo propio desde Z hacia una zonal que no sea DMQ ni esté
 * fuera del máximo. Un par explícito de DMQ (no debería haberlo) se respeta.
 */
export function tablaConEstimadosDmq(
  tabla: TablaTraslados,
  zonales: readonly { id: number; esDmq: boolean; codigo: string }[],
): Map<string, number> {
  return new Map([...tabla, ...paresEstimadosDmq(tabla, zonales)]);
}

/**
 * SOLO los pares que `tablaConEstimadosDmq` agrega a la tabla, con su valor (2026-11-25, plan
 * `PLAN-planificar-dia-pasos-1-2.md`, B4). Es lectura: la propuesta del optimizador marca con ellos
 * un traslado como «estimado (DMQ)». Las claves no chocan entre sí (una por zonal y sentido) y
 * nunca reemplazan un par de `tabla`.
 */
export function paresEstimadosDmq(
  tabla: TablaTraslados,
  zonales: readonly { id: number; esDmq: boolean; codigo: string }[],
): Map<string, number> {
  const resultado = new Map<string, number>();
  const dmq = zonales.filter((z) => z.esDmq).map((z) => z.id);
  if (dmq.length === 0) return resultado;
  const excluidas = new Set(
    zonales
      .filter((z) => z.esDmq || CODIGOS_FUERA_DEL_MAXIMO.includes(z.codigo))
      .map((z) => z.id),
  );
  for (const zonal of zonales) {
    if (excluidas.has(zonal.id)) continue;
    let mayor: number | null = null;
    for (const otra of zonales) {
      if (otra.id === zonal.id || excluidas.has(otra.id)) continue;
      const minutos = tabla.get(claveTraslado(zonal.id, otra.id));
      if (minutos !== undefined && (mayor === null || minutos > mayor))
        mayor = minutos;
    }
    if (mayor === null) continue;
    for (const id of dmq) {
      if (!tabla.has(claveTraslado(zonal.id, id)))
        resultado.set(claveTraslado(zonal.id, id), mayor);
      if (!tabla.has(claveTraslado(id, zonal.id)))
        resultado.set(claveTraslado(id, zonal.id), mayor);
    }
  }
  return resultado;
}

/**
 * La zonal de traslado de un operativo (2026-11-24, D3 a): la suya, salvo que sea DMQ y su punto
 * de encuentro tenga otra zonal (no DMQ): entonces la del punto.
 */
export function zonalDeTraslado(
  zonal: { id: number; esDmq: boolean } | null,
  zonalDelPunto: { id: number; esDmq: boolean } | null,
): number | null {
  if (zonal?.esDmq && zonalDelPunto && !zonalDelPunto.esDmq)
    return zonalDelPunto.id;
  return zonal?.id ?? null;
}
