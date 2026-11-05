/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Zonas de la ciudad
 * Archivo: zona-ciudad.ts
 * Responsabilidad: Decidir el código de una zona nueva y si una zona se puede desactivar o eliminar.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-05
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 * LA ZONA DE LA CIUDAD ES LA TABLA MAESTRA DE LAS ZONALES (2026-11-05).
 *
 * `t_zonal` es lo que comparten el personal, la flota, los tramos, los traslados y las zonales de
 * cada formulario (`t_zonal_formulario`). Desde hoy se administra desde la aplicación; estas
 * reglas son puras para que la lista (que habilita los botones) y la escritura (que rechaza)
 * respondan lo mismo, como en `eliminacion-catalogo.ts`.
 *
 *   - DESACTIVAR se bloquea mientras un formulario tenga activa su zonal de esa zona: el registro
 *     la seguiría ofreciendo. Las fichas y los garajes la conservan («(desactivada)»).
 *   - ELIMINAR solo sin ningún uso. Los pares de la matriz de traslados no cuentan: son
 *     configuración de la propia zona y se van con ella (ON DELETE CASCADE).
 *   - El DMQ (ámbito distrital) no se edita, no se desactiva y no se elimina.
 * ═══════════════════════════════════════════════════════════════════════════════
 */

/** Largo de `zona_codigo` (VARCHAR 30). */
export const LARGO_CODIGO_ZONA = 30;

/** Cuánto se usa una zona, por tabla. */
export interface UsoDeZona {
  /** Operativos (`t_operativo_zonal`), tramos de transporte y registros por zonas. */
  operativos: number;
  /** Zonales de formulario, activas o no. */
  formularios: number;
  /** Puntos de encuentro, activos o no. */
  puntos: number;
  /** Fichas de personal. */
  personal: number;
  /** Garajes y talleres de la flota. */
  flota: number;
}

export interface VeredictoZona {
  permitido: boolean;
  /** Por qué no, en palabras para el administrador; `null` si se puede. */
  motivo: string | null;
}

export const MOTIVO_DMQ =
  'El DMQ es el ámbito distrital: no se edita, no se desactiva ni se elimina.';

const si: VeredictoZona = { permitido: true, motivo: null };
const no = (motivo: string): VeredictoZona => ({ permitido: false, motivo });

/**
 * Se desactiva solo si ningún formulario la ofrece. `formulariosActivos` son los nombres de los
 * formularios con su zonal activa, para decir cuáles hay que revisar.
 */
export function puedeDesactivarZona(
  esDmq: boolean,
  formulariosActivos: string[],
): VeredictoZona {
  if (esDmq) return no(MOTIVO_DMQ);
  if (formulariosActivos.length > 0) {
    return no(
      `La usan ${formulariosActivos.length === 1 ? 'el formulario' : 'los formularios'} ${formulariosActivos.join(', ')}. Desactive primero su zonal en Catálogos del cuadro.`,
    );
  }
  return si;
}

/** Se elimina solo si nunca se usó. El orden de los motivos es el de su peso para el historial. */
export function puedeEliminarZona(
  esDmq: boolean,
  uso: UsoDeZona,
): VeredictoZona {
  if (esDmq) return no(MOTIVO_DMQ);
  if (uso.operativos > 0) {
    return no('Ya se usó en operativos: solo puede desactivarse.');
  }
  if (uso.formularios > 0) {
    return no(
      'Tiene zonales en formularios: elimínelas en Catálogos del cuadro o desactive la zona.',
    );
  }
  if (uso.puntos > 0) {
    return no('Tiene puntos de encuentro: solo puede desactivarse.');
  }
  if (uso.personal > 0) {
    return no('Hay fichas de personal con esta zona: solo puede desactivarse.');
  }
  if (uso.flota > 0) {
    return no('Hay garajes o talleres en esta zona: solo puede desactivarse.');
  }
  return si;
}

/**
 * El código se deriva del nombre: sin tildes, en mayúsculas y con guion bajo («Zonal La
 * Mariscal» → «ZONAL_LA_MARISCAL»). Nadie lo teclea y no cambia después: lo leen la matriz de
 * traslados validada y los scripts por `zona_codigo`. Si ya existe, lleva sufijo `_2`, `_3`…
 */
export function codigoDeZona(nombre: string, usados: Set<string>): string {
  const base = nombre
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, LARGO_CODIGO_ZONA);
  const raiz = base === '' ? 'ZONA' : base;
  if (!usados.has(raiz)) return raiz;

  for (let i = 2; ; i += 1) {
    const sufijo = `_${i}`;
    const candidato = `${raiz.slice(0, LARGO_CODIGO_ZONA - sufijo.length)}${sufijo}`;
    if (!usados.has(candidato)) return candidato;
  }
}
