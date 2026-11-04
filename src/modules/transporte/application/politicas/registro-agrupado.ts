/**
 * EL REGISTRO AGRUPADO ES UN SOLO OPERATIVO PARA LA DAF (2026-10-28 el 8; 2026-11-04 también la
 * patrulla 5/6).
 *
 * Un registro agrupado (`esLoteDeRegistro`: formularios `variosPorPersona`, sin el adicional) lleva
 * varios códigos que comparten `oper_grupo_registro`: el 8, uno por unidad de cada zona; la
 * patrulla, uno por persona (IGECU, ITECU y el INECU que aporta el DMIT). La DAF no ve una
 * solicitud por código: ve UNA, la del REPRESENTANTE (`representanteDeLote`), con UN conductor y
 * UN vehículo. Sus tramos son los del registro; el origen es la zona principal, que es la del
 * representante. Las demás zonas se muestran como «También atiende».
 *
 * El registro cuenta a TODAS las personas distintas de sus códigos (los asientos) y su horario es
 * la envolvente de los de sus códigos. Una sola regla para los dos formularios, sin ramas por número.
 *
 * Regla pura: recibe las filas y la zona principal de cada registro, y devuelve el registro de cada
 * operativo por su id. Los operativos que no son de un lote no aparecen en el mapa.
 */

import { RangoHorario } from '../../../operativos/domain/rango-horario';
import {
  esLoteDeRegistro,
  representanteDeLote,
} from '../../../operativos/domain/registro-operativo';

/** Lo que la DAF necesita saber del registro al que pertenece un operativo. */
export interface RegistroAgrupado {
  grupoRegistro: string;
  /** El operativo que lo representa: de él cuelgan los tramos. */
  representanteId: number;
  /** Todos los códigos del registro, el representante incluido, por secuencial. */
  miembroIds: number[];
  identificadores: string[];
  /** Las zonas que no son la principal: «También atiende: Calderón (AMC Calderón)». */
  tambienAtiende: { zonal: string; punto: string | null }[];
  /** Las personas distintas de todos sus códigos (2 inspectores + 1 de Instrucción = 3). */
  funcionarioIds: number[];
  /** Los roles que cargaron sus códigos, el dueño primero (el DMIT, si aportó). */
  unidades: string[];
  /** La envolvente de los horarios de sus códigos: la franja que pide transporte. */
  horario: { horaInicio: string; horaFin: string; cruzaMedianoche: boolean };
}

/** Lo mínimo de una fila para reconocer y agrupar un registro. */
export interface FilaDeRegistro {
  id: number;
  identificador: string;
  secuencial: number;
  grupoRegistro: string;
  origenId: number | null;
  creadoPorRol: string | null;
  horaInicio: string;
  horaFin: string;
  cruzaMedianoche: boolean;
  formulario: { variosPorPersona: boolean };
  zonales: readonly { zonal: { id: number; nombre: string } }[];
  puntoEncuentro: { nombre: string } | null;
  personal: readonly { funcionarioId: number }[];
}

/** ¿La fila es de un registro agrupado? La misma regla que el cuadro (`esLoteDeRegistro`). */
export const esRegistroAgrupadoParaDaf = (fila: FilaDeRegistro): boolean =>
  esLoteDeRegistro(fila);

export function agruparRegistros(
  filas: readonly FilaDeRegistro[],
  principales: ReadonlyMap<string, { zonaId: number }>,
): Map<number, RegistroAgrupado> {
  const porGrupo = new Map<string, FilaDeRegistro[]>();
  for (const fila of filas) {
    if (!esRegistroAgrupadoParaDaf(fila)) continue;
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
    const representante = representanteDeLote(conZonal, zonaPrincipal);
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

    const porAntiguedad = [...ordenados].sort((a, b) => a.id - b.id);
    const registro: RegistroAgrupado = {
      grupoRegistro,
      representanteId: representante.id,
      miembroIds: ordenados.map((miembro) => miembro.id),
      identificadores: ordenados.map((miembro) => miembro.identificador),
      tambienAtiende,
      funcionarioIds: [
        ...new Set(
          ordenados.flatMap((m) => m.personal.map((p) => p.funcionarioId)),
        ),
      ],
      unidades: [
        ...new Set(
          porAntiguedad
            .map((m) => m.creadoPorRol)
            .filter((rol): rol is string => rol !== null),
        ),
      ],
      horario: horarioDelRegistro(ordenados, representante),
    };
    for (const miembro of ordenados) resultado.set(miembro.id, registro);
  }
  return resultado;
}

/**
 * La envolvente de los horarios de los códigos (`RangoHorario.envolvente`). Si no se puede armar
 * —horarios que cubren el día entero—, el del representante.
 */
function horarioDelRegistro(
  miembros: readonly FilaDeRegistro[],
  representante: FilaDeRegistro,
): RegistroAgrupado['horario'] {
  try {
    const rango = RangoHorario.envolvente(
      miembros.map((m) => RangoHorario.de(m.horaInicio, m.horaFin)),
    );
    return {
      horaInicio: rango.horaInicio,
      horaFin: rango.horaFin,
      cruzaMedianoche: rango.cruzaMedianoche,
    };
  } catch {
    return {
      horaInicio: representante.horaInicio,
      horaFin: representante.horaFin,
      cruzaMedianoche: representante.cruzaMedianoche,
    };
  }
}

/** Lo que viaja a la pantalla de la DAF: sin los ids internos de los miembros. */
export function registroParaDaf(
  registro: RegistroAgrupado | null | undefined,
  avisos: readonly string[] = [],
): {
  grupoRegistro: string;
  identificadores: string[];
  tambienAtiende: { zonal: string; punto: string | null }[];
  personas: number;
  avisos: string[];
} | null {
  if (!registro) return null;
  return {
    grupoRegistro: registro.grupoRegistro,
    identificadores: registro.identificadores,
    tambienAtiende: registro.tambienAtiende,
    personas: registro.funcionarioIds.length,
    avisos: [...avisos],
  };
}

/** El representante de cada id (el propio id si no es de un registro agrupado), sin repetir. */
export function aRepresentantes(
  ids: readonly number[],
  registroDe: (id: number) => RegistroAgrupado | null | undefined,
): number[] {
  return [...new Set(ids.map((id) => registroDe(id)?.representanteId ?? id))];
}

/**
 * AVISOS DEL REGISTRO PARA LA DAF (2026-11-04). Se calculan al leer, no se guardan: desaparecen
 * solos cuando la DAF reasigna. La asignación no se libera.
 *
 *   · Asientos: se aportó personal después de asignar y la placa ya no alcanza.
 *   · Horario: el turno de un aporte quedó fuera de los tramos ya asignados (no se regeneran).
 */
export function avisosDelRegistro(datos: {
  personas: number;
  vehiculo: { placa: string; asientos: number | null } | null;
  /** Los tramos que el registro pediría hoy y los que tiene asignados, por tipo y hora. */
  tramosEsperados: readonly {
    tipo: string;
    horaInicio: string;
    horaFin: string;
  }[];
  tramosAsignados: readonly {
    tipo: string;
    horaInicio: string;
    horaFin: string;
  }[];
}): string[] {
  const avisos: string[] = [];
  const { vehiculo, personas } = datos;
  if (vehiculo && vehiculo.asientos !== null && personas > vehiculo.asientos) {
    avisos.push(
      `No caben: el registro tiene ${personas} personas y la ${vehiculo.placa} tiene ${vehiculo.asientos} asientos.`,
    );
  }
  if (datos.tramosAsignados.length > 0) {
    const clave = (t: { tipo: string; horaInicio: string; horaFin: string }) =>
      `${t.tipo}|${t.horaInicio}|${t.horaFin}`;
    const asignados = new Set(datos.tramosAsignados.map(clave));
    const esperados = new Set(datos.tramosEsperados.map(clave));
    const coinciden =
      asignados.size === esperados.size &&
      [...esperados].every((c) => asignados.has(c));
    if (!coinciden) {
      avisos.push(
        'El horario del registro ya no coincide con el transporte asignado.',
      );
    }
  }
  return avisos;
}
