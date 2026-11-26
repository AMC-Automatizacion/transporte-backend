/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Aprobación por persona
 * Archivo: partes-vigentes.ts
 * Responsabilidad: Calcular, para cada asignación de un conjunto de operativos, su departamento,
 *   su huella actual y si su parte aprobada (o devuelta) sigue vigente.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-19
 *
 * El personal «del mismo departamento» se mide POR REGISTRO (`grupoRegistro`): en la patrulla del 6
 * cada persona es su propio operativo. Una parte guardada cuya huella ya no coincide se devuelve
 * como `null` (pendiente). Pura: la usan la Jornada, la Matriz y el servicio de aprobación, sobre
 * los operativos que cada uno ya leyó.
 */

import type { EstadoParte, RolDepartamental } from '@prisma/client';

import { departamentoDeLaAsignacion } from './atribucion';
import {
  huellaDeParte,
  parteVigente,
  type ComunesDelOperativo,
} from './huella-parte';

/** Un operativo con lo que la huella y la atribución leen. */
export interface OperativoParaPartes extends ComunesDelOperativo {
  id: number;
  grupoRegistro: string | null;
  creadoPorRol: RolDepartamental;
  personal: readonly {
    id: number;
    funcionarioId: number;
    horaInicio: string | null;
    horaFin: string | null;
    departamento: RolDepartamental;
    aprobacionParte: {
      estado: EstadoParte;
      fecha: Date;
      huella: string | null;
    } | null;
  }[];
}

/** El resultado por asignación. */
export interface ParteCalculada {
  asignacionId: number;
  operativoId: number;
  funcionarioId: number;
  departamento: RolDepartamental;
  huella: string;
  /** La parte guardada si sigue vigente; `null` = pendiente. */
  parte: { estado: EstadoParte; fecha: Date } | null;
  /** La parte guardada existe pero su huella cambió (o le falta): la reconciliación la mira. */
  vencida: boolean;
}

type RolesDelFormulario = readonly { rol: RolDepartamental }[];

const claveDe = (operativo: { id: number; grupoRegistro: string | null }) =>
  operativo.grupoRegistro ?? `operativo:${operativo.id}`;

/**
 * Las partes de un conjunto de operativos del MISMO formulario (`roles`). Debe recibir todos los
 * operativos de cada registro para que «el personal del mismo departamento» salga completo.
 */
export function partesDe(
  operativos: readonly OperativoParaPartes[],
  roles: RolesDelFormulario,
): Map<number, ParteCalculada> {
  const departamentoDe = new Map<number, RolDepartamental>();
  const porRegistroYDepartamento = new Map<string, number[]>();
  for (const operativo of operativos) {
    for (const asignacion of operativo.personal) {
      const departamento = departamentoDeLaAsignacion(
        asignacion,
        operativo,
        roles,
      );
      departamentoDe.set(asignacion.id, departamento);
      const clave = `${claveDe(operativo)}|${departamento}`;
      porRegistroYDepartamento.set(clave, [
        ...(porRegistroYDepartamento.get(clave) ?? []),
        asignacion.funcionarioId,
      ]);
    }
  }

  const partes = new Map<number, ParteCalculada>();
  for (const operativo of operativos) {
    for (const asignacion of operativo.personal) {
      const departamento = departamentoDe.get(
        asignacion.id,
      ) as RolDepartamental;
      const huella = huellaDeParte(
        operativo,
        asignacion,
        porRegistroYDepartamento.get(`${claveDe(operativo)}|${departamento}`) ??
          [],
      );
      const guardada = asignacion.aprobacionParte ?? null;
      const vigente = parteVigente(guardada, huella);
      partes.set(asignacion.id, {
        asignacionId: asignacion.id,
        operativoId: operativo.id,
        funcionarioId: asignacion.funcionarioId,
        departamento,
        huella,
        parte:
          vigente && guardada
            ? { estado: guardada.estado, fecha: guardada.fecha }
            : null,
        vencida: guardada !== null && guardada.huella !== huella,
      });
    }
  }
  return partes;
}
