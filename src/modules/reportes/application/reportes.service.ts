/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Reportes
 * Archivo: reportes.service.ts
 * Responsabilidad: Orquestar cada reporte: periodo, alcance, lectura y composición.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-09
 *
 * SOLO LECTURA. El orden es siempre el mismo y es lo que garantiza el alcance:
 *   1. el periodo, contra `REPORTES_RANGO_MAX_DIAS` (400 fuera de rango);
 *   2. el alcance por los roles de la sesión, y los filtros sobre él (403 si piden algo ajeno);
 *   3. la lectura, ya acotada a los formularios del alcance;
 *   4. la composición, pura.
 * Nada se lee antes de decidir qué se puede ver.
 */

import { Injectable } from '@nestjs/common';
import type { RolDepartamental } from '@prisma/client';

import { ParametroPoliticaService } from '../../configuracion/application/parametro-politica.service';
import { ReportesRepository } from '../infrastructure/reportes.repository';
import { AlcanceReportesService } from './alcance-reportes.service';
import {
  formulariosDeLaConsulta,
  type Alcance,
  type Departamento,
  type TipoReporte,
} from './politicas/alcance-reporte';
import {
  CLAVE_RANGO_REPORTES,
  RANGO_REPORTES_POR_DEFECTO,
  exigirPeriodo,
  fechasDelPeriodo,
  periodoAnterior,
  type Periodo,
} from './politicas/periodo-reporte';
import {
  componerReporteOperativos,
  registrosDelPeriodo,
  type ReporteOperativos,
} from './politicas/reporte-operativos';
import {
  componerReportePersonal,
  type ReportePersonal,
} from './politicas/reporte-personal';
import {
  componerReporteTransporte,
  type ReporteTransporte,
} from './politicas/reporte-transporte';
import {
  componerReporteZonas,
  type ReporteZonas,
} from './politicas/reporte-zonas';
import {
  filasOperativos,
  filasPersonal,
  filasTransporte,
  filasZonas,
  type FilaTabla,
} from './politicas/tabla-principal';
import type { ReporteDeTipo } from './politicas/documento-reporte';

/** Los filtros comunes, ya con la forma validada por el DTO. */
export interface FiltrosReporte {
  desde: string;
  hasta: string;
  departamento?: Departamento;
  formularioId?: number;
  zonaId?: number;
}

/** Lo que acompaña a cada reporte: el alcance (para el chip) y los filtros aplicados. */
export interface ContextoReporte {
  alcance: Alcance;
  periodo: Periodo & { dias: number };
  filtros: FiltrosReporte;
}

/** Cada reporte con su contexto. */
export type ResultadoReporte<T> = ContextoReporte & { reporte: T };

/** Un reporte compuesto y su tabla principal (generador, 2026-11-10). */
export type ReporteConTabla<T extends TipoReporte> = ResultadoReporte<
  ReporteDeTipo[T]
> & { filas: FilaTabla[] };

/** El contexto ya resuelto y los formularios que la consulta recorre. */
interface ConsultaPreparada extends ContextoReporte {
  formularioIds: number[];
}

@Injectable()
export class ReportesService {
  constructor(
    private readonly alcances: AlcanceReportesService,
    private readonly parametros: ParametroPoliticaService,
    private readonly repositorio: ReportesRepository,
  ) {}

  async operativos(
    filtros: FiltrosReporte,
    roles: readonly RolDepartamental[],
  ): Promise<ResultadoReporte<ReporteOperativos>> {
    const consulta = await this.preparar('operativos', filtros, roles);
    return this.con(consulta, (await this.datosOperativos(consulta)).reporte);
  }

  /**
   * El reporte y su tabla principal, para el generador (2026-11-10). Mismo periodo, mismo alcance
   * y mismas lecturas que la consulta en pantalla; la tabla agrega solo lo que le falta.
   */
  async tabla<T extends TipoReporte>(
    tipo: T,
    filtros: FiltrosReporte,
    roles: readonly RolDepartamental[],
  ): Promise<ReporteConTabla<T>> {
    const consulta = await this.preparar(tipo, filtros, roles);
    const formularios = this.consultados(consulta);
    const armar = {
      operativos: async () => {
        const { reporte, registros } = await this.datosOperativos(consulta);
        const detalles = await this.repositorio.detalleDeCodigos(
          registros.flatMap((r) => r.operativoIds),
        );
        return {
          reporte,
          filas: filasOperativos({ registros, detalles, formularios }),
        };
      },
      personal: async () => {
        const { reporte } = await this.datosPersonal(consulta);
        const ausencias = await this.repositorio.diasDeAusencia(
          reporte.porPersona.map((p) => p.id),
          consulta.periodo.desde,
          consulta.periodo.hasta,
        );
        return {
          reporte,
          filas: filasPersonal({ porPersona: reporte.porPersona, ausencias }),
        };
      },
      transporte: async () => {
        const { reporte, registros, tramos } =
          await this.datosTransporte(consulta);
        const guardas = await this.repositorio.guardasDelPeriodo(
          consulta.periodo.desde,
          consulta.periodo.hasta,
        );
        return {
          reporte,
          filas: filasTransporte({
            porVehiculo: reporte.porVehiculo,
            tramos,
            registros,
            guardas,
          }),
        };
      },
      zonas: async () => {
        const { reporte, registros, cobertura } =
          await this.datosZonas(consulta);
        const sectores = await this.repositorio.sectoresDeZonas();
        return {
          reporte,
          filas: filasZonas({
            reporte,
            registros,
            cobertura,
            formularios,
            sectores,
          }),
        };
      },
    } as const;
    const { reporte, filas } = await armar[tipo]();
    return {
      ...this.con(consulta, reporte as ReporteDeTipo[T]),
      filas,
    };
  }

  private async datosOperativos(consulta: ConsultaPreparada) {
    const [filas, filasAnteriores] = await this.leerAmbosPeriodos(consulta);
    const formularios = this.consultados(consulta);
    const reporte = componerReporteOperativos({
      filas,
      filasAnteriores,
      fechas: fechasDelPeriodo(consulta.periodo),
      formulariosConsultados: formularios,
      departamento: consulta.filtros.departamento,
    });
    return {
      reporte,
      registros: registrosDelPeriodo(
        filas,
        formularios,
        consulta.filtros.departamento,
      ),
    };
  }

  /** Personal y carga: con la regla de carga semanal sobre el periodo. */
  async personal(
    filtros: FiltrosReporte,
    roles: readonly RolDepartamental[],
  ): Promise<ResultadoReporte<ReportePersonal>> {
    const consulta = await this.preparar('personal', filtros, roles);
    return this.con(consulta, (await this.datosPersonal(consulta)).reporte);
  }

  private async datosPersonal(consulta: ConsultaPreparada) {
    const filtros = consulta.filtros;
    const [filas, filasAnteriores] = await this.leerAmbosPeriodos(consulta);
    const formularios = this.consultados(consulta);
    const registros = registrosDelPeriodo(
      filas,
      formularios,
      filtros.departamento,
    );
    const registrosAnteriores = registrosDelPeriodo(
      filasAnteriores,
      formularios,
      filtros.departamento,
    );
    const conOperativos = [
      ...new Set(registros.flatMap((r) => [...r.personas])),
    ];
    // «En el maestro» (decisión del 2026-11-09): la Dirección sin formulario elegido ve todo el
    // maestro (o la dirección que filtró); si no, las fichas de las áreas de los formularios.
    const todoElMaestro =
      consulta.alcance.todaLaAmc && filtros.formularioId === undefined;
    const [ventanas, fichas, umbrales] = await Promise.all([
      this.repositorio.ventanasDe(registros.flatMap((r) => r.operativoIds)),
      this.repositorio.fichas(
        {
          areas: todoElMaestro
            ? null
            : await this.repositorio.areasDe(consulta.formularioIds),
          direccion: filtros.departamento ?? null,
        },
        conOperativos,
      ),
      this.umbralesCarga(),
    ]);
    const reporte = componerReportePersonal({
      registros,
      registrosAnteriores,
      ventanas,
      fichas,
      dias: consulta.periodo.dias,
      umbrales,
    });
    return { reporte };
  }

  /** Transporte: solicitudes por registro y una fila por placa. */
  async transporte(
    filtros: FiltrosReporte,
    roles: readonly RolDepartamental[],
  ): Promise<ResultadoReporte<ReporteTransporte>> {
    const consulta = await this.preparar('transporte', filtros, roles);
    return this.con(consulta, (await this.datosTransporte(consulta)).reporte);
  }

  private async datosTransporte(consulta: ConsultaPreparada) {
    const filtros = consulta.filtros;
    const { desde, hasta } = consulta.periodo;
    const [[filas, filasAnteriores], tramos, emisiones, jornada] =
      await Promise.all([
        this.leerAmbosPeriodos(consulta),
        this.repositorio.tramosDelPeriodo(desde, hasta),
        this.repositorio.emisionesDelPeriodo(desde, hasta),
        this.parametrosDeJornada(),
      ]);
    const formularios = this.consultados(consulta);
    const registros = registrosDelPeriodo(
      filas,
      formularios,
      filtros.departamento,
    );
    const reporte = componerReporteTransporte({
      registros,
      registrosAnteriores: registrosDelPeriodo(
        filasAnteriores,
        formularios,
        filtros.departamento,
      ),
      tramos,
      emisiones,
      ...jornada,
    });
    return { reporte, registros, tramos };
  }

  /** Zonas: operativos y personas por zona de la ciudad. */
  async zonas(
    filtros: FiltrosReporte,
    roles: readonly RolDepartamental[],
  ): Promise<ResultadoReporte<ReporteZonas>> {
    const consulta = await this.preparar('zonas', filtros, roles);
    return this.con(consulta, (await this.datosZonas(consulta)).reporte);
  }

  private async datosZonas(consulta: ConsultaPreparada) {
    const filtros = consulta.filtros;
    const filas = await this.repositorio.operativosDelPeriodo({
      ...consulta.periodo,
      formularioIds: consulta.formularioIds,
      zonaId: filtros.zonaId,
    });
    const registros = registrosDelPeriodo(
      filas,
      this.consultados(consulta),
      filtros.departamento,
    );
    const [cobertura, zonas] = await Promise.all([
      this.repositorio.coberturaDe(registros.flatMap((r) => r.operativoIds)),
      this.repositorio.zonasActivas(filtros.zonaId),
    ]);
    return {
      reporte: componerReporteZonas({ registros, cobertura, zonas }),
      registros,
      cobertura,
    };
  }

  /**
   * Periodo y alcance validados, sin leer datos: lo que el generador comprueba antes de encolar
   * (400 por periodo, 403 por un formulario ajeno), para no aceptar un pedido que va a fallar.
   */
  async contexto(
    tipo: TipoReporte,
    filtros: FiltrosReporte,
    roles: readonly RolDepartamental[],
  ): Promise<ContextoReporte> {
    const { alcance, periodo } = await this.preparar(tipo, filtros, roles);
    return { alcance, periodo, filtros };
  }

  /** El tope de días del periodo (`REPORTES_RANGO_MAX_DIAS`). */
  async maxDias(): Promise<number> {
    try {
      return await this.parametros.obtenerEntero(CLAVE_RANGO_REPORTES);
    } catch {
      // Sin la migración aplicada el parámetro no existe: rige su valor de siembra.
      return RANGO_REPORTES_POR_DEFECTO;
    }
  }

  /** El nombre de una zona, para los filtros del encabezado de las exportaciones. */
  async nombreDeZona(zonaId: number): Promise<string | null> {
    const [zona] = await this.repositorio.zonasActivas(zonaId);
    return zona?.nombre ?? null;
  }

  private con<T>(consulta: ConsultaPreparada, reporte: T): ResultadoReporte<T> {
    return {
      alcance: consulta.alcance,
      periodo: consulta.periodo,
      filtros: consulta.filtros,
      reporte,
    };
  }

  /** Los formularios del alcance que la consulta recorre, en orden. */
  private consultados(consulta: ConsultaPreparada) {
    return consulta.alcance.formularios.filter((f) =>
      consulta.formularioIds.includes(f.id),
    );
  }

  /** Los códigos del periodo y del anterior de igual largo, con los mismos filtros. */
  private leerAmbosPeriodos(consulta: ConsultaPreparada) {
    const lectura = {
      formularioIds: consulta.formularioIds,
      zonaId: consulta.filtros.zonaId,
    };
    return Promise.all([
      this.repositorio.operativosDelPeriodo({
        ...consulta.periodo,
        ...lectura,
      }),
      this.repositorio.operativosDelPeriodo({
        ...periodoAnterior(consulta.periodo),
        ...lectura,
      }),
    ]);
  }

  /** `CARGA_OP_MEDIA` / `CARGA_OP_ALTA`: la misma regla de carga del registro. */
  private async umbralesCarga() {
    const [media, alta] = await Promise.all([
      this.parametros.obtenerEntero('CARGA_OP_MEDIA'),
      this.parametros.obtenerEntero('CARGA_OP_ALTA'),
    ]);
    return { media, alta };
  }

  /** Inicio de la jornada de transporte y el tope D8, los mismos de la DAF. */
  private async parametrosDeJornada() {
    const [inicioJornada, maxJornadaHoras] = await Promise.all([
      this.parametros.obtenerTexto('INICIO_JORNADA_TRANSPORTE'),
      this.parametros.obtenerEntero('DAF_MAX_JORNADA_HORAS'),
    ]);
    return { inicioJornada, maxJornadaHoras };
  }

  /** Pasos 1 y 2: periodo y alcance. Común a los cuatro reportes. */
  private async preparar(
    tipo: TipoReporte,
    filtros: FiltrosReporte,
    roles: readonly RolDepartamental[],
  ): Promise<ConsultaPreparada> {
    const periodo = exigirPeriodo(
      filtros.desde,
      filtros.hasta,
      await this.maxDias(),
    );
    const alcance = await this.alcances.resolver(tipo, roles);
    const formularioIds = formulariosDeLaConsulta(alcance, filtros);
    return { alcance, periodo, filtros, formularioIds };
  }
}
