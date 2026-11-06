/**
 * EL REGISTRO POR ZONAS ES UN SOLO OPERATIVO PARA LA DAF (2026-10-28, formulario 8).
 *
 * Un registro del 8 lleva varios identificadores (uno por unidad de cada zona) de UNA persona con
 * UN horario y UN transporte. La DAF no ve una solicitud por identificador ni por zona: ve UNA, la
 * del REPRESENTANTE —el primer identificador de la zona principal (`representanteDelRegistro`)—.
 * Sus tramos son los del registro; el origen es la zona principal, que es la del representante.
 * Las demás zonas se muestran como «También atiende».
 *
 * Regla pura: recibe las filas y la zona principal de cada registro, y devuelve el registro de cada
 * operativo por su id. Los operativos de los demás formularios no aparecen en el mapa.
 */

import { representanteDelRegistro } from '../../../operativos/domain/registro-por-zonas';

/** Lo que la DAF necesita saber del registro al que pertenece un operativo. */
export interface RegistroAgrupado {
  grupoRegistro: string;
  /** El operativo que lo representa: de él cuelgan los tramos. */
  representanteId: number;
  /** Todos los identificadores del registro, el representante incluido, por secuencial. */
  miembroIds: number[];
  identificadores: string[];
  /** Las zonas que no son la principal: «También atiende: Calderón (AMC Calderón)». */
  tambienAtiende: { zonal: string; punto: string | null }[];
}

/** Lo mínimo de una fila para reconocer y agrupar un registro por zonas. */
export interface FilaDeRegistro {
  id: number;
  identificador: string;
  secuencial: number;
  grupoRegistro: string;
  formulario: { cantidadPorZona: boolean };
  zonales: readonly { zonal: { id: number; nombre: string } }[];
  puntoEncuentro: { nombre: string } | null;
}

export function agruparRegistros(
  filas: readonly FilaDeRegistro[],
  principales: ReadonlyMap<string, { zonaId: number }>,
): Map<number, RegistroAgrupado> {
  const porGrupo = new Map<string, FilaDeRegistro[]>();
  for (const fila of filas) {
    if (!fila.formulario.cantidadPorZona) continue;
    porGrupo.set(fila.grupoRegistro, [
      ...(porGrupo.get(fila.grupoRegistro) ?? []),
      fila,
    ]);
  }

  const resultado = new Map<number, RegistroAgrupado>();
  for (const [grupoRegistro, miembros] of porGrupo) {
    const ordenados = [...miembros].sort(
      (a, b) => a.secuencial - b.secuencial || a.id - b.id,
    );
    const conZonal = ordenados.map((miembro) => ({
      ...miembro,
      zonalId: miembro.zonales[0]?.zonal.id ?? null,
    }));
    const zonaPrincipal =
      principales.get(grupoRegistro)?.zonaId ?? conZonal[0].zonalId;
    const representante = representanteDelRegistro(conZonal, zonaPrincipal);
    if (!representante) continue;

    // Las demás zonas, una vez cada una, en el orden de sus identificadores.
    const vistas = new Set<number | null>([representante.zonalId]);
    const tambienAtiende: RegistroAgrupado['tambienAtiende'] = [];
    for (const miembro of conZonal) {
      if (vistas.has(miembro.zonalId)) continue;
      vistas.add(miembro.zonalId);
      tambienAtiende.push({
        zonal: miembro.zonales[0]?.zonal.nombre ?? '',
        punto: miembro.puntoEncuentro?.nombre ?? null,
      });
    }

    const registro: RegistroAgrupado = {
      grupoRegistro,
      representanteId: representante.id,
      miembroIds: ordenados.map((miembro) => miembro.id),
      identificadores: ordenados.map((miembro) => miembro.identificador),
      tambienAtiende,
    };
    for (const miembro of ordenados) resultado.set(miembro.id, registro);
  }
  return resultado;
}

/** Lo que viaja a la pantalla de la DAF: sin los ids internos de los miembros. */
export function registroParaDaf(
  registro: RegistroAgrupado | null | undefined,
): {
  grupoRegistro: string;
  identificadores: string[];
  tambienAtiende: { zonal: string; punto: string | null }[];
} | null {
  if (!registro) return null;
  return {
    grupoRegistro: registro.grupoRegistro,
    identificadores: registro.identificadores,
    tambienAtiende: registro.tambienAtiende,
  };
}

/** El representante de cada id (el propio id si no es de un registro por zonas), sin repetir. */
export function aRepresentantes(
  ids: readonly number[],
  registroDe: (id: number) => RegistroAgrupado | null | undefined,
): number[] {
  return [...new Set(ids.map((id) => registroDe(id)?.representanteId ?? id))];
}
