/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Matriz consolidada
 * Archivo: agrupacion-matriz.ts
 * Responsabilidad: Decidir qué filas de la matriz forman UN operativo (un bloque).
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-12
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 * UNA SOLA AGRUPACIÓN PARA LA PANTALLA, EL EXCEL Y LOS TOTALES.
 *
 * Hasta el 2026-11-12 la decidía el navegador (`claveDeFusion` de `TablaMatriz.tsx`). El Excel de
 * la matriz combina celdas y cuenta operativos con el mismo criterio que la vista, y dos copias de
 * la regla terminarían discrepando: por eso la regla bajó aquí y viaja en cada fila como `grupo`.
 * La pantalla agrupa por ese campo y no calcula nada.
 *
 * Tres casos forman un bloque, y cada bloque cuenta como UN operativo:
 *   · la PATRULLA del 5/6 (mismo `grupoRegistro`), cada persona con su código;
 *   · el REGISTRO POR ZONAS del 8 (mismo `grupoRegistro`), con una línea por zona;
 *   · las COPIAS del 8: varios operativos de UNA persona, idénticos salvo el identificador.
 * Todo lo demás es un bloque de un solo operativo.
 *
 * Se comparan TODOS los campos que se combinan, para que la celda combinada nunca mienta.
 * ═══════════════════════════════════════════════════════════════════════════════
 */

import type { FilaMatriz } from './filas-matriz';

/** Un operativo de la matriz tal como se pinta: una o varias filas que se leen como uno. */
export interface BloqueMatriz<T extends FilaMatriz = FilaMatriz> {
  /** Única en la matriz: `<n.º de formulario>-<orden del bloque>`. Viaja como `grupo`. */
  clave: string;
  /** Los identificadores del bloque, compactados («IGECU-001 a IGECU-003»). Único en la sección. */
  operativo: string;
  filas: T[];
}

/**
 * Lo que la agrupación lee de una fila: la de la matriz y la de la jornada. La jornada trae además
 * `areasPendientesDelRol`, que su pantalla compara en las copias del 8 (2026-11-12).
 */
export type FilaAgrupable = FilaMatriz & {
  areasPendientesDelRol?: readonly string[];
};

/** Las alertas que la matriz llama «logísticas»: conductor o placa sin asignar. */
const CAMPOS_LOGISTICOS = new Set(['conductor', 'placa']);

/** ¿Es una fila de un registro por zonas? Lo dice `esZonaPrincipal`, presente solo en ellos. */
export function esRegistroPorZonas(
  fila: Pick<FilaMatriz, 'esLote' | 'esZonaPrincipal'>,
): boolean {
  return fila.esLote && fila.esZonaPrincipal != null;
}

/**
 * La clave de fusión de una fila. `null` = no se agrupa con ninguna otra.
 *
 * Es la regla que la pantalla aplicaba desde el 2026-09-14 (copias del 8), el 2026-09-17
 * (patrulla) y el 2026-10-28 (registro por zonas), sin cambios:
 *   · ZONAS: zonal, punto, tipo e instituciones cambian por zona y NO parten el bloque.
 *   · PATRULLA: SIN horario (cada persona trae su ventana efectiva, RN-66) y SIN observaciones (la
 *     persona que aporta el DMIT nace sin notas propias y quedaría siempre aparte).
 *   · COPIAS DEL 8: una sola persona, y todo lo que se combina igual.
 */
export function claveDeFusion(fila: FilaAgrupable): string | null {
  if (esRegistroPorZonas(fila)) {
    return JSON.stringify([
      'ZONAS',
      fila.grupoRegistro,
      fila.esNocturno,
      fila.esAdicional,
      fila.conductor,
      fila.placa,
      fila.estadoTransporte,
    ]);
  }
  if (fila.esLote) {
    return JSON.stringify([
      'F6',
      fila.grupoRegistro,
      fila.esNocturno,
      fila.esAdicional,
      fila.zonales,
      fila.puntoEncuentro,
      fila.tipoControl,
      fila.instituciones,
      fila.conductor,
      fila.placa,
      fila.estadoTransporte,
    ]);
  }
  if (fila.personal.length !== 1) return null;
  const persona = fila.personal[0];
  return JSON.stringify([
    'F8',
    persona.funcionarioId,
    persona.horaInicio,
    persona.horaFin,
    fila.horario,
    fila.esNocturno,
    fila.esAdicional,
    fila.zonales,
    fila.puntoEncuentro,
    fila.tipoControl,
    fila.instituciones,
    fila.conductor,
    fila.placa,
    fila.estadoTransporte,
    fila.observaciones,
    fila.areasPendientesDelRol ?? [],
  ]);
}

/**
 * Agrupa los elementos que comparten clave, en el orden de PRIMERA aparición de cada grupo. Los
 * miembros no tienen que llegar seguidos (el servidor intercala los códigos de dos patrullas). Un
 * `null` queda solo, y dos `null` no se juntan.
 */
export function agruparPorClave<T>(
  items: readonly T[],
  clave: (item: T) => string | null,
): T[][] {
  const grupos: T[][] = [];
  const porClave = new Map<string, T[]>();

  for (const item of items) {
    const k = clave(item);
    if (k === null) {
      grupos.push([item]);
      continue;
    }
    const existente = porClave.get(k);
    if (existente) {
      existente.push(item);
    } else {
      const nuevo = [item];
      porClave.set(k, nuevo);
      grupos.push(nuevo);
    }
  }

  return grupos;
}

const PATRON_IDENTIFICADOR = /^([A-Z]+)-(\d+)/;

/** «IGECU-001-13-NOV-2026» → «IGECU-001». Lo que no sigue el patrón queda tal cual. */
function identificadorCorto(identificador: string): string {
  const coincidencia = PATRON_IDENTIFICADOR.exec(identificador);
  return coincidencia ? `${coincidencia[1]}-${coincidencia[2]}` : identificador;
}

/**
 * Los identificadores de un bloque en una línea: rangos consecutivos por prefijo
 * («IG-001 a IG-003, IG-007 · IT-001»). Misma regla que `rangoIdentificadores.util.ts` del frontend.
 */
export function compactarIdentificadores(
  identificadores: readonly string[],
): string {
  const sueltos: string[] = [];
  const validos: { prefijo: string; numero: number; texto: string }[] = [];
  for (const identificador of identificadores) {
    const coincidencia = PATRON_IDENTIFICADOR.exec(identificador);
    if (coincidencia) {
      validos.push({
        prefijo: coincidencia[1],
        numero: Number(coincidencia[2]),
        texto: identificadorCorto(identificador),
      });
    } else {
      sueltos.push(identificador);
    }
  }
  validos.sort(
    (a, b) => a.prefijo.localeCompare(b.prefijo) || a.numero - b.numero,
  );

  const rangos: { prefijo: string; texto: string }[] = [];
  let inicio = validos[0];
  let fin = validos[0];
  const cerrar = () => {
    rangos.push({
      prefijo: inicio.prefijo,
      texto: inicio === fin ? inicio.texto : `${inicio.texto} a ${fin.texto}`,
    });
  };
  for (const actual of validos.slice(1)) {
    if (actual.prefijo === fin.prefijo && actual.numero === fin.numero + 1) {
      fin = actual;
      continue;
    }
    if (actual.prefijo === fin.prefijo && actual.numero === fin.numero)
      continue;
    cerrar();
    inicio = actual;
    fin = actual;
  }
  if (inicio) cerrar();

  const unidos = rangos
    .map((rango, indice) =>
      indice === 0
        ? rango.texto
        : `${rango.prefijo === rangos[indice - 1].prefijo ? ', ' : ' · '}${rango.texto}`,
    )
    .join('');
  return [unidos, ...sueltos].filter(Boolean).join(', ');
}

/**
 * Los bloques de una sección, en el orden en que llegan sus filas.
 *
 * `operativo` se desambigua con « (2)» si dos bloques compactan igual: el Excel lo usa como id de
 * grupo para contar operativos, y dos bloques con el mismo id contarían como uno.
 */
export function bloquesDeFilas<T extends FilaAgrupable>(
  filas: readonly T[],
  numeroFormulario: number,
): BloqueMatriz<T>[] {
  const usados = new Map<string, number>();

  return agruparPorClave<T>(filas, claveDeFusion).map((grupo, indice) => {
    const base = compactarIdentificadores(
      grupo.map((fila) => fila.identificador),
    );
    const vez = (usados.get(base) ?? 0) + 1;
    usados.set(base, vez);
    return {
      clave: `${numeroFormulario}-${indice + 1}`,
      operativo: vez === 1 ? base : `${base} (${vez})`,
      filas: grupo,
    };
  });
}

/** ¿El bloque tiene conductor o placa pendientes de la DAF? Es la «alerta logística». */
export function tieneAlertaLogistica(bloque: BloqueMatriz): boolean {
  return bloque.filas.some((fila) =>
    fila.alertas.some((alerta) => CAMPOS_LOGISTICOS.has(alerta.campo)),
  );
}

/**
 * Las filas del bloque en el orden en que la pantalla las pinta: cada persona seguida, en el orden
 * de su primera aparición y por identificador natural (`ordenarPorPersona` del frontend); en un
 * registro por zonas, la zona principal primero (`ordenarPorPersonaYZona`).
 */
export function filasEnOrden<T extends FilaMatriz>(
  bloque: BloqueMatriz<T>,
): T[] {
  if (bloque.filas.length === 1 || !bloque.filas[0].esLote) {
    return bloque.filas;
  }

  const persona = (fila: FilaMatriz): string =>
    String(fila.personal[0]?.funcionarioId ?? `sin-${fila.id}`);
  const porZonas = esRegistroPorZonas(bloque.filas[0]);
  const ordenPersona = new Map<string, number>();
  const ordenZona = new Map<string, number>();
  for (const fila of bloque.filas) {
    if (!ordenPersona.has(persona(fila))) {
      ordenPersona.set(persona(fila), ordenPersona.size);
    }
    const zona = `${persona(fila)}|${fila.zonales.join(', ')}`;
    if (!ordenZona.has(zona)) ordenZona.set(zona, ordenZona.size);
  }
  const principal = (fila: FilaMatriz) =>
    porZonas && fila.esZonaPrincipal === true ? 0 : 1;
  const zonaDe = (fila: FilaMatriz) =>
    porZonas
      ? (ordenZona.get(`${persona(fila)}|${fila.zonales.join(', ')}`) ?? 0)
      : 0;

  return bloque.filas
    .map((fila, indice) => ({ fila, indice }))
    .sort(
      (a, b) =>
        (ordenPersona.get(persona(a.fila)) ?? 0) -
          (ordenPersona.get(persona(b.fila)) ?? 0) ||
        principal(a.fila) - principal(b.fila) ||
        zonaDe(a.fila) - zonaDe(b.fila) ||
        a.fila.identificador.localeCompare(b.fila.identificador, 'es', {
          numeric: true,
        }) ||
        a.indice - b.indice,
    )
    .map(({ fila }) => fila);
}
