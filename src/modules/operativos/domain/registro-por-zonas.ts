/**
 * REGISTRO POR ZONAS (2026-10-28, formulario 8).
 *
 * Un registro es UNA persona de UN tipo que atiende una o más zonales en el mismo horario. Cada
 * zona lleva su zonal, su punto, sus instituciones, su tipo de control y su CANTIDAD de
 * identificadores; persona, horario, transporte y observaciones son comunes. Todos los
 * identificadores comparten `oper_grupo_registro`, y la DAF ve el registro como UN operativo cuyo
 * origen es la ZONA PRINCIPAL.
 *
 * Reglas puras: no conocen Prisma ni Nest. Las usan el alta, la edición y la DAF.
 */

import type { TramiteDeFila } from './tramite-por-identificador';

/** Una zona del registro, tal como llega del formulario. */
export interface ZonaDelRegistro {
  /** Zona de la ciudad (`t_zonal.zona_id`), como el resto de los operativos. */
  zonalId: number;
  puntoId: number;
  cantidad: number;
  institucionIds: number[];
  tipoControlIds: number[];
  /** Trámite por identificador (2026-12-10): una fila por id. Ver `tramite-por-identificador.ts`. */
  tramites?: TramiteDeFila[];
}

/** Tope de zonas por registro: más que las zonales de la ciudad no tiene sentido. */
export const MAX_ZONAS_POR_REGISTRO = 20;

/**
 * Cuál es la zona principal. La que coincide con la zonal del Maestro de la persona; si la persona
 * no tiene zonal o esa zonal no está entre las elegidas, la Zona 1. Devuelve el índice.
 */
export function indiceZonaPrincipal(
  zonas: readonly { zonalId: number }[],
  zonalDelMaestro: number | null | undefined,
): number {
  if (zonalDelMaestro == null) return 0;
  const indice = zonas.findIndex((zona) => zona.zonalId === zonalDelMaestro);
  return indice >= 0 ? indice : 0;
}

/**
 * La forma de las zonas: al menos una, sin zonal repetida, cantidad de 1 en adelante. Devuelve el
 * motivo del rechazo, o `undefined` si están bien. Los catálogos de cada zona se comprueban aparte,
 * contra el formulario.
 */
export function motivoZonasInvalidas(
  zonas: readonly ZonaDelRegistro[],
): string | undefined {
  if (zonas.length === 0) return 'Indique al menos una zona.';
  if (zonas.length > MAX_ZONAS_POR_REGISTRO) {
    return `Un registro admite hasta ${MAX_ZONAS_POR_REGISTRO} zonas.`;
  }

  const vistas = new Set<number>();
  for (const [indice, zona] of zonas.entries()) {
    if (vistas.has(zona.zonalId)) {
      return `La zonal de la Zona ${indice + 1} ya está en otra zona del registro. Cada zonal va una sola vez.`;
    }
    vistas.add(zona.zonalId);
    if (!Number.isInteger(zona.cantidad) || zona.cantidad < 1) {
      return `La cantidad de la Zona ${indice + 1} debe ser 1 o más.`;
    }
  }
  return undefined;
}

/** Cuántos identificadores genera el registro: la suma de las cantidades. */
export function totalDeIdentificadores(
  zonas: readonly { cantidad: number }[],
): number {
  return zonas.reduce((total, zona) => total + zona.cantidad, 0);
}

/**
 * EL REPRESENTANTE DEL REGISTRO ante la DAF: el primer identificador (menor secuencial) de la zona
 * principal y, si esa zona ya no tiene ninguno, el primero del registro. Los tramos de transporte
 * del registro cuelgan SOLO de él; los demás identificadores reciben su reflejo (conductor y
 * placa). Lo usan la edición por zonas y la planificación de la DAF, con la misma regla.
 */
export function representanteDelRegistro<
  T extends { id: number; secuencial: number; zonalId: number | null },
>(miembros: readonly T[], zonaPrincipalId: number | null): T | undefined {
  const porSecuencial = [...miembros].sort(
    (a, b) => a.secuencial - b.secuencial || a.id - b.id,
  );
  return (
    porSecuencial.find((miembro) => miembro.zonalId === zonaPrincipalId) ??
    porSecuencial[0]
  );
}
