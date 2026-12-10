/**
 * TRÁMITE POR IDENTIFICADOR (2026-12-10, plan `docs/PLAN-f8-tramite-por-identificador.md`).
 *
 * En los formularios con `tramitePorIdentificador` (hoy el 8, que registra por zonas) cada unidad de
 * CANTIDAD es un operativo, y cada uno lleva su trámite de Inspección o, sin él, un memorando u
 * oficio y un motivo, obligatorios los dos. La Orden de servicio los imprime en el Apartado Cuarto.
 *
 * Un trámite va en un solo id del registro (D3). Con trámite, el memorando y el motivo se descartan.
 *
 * Reglas puras: no conocen Prisma ni Nest. Las usan el alta y la edición por zonas.
 */

/** Tope del memorando u oficio y del motivo, como sus columnas. */
export const MAX_MEMORANDO_OFICIO = 60;
export const MAX_MOTIVO_SIN_TRAMITE = 250;

/** Una fila de la zona, tal como llega del formulario. */
export interface TramiteDeFila {
  /** Solo al editar: el id que ya existe en esa posición. */
  operativoId?: number;
  codigoTramite?: string | null;
  memorandoOficio?: string | null;
  motivoSinTramite?: string | null;
}

/** La fila ya decidida: o el código del trámite, o el memorando y el motivo. */
export interface TramiteDecidido {
  operativoId: number | null;
  codigoTramite: string | null;
  memorandoOficio: string | null;
  motivoSinTramite: string | null;
}

const limpio = (valor: string | null | undefined): string =>
  (valor ?? '').trim();

/** «la zona 1, fila 2»: cómo se nombra una fila antes de tener identificador. */
const nombreDeFila = (zona: number, fila: number): string =>
  `la zona ${zona + 1}, fila ${fila + 1}`;

/**
 * Valida y normaliza las filas de todas las zonas. Devuelve el motivo del rechazo (texto para el
 * funcionario) o las filas decididas, zona por zona y en orden.
 */
export function decidirTramites(
  zonas: readonly { cantidad: number; tramites?: readonly TramiteDeFila[] }[],
): { motivo: string } | { filas: TramiteDecidido[][] } {
  const vistos = new Map<string, string>();
  const filas: TramiteDecidido[][] = [];

  for (const [indiceZona, zona] of zonas.entries()) {
    const pedidas = zona.tramites ?? [];
    if (pedidas.length !== zona.cantidad) {
      return {
        motivo: `La zona ${indiceZona + 1} tiene ${zona.cantidad} operativos y llegaron ${pedidas.length} filas de trámite: indique una por operativo.`,
      };
    }
    const decididas: TramiteDecidido[] = [];
    for (const [indiceFila, fila] of pedidas.entries()) {
      const nombre = nombreDeFila(indiceZona, indiceFila);
      const codigo = limpio(fila.codigoTramite);
      if (codigo) {
        const repetido = vistos.get(codigo);
        if (repetido) {
          return {
            motivo: `El trámite ${codigo} ya está en ${repetido}: un trámite va en un solo operativo.`,
          };
        }
        vistos.set(codigo, nombre);
        decididas.push({
          operativoId: fila.operativoId ?? null,
          codigoTramite: codigo,
          memorandoOficio: null,
          motivoSinTramite: null,
        });
        continue;
      }
      const memorando = limpio(fila.memorandoOficio);
      const motivo = limpio(fila.motivoSinTramite);
      if (!memorando || !motivo) {
        return {
          motivo: `Falta el memorando u oficio y el motivo en ${nombre}: sin trámite de Inspección los dos son obligatorios.`,
        };
      }
      if (memorando.length > MAX_MEMORANDO_OFICIO) {
        return {
          motivo: `El memorando u oficio de ${nombre} supera los ${MAX_MEMORANDO_OFICIO} caracteres.`,
        };
      }
      if (motivo.length > MAX_MOTIVO_SIN_TRAMITE) {
        return {
          motivo: `El motivo de ${nombre} supera los ${MAX_MOTIVO_SIN_TRAMITE} caracteres.`,
        };
      }
      decididas.push({
        operativoId: fila.operativoId ?? null,
        codigoTramite: null,
        memorandoOficio: memorando,
        motivoSinTramite: motivo,
      });
    }
    filas.push(decididas);
  }
  return { filas };
}

/**
 * Lo que la Orden de servicio imprime en MEMORANDO U OFICIO y MOTIVO (D2 = A). Con trámite, su
 * código y su materia (o su tipo); sin él, lo que se escribió. Vacío si no hay nada.
 */
export function columnasDeOrden(datos: {
  tramite: {
    codigoTramite: string;
    materia: string | null;
    tipoTramite: string | null;
  } | null;
  memorandoOficio: string | null;
  motivoSinTramite: string | null;
}): { memorando: string; motivo: string } {
  if (datos.tramite) {
    return {
      memorando: datos.tramite.codigoTramite,
      motivo:
        limpio(datos.tramite.materia) || limpio(datos.tramite.tipoTramite),
    };
  }
  return {
    memorando: limpio(datos.memorandoOficio),
    motivo: limpio(datos.motivoSinTramite),
  };
}

/** El memorando y el motivo de un id sin trámite, o `null` si no los tiene (Jornada y Matriz). */
export function sinTramiteDe(operativo: {
  memorandoOficio?: string | null;
  motivoSinTramite?: string | null;
}): { memorando: string; motivo: string } | null {
  const memorando = limpio(operativo.memorandoOficio);
  const motivo = limpio(operativo.motivoSinTramite);
  return memorando && motivo ? { memorando, motivo } : null;
}

/** «Sin trámite - GADDMQ-AMC-DMIP-2026-0123-M - Denuncia ciudadana», bajo el identificador. */
export function lineaSinTramite(
  sinTramite: { memorando: string; motivo: string } | null | undefined,
): string | null {
  return sinTramite
    ? `Sin trámite - ${sinTramite.memorando} - ${sinTramite.motivo}`
    : null;
}
