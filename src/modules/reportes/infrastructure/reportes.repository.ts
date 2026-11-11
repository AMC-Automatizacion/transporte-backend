/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Reportes
 * Archivo: reportes.repository.ts
 * Responsabilidad: Leer, en pocas consultas agregadas, los datos de los reportes. Solo lectura.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-09
 *
 * REPOSITORIO PROPIO, COMO EL DE LA MATRIZ. Pedir los datos a cada submódulo produciría una
 * consulta por operativo; aquí cada reporte se lee en una o dos consultas para TODO el periodo.
 * No escribe nada, no importa repositorios de otros submódulos y no decide: las reglas (qué es un
 * operativo agrupado, qué pide vehículo) viven en `application/politicas`.
 *
 * SQL ETIQUETADO DE PRISMA (`$queryRaw`): cada valor viaja como parámetro, nunca concatenado. Las
 * listas van como arreglo de PostgreSQL (`= ANY(${ids}::int[])`).
 */

import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../prisma/prisma.service';
import type { FilaOperativo } from '../application/politicas/reporte-operativos';
import type { TipoTransporteValor } from '../../operativos/domain/tipo-transporte';
import type {
  FichaDelReporte,
  VentanaAsignada,
} from '../application/politicas/reporte-personal';
import type {
  EmisionDelReporte,
  TramoDelReporte,
} from '../application/politicas/reporte-transporte';
import type {
  CoberturaZonal,
  ZonaDelReporte,
} from '../application/politicas/reporte-zonas';
import type {
  DetalleCodigo,
  GuardaDelReporte,
} from '../application/politicas/tabla-principal';

/** Qué fichas cuentan en «personas en el maestro». */
export interface FiltroMaestro {
  /** Solo estas áreas (las de los formularios del alcance); `null` = todas. */
  areas: string[] | null;
  /** Solo esta dirección (filtro de departamento de la Dirección). */
  direccion: string | null;
}

/** Lo que filtra la lectura de operativos. */
export interface FiltroLectura {
  desde: string;
  hasta: string;
  formularioIds: number[];
  zonaId?: number;
}

interface FilaCruda {
  id: number;
  fecha: string;
  formularioId: number;
  variosPorPersona: boolean;
  origenId: number | null;
  grupoRegistro: string;
  creadoPorRol: string;
  estadoTransporte: string;
  tipoTransporte: TipoTransporteValor;
  personas: number[] | null;
}

@Injectable()
export class ReportesRepository {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Los códigos vigentes del periodo en los formularios dados, con sus personas. Una sola
   * consulta: el personal llega agregado en un arreglo, sin una consulta por operativo.
   */
  async operativosDelPeriodo(filtro: FiltroLectura): Promise<FilaOperativo[]> {
    if (filtro.formularioIds.length === 0) return [];
    const zona = filtro.zonaId ?? null;
    const filas = await this.prisma.$queryRaw<FilaCruda[]>`
      SELECT o.oper_id                       AS id,
             c.cuad_fecha::text              AS fecha,
             o.form_id                       AS "formularioId",
             f.form_varios_por_persona       AS "variosPorPersona",
             o.oper_origen_id                AS "origenId",
             o.oper_grupo_registro::text     AS "grupoRegistro",
             o.oper_creado_por_rol::text     AS "creadoPorRol",
             o.oper_estado_transporte::text  AS "estadoTransporte",
             o.oper_tipo_transporte::text    AS "tipoTransporte",
             (SELECT array_agg(DISTINCT a.func_id)
                FROM public.t_asignacion_personal a
               WHERE a.oper_id = o.oper_id)  AS personas
        FROM public.t_operativo o
        JOIN public.t_cuadro_diario c ON c.cuad_id = o.cuad_id
        JOIN public.t_formulario f ON f.form_id = o.form_id
       WHERE o.oper_activo
         AND c.cuad_fecha BETWEEN ${filtro.desde}::date AND ${filtro.hasta}::date
         AND o.form_id = ANY(${filtro.formularioIds}::int[])
         AND (${zona}::int IS NULL OR EXISTS (
               SELECT 1 FROM public.t_operativo_zonal z
                WHERE z.oper_id = o.oper_id AND z.zona_id = ${zona}::int))`;
    return filas.map((fila) => ({ ...fila, personas: fila.personas ?? [] }));
  }

  /**
   * La ventana efectiva de cada persona en cada código dado: la suya (`aper_hora_*`) o, si no
   * tiene, la del operativo (RN-66).
   */
  async ventanasDe(operativoIds: number[]): Promise<VentanaAsignada[]> {
    if (operativoIds.length === 0) return [];
    return this.prisma.$queryRaw<VentanaAsignada[]>`
      SELECT a.oper_id                                    AS "operativoId",
             a.func_id                                    AS "funcionarioId",
             COALESCE(a.aper_hora_inicio, o.oper_hora_inicio) AS "horaInicio",
             COALESCE(a.aper_hora_fin, o.oper_hora_fin)       AS "horaFin"
        FROM public.t_asignacion_personal a
        JOIN public.t_operativo o ON o.oper_id = a.oper_id
       WHERE a.oper_id = ANY(${operativoIds}::int[])`;
  }

  /**
   * Las fichas del reporte de personal: las del maestro (activas, de las áreas y la dirección
   * pedidas) y las de quienes tuvieron operativos aunque hoy no estén. Solo nombre, cargo y área:
   * nunca cédula, teléfono ni correo.
   */
  async fichas(
    maestro: FiltroMaestro,
    conOperativos: number[],
  ): Promise<FichaDelReporte[]> {
    const areas = maestro.areas;
    return this.prisma.$queryRaw<FichaDelReporte[]>`
      SELECT f.func_id                                  AS id,
             f.func_apellidos || ' ' || f.func_nombres  AS nombre,
             f.func_cargo                               AS cargo,
             f.func_area::text                          AS area,
             (f.func_activo
               AND (${areas}::text[] IS NULL OR f.func_area::text = ANY(${areas}::text[]))
               AND (${maestro.direccion}::text IS NULL OR f.func_direccion::text = ${maestro.direccion}::text)
             )                                          AS "enMaestro"
        FROM public.t_funcionario f
       WHERE f.func_id = ANY(${conOperativos}::int[])
          OR (f.func_activo
              AND (${areas}::text[] IS NULL OR f.func_area::text = ANY(${areas}::text[]))
              AND (${maestro.direccion}::text IS NULL OR f.func_direccion::text = ${maestro.direccion}::text))`;
  }

  /** Las áreas que admiten los formularios dados (`t_formulario_area`). */
  async areasDe(formularioIds: number[]): Promise<string[]> {
    if (formularioIds.length === 0) return [];
    const filas = await this.prisma.$queryRaw<{ area: string }[]>`
      SELECT DISTINCT farea_area::text AS area
        FROM public.t_formulario_area
       WHERE form_id = ANY(${formularioIds}::int[])`;
    return filas.map((f) => f.area);
  }

  /** Los tramos con conductor del periodo (todos: la huella y la jornada miran el día entero). */
  async tramosDelPeriodo(
    desde: string,
    hasta: string,
  ): Promise<TramoDelReporte[]> {
    return this.prisma.$queryRaw<TramoDelReporte[]>`
      SELECT t.trtr_id                 AS id,
             t.trtr_fecha::text        AS fecha,
             t.trtr_tipo::text         AS tipo,
             t.trtr_hora_inicio        AS "horaInicio",
             t.trtr_hora_fin           AS "horaFin",
             t.oper_id                 AS "operativoId",
             t.cond_id                 AS "conductorId",
             c.cond_nombre_completo    AS conductor,
             t.vehi_id                 AS "vehiculoId",
             v.vehi_placa              AS placa,
             t.trtr_compartido_con_id  AS "compartidoConTramoId"
        FROM public.t_tramo_transporte t
        JOIN public.t_conductor c ON c.cond_id = t.cond_id
        LEFT JOIN public.t_vehiculo v ON v.vehi_id = t.vehi_id
       WHERE t.trtr_fecha BETWEEN ${desde}::date AND ${hasta}::date`;
  }

  /** Las hojas de ruta emitidas en el periodo. */
  async emisionesDelPeriodo(
    desde: string,
    hasta: string,
  ): Promise<EmisionDelReporte[]> {
    return this.prisma.$queryRaw<EmisionDelReporte[]>`
      SELECT hore_fecha::text AS fecha,
             cond_id          AS "conductorId",
             hore_huella      AS huella
        FROM public.t_hoja_ruta_emision
       WHERE hore_fecha BETWEEN ${desde}::date AND ${hasta}::date`;
  }

  /** Qué zonas cubre cada código dado (`t_operativo_zonal`). */
  async coberturaDe(operativoIds: number[]): Promise<CoberturaZonal[]> {
    if (operativoIds.length === 0) return [];
    return this.prisma.$queryRaw<CoberturaZonal[]>`
      SELECT oper_id AS "operativoId", zona_id AS "zonaId"
        FROM public.t_operativo_zonal
       WHERE oper_id = ANY(${operativoIds}::int[])`;
  }

  /** Las zonas de la ciudad activas, sin el ámbito distrital (DMQ no es una zona). */
  async zonasActivas(zonaId?: number): Promise<ZonaDelReporte[]> {
    const zona = zonaId ?? null;
    return this.prisma.$queryRaw<ZonaDelReporte[]>`
      SELECT zona_id AS id, zona_nombre AS nombre, zona_orden AS orden
        FROM public.t_zonal
       WHERE zona_activo AND NOT zona_es_dmq
         AND (${zona}::int IS NULL OR zona_id = ${zona}::int)
       ORDER BY zona_orden`;
  }

  /**
   * El detalle de cada código dado, para la tabla de Operativos (2026-11-10): horario, punto, tipo
   * de control, conductor, placa y zonas. Una consulta: las zonas y los tipos llegan agregados.
   */
  async detalleDeCodigos(operativoIds: number[]): Promise<DetalleCodigo[]> {
    if (operativoIds.length === 0) return [];
    return this.prisma.$queryRaw<DetalleCodigo[]>`
      SELECT o.oper_id                                   AS id,
             o.oper_identificador                        AS identificador,
             o.oper_hora_inicio                          AS "horaInicio",
             o.oper_hora_fin                             AS "horaFin",
             COALESCE(p.pcto_nombre, o.oper_punto_libre) AS punto,
             COALESCE(
               (SELECT string_agg(t.tico_nombre, ', ' ORDER BY t.tico_nombre)
                  FROM public.t_operativo_tipo_control otc
                  JOIN public.t_tipo_control t ON t.tico_id = otc.tico_id
                 WHERE otc.oper_id = o.oper_id),
               tc.tico_nombre, o.oper_tipo_libre)          AS "tipoControl",
             c.cond_nombre_completo                      AS conductor,
             v.vehi_placa                                AS placa,
             COALESCE(
               (SELECT array_agg(z.zona_nombre ORDER BY oz.ozon_orden, z.zona_orden)
                  FROM public.t_operativo_zonal oz
                  JOIN public.t_zonal z ON z.zona_id = oz.zona_id
                 WHERE oz.oper_id = o.oper_id),
               '{}')                                      AS zonas
        FROM public.t_operativo o
        LEFT JOIN public.t_punto_encuentro p ON p.pcto_id = o.pcto_id
        LEFT JOIN public.t_tipo_control tc ON tc.tico_id = o.tico_id
        LEFT JOIN public.t_conductor c ON c.cond_id = o.cond_id
        LEFT JOIN public.t_vehiculo v ON v.vehi_id = o.vehi_id
       WHERE o.oper_id = ANY(${operativoIds}::int[])`;
  }

  /**
   * Días de ausencia de cada persona dada dentro del periodo (`t_disponibilidad` distinta de
   * DISPONIBLE): la intersección de cada ausencia con el periodo, sin contar dos veces un día.
   */
  async diasDeAusencia(
    funcionarioIds: number[],
    desde: string,
    hasta: string,
  ): Promise<Map<number, number>> {
    if (funcionarioIds.length === 0) return new Map();
    const filas = await this.prisma.$queryRaw<{ id: number; dias: number }[]>`
      SELECT d.func_id AS id, COUNT(DISTINCT dia)::int AS dias
        FROM public.t_disponibilidad d
       CROSS JOIN LATERAL generate_series(
               GREATEST(d.disp_desde, ${desde}::date),
               LEAST(d.disp_hasta, ${hasta}::date),
               interval '1 day') AS dia
       WHERE d.func_id = ANY(${funcionarioIds}::int[])
         AND d.disp_estado <> 'DISPONIBLE'
         AND d.disp_desde <= ${hasta}::date
         AND d.disp_hasta >= ${desde}::date
       GROUP BY d.func_id`;
    return new Map(filas.map((f) => [f.id, f.dias]));
  }

  /** Las guardas finales registradas en el periodo (`t_destino_vehiculo`), con su placa. */
  async guardasDelPeriodo(
    desde: string,
    hasta: string,
  ): Promise<GuardaDelReporte[]> {
    return this.prisma.$queryRaw<GuardaDelReporte[]>`
      SELECT v.vehi_placa        AS placa,
             d.dest_fecha::text  AS fecha,
             d.dest_tipo::text   AS tipo,
             d.dest_domicilio    AS domicilio,
             u.ubic_nombre       AS ubicacion
        FROM public.t_destino_vehiculo d
        JOIN public.t_vehiculo v ON v.vehi_id = d.vehi_id
        LEFT JOIN public.t_ubicacion_flota u ON u.ubic_id = d.ubic_id
       WHERE d.dest_fecha BETWEEN ${desde}::date AND ${hasta}::date`;
  }

  /** El sector de cada zonal activa (`zona_sector`). */
  async sectoresDeZonas(): Promise<Map<number, string | null>> {
    const filas = await this.prisma.$queryRaw<
      { id: number; sector: string | null }[]
    >`
      SELECT zona_id AS id, zona_sector::text AS sector
        FROM public.t_zonal
       WHERE zona_activo`;
    return new Map(filas.map((f) => [f.id, f.sector]));
  }
}
