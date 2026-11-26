/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Transporte DAF · línea de tiempo por conductor
 * Archivo: traslados.service.ts
 * Responsabilidad: Administrar la matriz de traslados entre zonales (minutos).
 * Desarrollador: Jose Sosa
 * Fecha: 2026-10-06
 *
 * La matriz es EXPLÍCITA y escasa: solo guarda los pares que difieren de la regla general
 * (misma zona / mismo sector / otro sector, por parámetro). Un par sin fila usa la regla general;
 * enviar `minutos: null` borra el par y lo devuelve a ella. Ver `politicas/traslados.ts`.
 */

import { Injectable } from '@nestjs/common';
import { AccionAuditoria } from '@prisma/client';

import { AuditoriaService } from '../../../common/auditoria/auditoria.service';
import {
  RecursoNoEncontradoError,
  ValidacionError,
} from '../../../common/errors/errores-dominio';
import type { Autor } from '../../operativos/application/operativos.service';
import { PlanificacionTransporteRepository } from '../infrastructure/planificacion-transporte.repository';
import { ParametrosTransporteService } from './parametros-transporte.service';
import { agruparCadenas } from './politicas/cadenas';
import {
  evaluarImpacto,
  tablaPropuesta,
  type TramoDeImpacto,
} from './politicas/impacto-traslados';
import { franjaDe, institucional } from './politicas/linea-de-tiempo';
import {
  CODIGOS_FUERA_DEL_MAXIMO,
  claveTraslado,
  paresSinTiempo,
  type Lugar,
} from './politicas/traslados';
import { hoyEnGuayaquil } from './politicas/vencimiento-documentos';

export interface ParTraslado {
  zonalOrigenId: number;
  zonalDestinoId: number;
  minutos: number | null;
}

/**
 * La explicación de una zonal en la matriz de traslados (2026-10-06). «DMQ» es TODO el Distrito
 * Metropolitano de Quito (operativos de alcance distrital): no tiene sector y sus traslados usan la
 * regla de otro sector. Otra zonal sin sector simplemente no lo tiene asignado. Con sector, nada.
 */
/**
 * ¿Esta zonal representa TODO el distrito (2026-10-06)? La zonal sin sector cuyo nombre normalizado
 * es «DMQ», o la que tiene la marca `esDmq` (2026-10-13: el DMQ ya se puede RENOMBRAR desde
 * Catálogos del cuadro, así que el nombre solo no basta). La matriz de traslados la EXCLUYE: un operativo distrital no tiene un punto de partida
 * propio, así que sus traslados siempre se calculan con la regla general de otro sector.
 */
export function esTodoElDistrito(
  nombre: string,
  sector: string | null,
  esDmq = false,
): boolean {
  return sector === null && (esDmq || nombre.trim().toUpperCase() === 'DMQ');
}

export function describirZonal(
  nombre: string,
  sector: string | null,
  esDmq = false,
): string | null {
  if (sector !== null) return null;
  if (esTodoElDistrito(nombre, sector, esDmq)) {
    return 'Todo el distrito de Quito (sin sector: los traslados usan la regla de otro sector)';
  }
  return 'Sin sector asignado';
}

@Injectable()
export class TrasladosService {
  constructor(
    private readonly repositorio: PlanificacionTransporteRepository,
    private readonly parametros: ParametrosTransporteService,
    private readonly auditoria: AuditoriaService,
  ) {}

  /**
   * Zonales (con sector), los pares explícitos, la regla general vigente y `cobertura`
   * (`{ posibles, sinTiempo }`): cuántos pares usan todavía la regla general.
   */
  async matriz() {
    const [zonales, pares, parametros] = await Promise.all([
      this.repositorio.zonalesActivas(),
      this.repositorio.traslados(),
      this.parametros.leer(),
    ]);
    return {
      zonales: zonales.map((z) => ({
        id: z.id,
        nombre: z.nombre,
        sector: z.sector,
        descripcion: describirZonal(z.nombre, z.sector, z.esDmq),
        esTodoElDistrito: esTodoElDistrito(z.nombre, z.sector, z.esDmq),
        // 2026-11-24 (plan de Traslados): la base Matriz, si la DAF ya confirmó su zonal, su
        // dirección y si cuenta para el máximo estimado de DMQ.
        codigo: z.codigo,
        esBase: z.esBase,
        confirmada: z.confirmada,
        direccion: z.direccion,
        fueraDelMaximo: CODIGOS_FUERA_DEL_MAXIMO.includes(z.codigo),
      })),
      // Puntos de encuentro activos cuya zonal es DMQ: para completarlos (D4).
      puntosSinZonal: await this.repositorio.puntosConZonalDmq(),
      pares,
      reglaGeneral: parametros.asignacion.traslado,
      // Para reportarlos en pantalla: una zonal sin sector usa siempre la regla de OTRO sector.
      // DMQ (todo el distrito) NO cuenta: no es un dato pendiente sino su naturaleza.
      zonalesSinSector: zonales
        .filter(
          (z) =>
            z.sector === null && !esTodoElDistrito(z.nombre, z.sector, z.esDmq),
        )
        .map((z) => ({ id: z.id, nombre: z.nombre })),
      // G7 (2026-10-15): cuántos pares (sin el DMQ) siguen con la regla general, para el aviso.
      cobertura: paresSinTiempo(
        zonales
          .filter((z) => !esTodoElDistrito(z.nombre, z.sector, z.esDmq))
          .map((z) => z.id),
        pares,
      ),
    };
  }

  /**
   * La DAF confirma la zonal de la base Matriz (2026-11-24, D1): se apaga el chip «confirmar zonal».
   * 404 si no hay base.
   */
  async confirmarBase(autor: Autor): Promise<{ confirmada: true }> {
    const base = (await this.repositorio.zonalesActivas()).find(
      (z) => z.esBase,
    );
    if (!base) {
      throw new RecursoNoEncontradoError(
        'No hay una base registrada en las zonales.',
        {},
      );
    }
    await this.repositorio.ejecutarEnTransaccion(async (cliente) => {
      await this.repositorio.confirmarZonal(base.id, cliente);
      await this.auditoria.registrar(
        {
          entidad: 't_zonal',
          entidadId: base.id,
          accion: AccionAuditoria.ACTUALIZAR,
          cambios: [
            {
              campo: 'zona_confirmada',
              valorAnterior: String(base.confirmada),
              valorNuevo: 'true',
            },
          ],
          usuario: autor.usuarioId,
          rol: autor.rol,
        },
        cliente,
      );
    });
    return { confirmada: true };
  }

  async guardar(
    pares: ParTraslado[],
    autor: Autor,
  ): Promise<{ guardados: number }> {
    if (pares.length === 0) return { guardados: 0 };
    await this.exigirParesValidos(pares);
    // La traza guarda también el valor ANTERIOR de cada par (2026-10-20): vacío = regla general.
    const antes = new Map(
      (await this.repositorio.traslados()).map((t) => [
        claveTraslado(t.zonalOrigenId, t.zonalDestinoId),
        t.minutos,
      ]),
    );
    await this.repositorio.ejecutarEnTransaccion(async (cliente) => {
      await this.repositorio.guardarTraslados(pares, cliente);
      await this.auditoria.registrar(
        {
          entidad: 't_traslado_zonal',
          entidadId: 0,
          accion: AccionAuditoria.ACTUALIZAR,
          cambios: pares.map((p) => {
            const clave = claveTraslado(p.zonalOrigenId, p.zonalDestinoId);
            const anterior = antes.get(clave);
            return {
              campo: clave,
              valorAnterior: anterior === undefined ? '' : String(anterior),
              valorNuevo: p.minutos === null ? '' : String(p.minutos),
            };
          }),
          usuario: autor.usuarioId,
          rol: autor.rol,
        },
        cliente,
      );
    });
    return { guardados: pares.length };
  }

  /**
   * Qué asignaciones ya hechas, desde HOY (Quito) y por `DIAS_IMPACTO` días, dejarían de llegar
   * con los pares propuestos (2026-10-20). No escribe nada: la pantalla avisa antes de guardar y
   * guardar no retira ninguna asignación. Ver `politicas/impacto-traslados.ts`.
   */
  async verificarImpacto(pares: ParTraslado[]): Promise<RespuestaImpacto> {
    const desde = hoyEnGuayaquil();
    const hasta = sumarDiasIso(desde, DIAS_IMPACTO - 1);
    if (pares.length === 0) {
      return { desde, hasta, afectadas: 0, nuevasNoLlega: [], resueltas: 0 };
    }
    await this.exigirParesValidos(pares);
    const [tramos, vigentes, parametros] = await Promise.all([
      this.repositorio.tramosAsignadosEnRango(
        new Date(`${desde}T00:00:00.000Z`),
        new Date(`${hasta}T00:00:00.000Z`),
      ),
      this.repositorio.traslados(),
      this.parametros.leer(),
    ]);
    const vigente = new Map(
      vigentes.map((t) => [
        claveTraslado(t.zonalOrigenId, t.zonalDestinoId),
        t.minutos,
      ]),
    );
    const impacto = evaluarImpacto(
      comoTramosDeImpacto(tramos, parametros.inicioJornada),
      vigente,
      tablaPropuesta(vigente, pares),
      parametros.asignacion.traslado,
    );
    return {
      desde,
      hasta,
      afectadas: impacto.nuevas.length,
      nuevasNoLlega: impacto.nuevas.map((p) => ({
        fecha: p.fecha,
        conductor: p.conductor,
        placa: p.placa,
        desde: p.desde,
        hacia: p.hacia,
        fin: institucional(p.finDesde),
        inicio: institucional(p.inicioHacia),
        huecoMin: p.huecoMin,
        antesMin: p.antesMin,
        despuesMin: p.despuesMin,
        faltanMin: p.faltanMin,
        mensaje: p.mensaje,
      })),
      resueltas: impacto.resueltas.length,
    };
  }

  /** Zonales activas y origen ≠ destino: la misma vara para guardar y para medir el impacto. */
  private async exigirParesValidos(pares: readonly ParTraslado[]) {
    const zonales = new Set(
      (await this.repositorio.zonalesActivas()).map((z) => z.id),
    );
    for (const par of pares) {
      if (!zonales.has(par.zonalOrigenId) || !zonales.has(par.zonalDestinoId)) {
        throw new ValidacionError(
          'Alguna de las zonales indicadas no existe o está inactiva.',
          {
            par,
          },
        );
      }
      if (par.zonalOrigenId === par.zonalDestinoId) {
        throw new ValidacionError(
          'El traslado dentro de la misma zonal lo fija el parámetro TRASLADO_MISMA_ZONA_MIN.',
          { par },
        );
      }
    }
  }
}

/** Cuántos días mira el impacto, contando hoy (2026-10-20). */
const DIAS_IMPACTO = 60;

/** Un par que dejaría de llegar, como lo muestra la pantalla. */
export interface ParQueNoLlegaria {
  fecha: string;
  conductor: string;
  placa: string | null;
  desde: string;
  hacia: string;
  /** «HHhMM»: cuándo termina el primero y cuándo empieza el segundo. */
  fin: string;
  inicio: string;
  huecoMin: number;
  antesMin: number;
  despuesMin: number;
  faltanMin: number;
  mensaje: string;
}

export interface RespuestaImpacto {
  /** AAAA-MM-DD, hoy en Quito. */
  desde: string;
  hasta: string;
  /** Cuántos pares de asignaciones dejarían de llegar. */
  afectadas: number;
  nuevasNoLlega: ParQueNoLlegaria[];
  /** Cuántos pares que hoy no llegan volverían a llegar. */
  resueltas: number;
}

function sumarDiasIso(fecha: string, dias: number): string {
  const d = new Date(`${fecha}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}

type TramoDelRango = Awaited<
  ReturnType<PlanificacionTransporteRepository['tramosAsignadosEnRango']>
>[number];

const NOMBRE_TIPO: Record<TramoDelRango['tipo'], string> = {
  DEJAR: 'dejar',
  RETIRAR: 'retirar',
  COMPLETO: 'completo',
  TAREA: 'tarea',
};

/**
 * Los tramos del rango con su BLOQUE: el operativo, o la cadena del mismo funcionario de ese día y
 * ese conductor (`agruparCadenas`, la misma de la asignación). Una TAREA es su propio bloque.
 */
function comoTramosDeImpacto(
  tramos: readonly TramoDelRango[],
  inicioJornada: string,
): TramoDeImpacto[] {
  const cadenaDe = new Map<string, string>();
  const porDia = new Map<string, Map<number, TramoDelRango>>();
  for (const t of tramos) {
    if (t.operativoId === null || !t.operativo || !t.conductor) continue;
    const clave = `${t.fecha.toISOString().slice(0, 10)}|${t.conductor.id}`;
    const operativos = porDia.get(clave) ?? new Map<number, TramoDelRango>();
    operativos.set(t.operativoId, t);
    porDia.set(clave, operativos);
  }
  for (const [clave, operativos] of porDia) {
    const bloques = agruparCadenas(
      [...operativos.entries()].map(([id, t]) => ({
        id,
        horaInicio: t.operativo?.horaInicio ?? t.horaInicio,
        horaFin: t.operativo?.horaFin ?? t.horaFin,
        funcionarioIds: (t.operativo?.personal ?? []).map(
          (p) => p.funcionarioId,
        ),
      })),
      inicioJornada,
    );
    for (const bloque of bloques) {
      for (const id of bloque.operativoIds)
        cadenaDe.set(`${clave}|${id}`, `c${bloque.operativoIds[0]}`);
    }
  }

  const resultado: TramoDeImpacto[] = [];
  for (const t of tramos) {
    if (!t.conductor) continue;
    const fecha = t.fecha.toISOString().slice(0, 10);
    const origen: Lugar | null = t.zonalOrigen
      ? { zonalId: t.zonalOrigen.id, sector: t.zonalOrigen.sector }
      : null;
    const destino: Lugar | null = t.zonalDestino
      ? { zonalId: t.zonalDestino.id, sector: t.zonalDestino.sector }
      : origen;
    resultado.push({
      id: t.id,
      fecha,
      conductorId: t.conductor.id,
      conductor: t.conductor.nombreCompleto,
      placa: t.vehiculo?.placa ?? null,
      franja: franjaDe(t.horaInicio, t.horaFin, inicioJornada),
      origen,
      destino,
      etiqueta: t.operativo
        ? `${t.operativo.identificador} (${NOMBRE_TIPO[t.tipo]})`
        : (t.descripcion ?? 'tarea'),
      compartidoConTramoId: t.compartidoConTramoId,
      bloque:
        t.operativoId === null
          ? `t${t.id}`
          : (cadenaDe.get(`${fecha}|${t.conductor.id}|${t.operativoId}`) ??
            `o${t.operativoId}`),
    });
  }
  return resultado;
}
