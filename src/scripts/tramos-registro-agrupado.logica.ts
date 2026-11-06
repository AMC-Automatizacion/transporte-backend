/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Transporte DAF · registro agrupado (patrulla 5/6 y registro por zonas del 8)
 * Archivo: tramos-registro-agrupado.logica.ts
 * Responsabilidad: Reportar y limpiar los tramos que quedaron en códigos que no son el
 *   representante de su registro agrupado.
 * Fecha: 2026-10-28
 *
 * Desde el 2026-10-28 la DAF ve un registro por zonas del 8 como UN operativo, y desde el
 * 2026-11-04 también la patrulla 5/6 (`esLoteDeRegistro`): sus tramos cuelgan solo del
 * REPRESENTANTE (`representanteDeLote`, la misma regla de la DAF). Los registros anteriores
 * pudieron generar tramos para cada código (cada persona de la patrulla tenía su conductor). Este
 * paso:
 *   · reporta, por registro, los tramos de los demás códigos;
 *   · con `--aplicar --usuario=<id>`, BORRA solo los que NO tienen conductor (no son trabajo de la
 *     DAF), con su traza en `t_auditoria` (correlación `tramos-registro-agrupado-AAAA-MM-DD`);
 *   · los que tienen conductor NO se tocan: quedan en el reporte para que la DAF los reasigne.
 *
 * Idempotente: la segunda corrida no encuentra tramos sin asignar que borrar.
 */

import {
  AccionAuditoria,
  RolDepartamental,
  type PrismaClient,
} from '@prisma/client';

import { representanteDeLote } from '../modules/operativos/domain/registro-operativo';

export type ClienteRegistroAgrupado = Pick<
  PrismaClient,
  'operativo' | 'registroOperativo' | 'tramoTransporte' | '$transaction'
>;

export interface OpcionesRegistroAgrupado {
  aplicar: boolean;
  usuarioId: number | null;
}

/** Un tramo que sobra: es de un identificador que no representa a su registro. */
export interface TramoSobrante {
  tramoId: number;
  operativoId: number;
  identificador: string;
  representante: string;
  asignado: boolean;
}

/** Miembro de un registro tal como lo lee el plan. */
export interface MiembroDeRegistro {
  id: number;
  identificador: string;
  secuencial: number;
  grupoRegistro: string;
  zonalId: number | null;
  /** El rol que cargó el código: el del dueño manda (el aporte del DMIT no representa). */
  creadoPorRol?: string | null;
  tramos: { id: number; conductorId: number | null }[];
}

/** Regla pura: qué tramos sobran, dados los miembros y la zona principal de cada registro. */
export function tramosSobrantes(
  miembros: readonly MiembroDeRegistro[],
  principales: ReadonlyMap<string, number>,
): TramoSobrante[] {
  const porGrupo = new Map<string, MiembroDeRegistro[]>();
  for (const miembro of miembros) {
    porGrupo.set(miembro.grupoRegistro, [
      ...(porGrupo.get(miembro.grupoRegistro) ?? []),
      miembro,
    ]);
  }
  const sobrantes: TramoSobrante[] = [];
  for (const [grupo, delGrupo] of porGrupo) {
    // Sin zona principal guardada (la patrulla), la del primer código: como la DAF.
    const primero = [...delGrupo].sort(
      (a, b) => a.secuencial - b.secuencial || a.id - b.id,
    )[0];
    const representante = representanteDeLote(
      delGrupo.map((m) => ({ ...m, creadoPorRol: m.creadoPorRol ?? null })),
      principales.get(grupo) ?? primero.zonalId,
    );
    if (!representante) continue;
    for (const miembro of delGrupo) {
      if (miembro.id === representante.id) continue;
      for (const tramo of miembro.tramos) {
        sobrantes.push({
          tramoId: tramo.id,
          operativoId: miembro.id,
          identificador: miembro.identificador,
          representante: representante.identificador,
          asignado: tramo.conductorId !== null,
        });
      }
    }
  }
  return sobrantes;
}

export function leerOpciones(
  argumentos: readonly string[],
): OpcionesRegistroAgrupado {
  const usuario = argumentos
    .find((a) => a.startsWith('--usuario='))
    ?.slice('--usuario='.length);
  const usuarioId = usuario ? Number(usuario) : null;
  return {
    aplicar: argumentos.includes('--aplicar'),
    usuarioId:
      usuarioId !== null && Number.isInteger(usuarioId) ? usuarioId : null,
  };
}

export function formatearReporte(sobrantes: readonly TramoSobrante[]): string {
  const libres = sobrantes.filter((t) => !t.asignado);
  const asignados = sobrantes.filter((t) => t.asignado);
  const lineas = [
    'Tramos de códigos que no representan a su registro agrupado (patrulla 5/6 y registro por zonas del 8)',
    `· Sin conductor (se borran con --aplicar): ${libres.length}`,
    `· Con conductor (NO se tocan; revisión de la DAF): ${asignados.length}`,
    ...asignados.map(
      (t) =>
        `    tramo ${t.tramoId} de ${t.identificador} (representante ${t.representante})`,
    ),
  ];
  return lineas.join('\n');
}

export async function ejecutarRegistroAgrupado(
  db: ClienteRegistroAgrupado,
  opciones: OpcionesRegistroAgrupado,
  escribir: (texto: string) => void,
): Promise<number | null> {
  const operativos = await db.operativo.findMany({
    where: {
      activo: true,
      origenId: null,
      // `esLoteDeRegistro`: formularios `variosPorPersona`, sin el adicional.
      formulario: { variosPorPersona: true },
    },
    select: {
      id: true,
      identificador: true,
      secuencial: true,
      grupoRegistro: true,
      creadoPorRol: true,
      zonales: { select: { zonalId: true }, orderBy: { orden: 'asc' } },
      tramos: { select: { id: true, conductorId: true } },
    },
  });
  const principales = await db.registroOperativo.findMany({
    where: {
      grupoRegistro: {
        in: [...new Set(operativos.map((o) => o.grupoRegistro))],
      },
    },
    select: { grupoRegistro: true, zonaId: true },
  });
  const sobrantes = tramosSobrantes(
    operativos.map((o) => ({ ...o, zonalId: o.zonales[0]?.zonalId ?? null })),
    new Map(principales.map((p) => [p.grupoRegistro, p.zonaId])),
  );
  escribir(formatearReporte(sobrantes));

  if (!opciones.aplicar) return null;
  if (opciones.usuarioId === null) {
    throw new Error(
      'Para aplicar indique --usuario=<usua_id>: firma la traza.',
    );
  }
  const libres = sobrantes.filter((t) => !t.asignado);
  if (libres.length === 0) {
    escribir('Nada que aplicar.');
    return 0;
  }
  const usuarioId = opciones.usuarioId;
  const correlacion = `tramos-registro-agrupado-${new Date().toISOString().slice(0, 10)}`;
  await db.$transaction(async (tx) => {
    await tx.tramoTransporte.deleteMany({
      where: {
        id: { in: libres.map((t) => t.tramoId) },
        conductorId: null,
      },
    });
    await tx.auditoria.createMany({
      data: libres.map((t) => ({
        entidad: 't_tramo_transporte',
        entidadId: t.tramoId,
        operativoId: t.operativoId,
        accion: AccionAuditoria.ELIMINAR,
        usuario: usuarioId,
        rol: RolDepartamental.ADMINISTRADOR,
        correlacion,
        campo: 'trtr_id',
        valorAnterior: `${t.identificador} (representante ${t.representante})`,
      })),
    });
  });
  escribir(`Aplicado: ${libres.length} tramo(s) sin conductor borrados.`);
  return libres.length;
}
