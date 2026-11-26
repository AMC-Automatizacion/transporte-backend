/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Aprobación por persona
 * Archivo: aprobacion-por-persona.ts
 * Responsabilidad: Anotar cada persona de la Jornada y de la Matriz con su departamento y su
 *   aprobación, y cada operativo con personal de varios departamentos con su estado compartido.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-19
 *
 * Una sola lectura: `aprobacionParte` llega con la asignación (`jornada.repository`,
 * `matriz.repository`), sin una consulta por persona. La vigencia de cada parte la decide su
 * huella (`aprobacion/domain/huella-parte.ts`). El estado compartido se mide POR REGISTRO: en la
 * patrulla del 6 cada persona es su propio operativo (IGNECU, ITNECU, INECU) y lo que aprueban
 * los dos departamentos es la patrulla entera.
 */

import type { RolDepartamental } from '@prisma/client';

import { NOMBRE_ROL } from '../../../common/roles/catalogo-roles';
import { departamentoDeLaAsignacion } from '../../aprobacion/domain/atribucion';
import {
  aprobacionDeOperativo,
  aprobacionDePersonaEn,
  SIN_CONTEXTO,
  type AprobacionCompartida,
  type AprobacionOperativo,
  type AprobacionPersona,
  type ContextoAprobacion,
} from '../../aprobacion/domain/estado-compartido';
import {
  partesDe,
  type OperativoParaPartes,
  type ParteCalculada,
} from '../../aprobacion/domain/partes-vigentes';
import { claveDeRegistro } from '../../operativos/application/politicas/composicion-personal';

/** Lo que cada persona suma en la fila. */
export interface AtribucionPersona {
  asignacionId: number;
  departamento: RolDepartamental;
  departamentoNombre: string;
  aprobacion: AprobacionPersona;
}

/** Las partes de una sección y el estado compartido de cada registro. */
export interface AprobacionDeSeccion {
  persona(asignacionId: number): AtribucionPersona;
  compartida(operativo: {
    id: number;
    grupoRegistro: string | null;
  }): AprobacionCompartida | null;
  /** El estado del registro, compartido o no (2026-11-19, entrega unificada). */
  operativo(operativo: {
    id: number;
    grupoRegistro: string | null;
  }): AprobacionOperativo;
}

/** Lo que `operativosDelDepartamento` lee de una sección de la Matriz. */
interface SeccionConFilas {
  formulario: { roles: readonly { rol: RolDepartamental }[] };
  operativos: readonly { id: number; creadoPorRol: RolDepartamental }[];
  filas: readonly {
    id: number;
    grupoRegistro: string | null;
    identificador: string;
    personal: readonly { departamento: RolDepartamental }[];
    aprobacionCompartida: AprobacionCompartida | null;
  }[];
}

/**
 * Cuántos operativos tiene el departamento en la Matriz (2026-11-19): los que tienen personal suyo
 * y, sin personal, los que le atribuye el formulario. El que solo aporta en un compartido cuenta.
 */
export function operativosDelDepartamento(
  secciones: readonly SeccionConFilas[],
  departamento: RolDepartamental,
): number {
  let cuenta = 0;
  for (const seccion of secciones) {
    for (const fila of seccion.filas) {
      const operativo = seccion.operativos.find((o) => o.id === fila.id);
      const departamentos =
        fila.personal.length > 0
          ? fila.personal.map((p) => p.departamento)
          : operativo
            ? [
                departamentoDeLaAsignacion(
                  { departamento: operativo.creadoPorRol },
                  operativo,
                  seccion.formulario.roles,
                ),
              ]
            : [];
      if (departamentos.includes(departamento)) cuenta += 1;
    }
  }
  return cuenta;
}

/** Los operativos compartidos con aprobación parcial, uno por registro (2026-11-19). */
export function operativosParciales(secciones: readonly SeccionConFilas[]): {
  identificador: string;
  aprobados: number;
  total: number;
  texto: string;
  faltan: string[];
}[] {
  const vistos = new Map<
    string,
    { identificadores: string[]; compartida: AprobacionCompartida }
  >();
  for (const fila of secciones.flatMap((seccion) => seccion.filas)) {
    const compartida = fila.aprobacionCompartida;
    if (!compartida || compartida.estado !== 'PARCIAL') continue;
    const clave = claveDeRegistro(fila);
    const registro = vistos.get(clave) ?? { identificadores: [], compartida };
    registro.identificadores.push(fila.identificador);
    vistos.set(clave, registro);
  }
  return [...vistos.values()].map(({ identificadores, compartida }) => ({
    identificador: identificadores.join(' · '),
    aprobados: compartida.aprobados,
    total: compartida.total,
    texto: compartida.texto,
    faltan: compartida.faltan,
  }));
}

/**
 * Las partes de la sección y el estado de cada registro. `contexto` dice qué departamentos tienen
 * Aprobador y el estado de su jornada (`AprobacionJornadaService.contextoDelCuadro`); sin él,
 * todos requieren aprobación.
 */
export function aprobacionDeSeccion(
  operativos: readonly OperativoParaPartes[],
  roles: readonly { rol: RolDepartamental }[],
  contexto: ContextoAprobacion = SIN_CONTEXTO,
): AprobacionDeSeccion {
  const partes = partesDe(operativos, roles);
  const porRegistro = new Map<
    string,
    { partes: ParteCalculada[]; propio: RolDepartamental }
  >();
  for (const operativo of operativos) {
    const clave = claveDeRegistro(operativo);
    const registro = porRegistro.get(clave) ?? {
      partes: [],
      propio: departamentoDeLaAsignacion(
        { departamento: operativo.creadoPorRol },
        operativo,
        roles,
      ),
    };
    registro.partes.push(
      ...operativo.personal.map((a) => partes.get(a.id) as ParteCalculada),
    );
    porRegistro.set(clave, registro);
  }
  const estados = new Map(
    [...porRegistro].map(([clave, registro]) => [
      clave,
      aprobacionDeOperativo(registro.partes, registro.propio, contexto),
    ]),
  );

  return {
    persona(asignacionId) {
      const parte = partes.get(asignacionId) as ParteCalculada;
      return {
        asignacionId,
        departamento: parte.departamento,
        departamentoNombre: NOMBRE_ROL[parte.departamento],
        aprobacion: aprobacionDePersonaEn(parte, contexto),
      };
    },
    compartida(operativo) {
      const estado = estados.get(claveDeRegistro(operativo));
      return estado?.compartido ? estado : null;
    },
    operativo(operativo) {
      return estados.get(claveDeRegistro(operativo)) as AprobacionOperativo;
    },
  };
}
