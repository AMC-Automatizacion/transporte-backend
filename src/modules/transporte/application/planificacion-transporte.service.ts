/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Transporte DAF · línea de tiempo por conductor
 * Archivo: planificacion-transporte.service.ts
 * Responsabilidad: Generar tramos, evaluar conductores y asignar bloques de tramos (Fases 1 y 2).
 * Desarrollador: Jose Sosa
 * Fecha: 2026-10-06
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 * LA ASIGNACIÓN DEJA DE SER 1 OPERATIVO → 1 CONDUCTOR. En la calle un conductor ENCADENA varios
 * operativos del día y la analista de la DAF va llenando sus huecos; los PMO solo piden dejar y/o
 * retirar. Por eso aquí se asignan TRAMOS (ver `plan-tramos.ts`), y la decisión de si un conductor
 * puede tomarlos la toma la política pura `asignacion-conductor.policy.ts`.
 *
 * REGLA 3 INTACTA: `ActualizarTransporteDto` sigue con exactamente dos campos y su endpoint no
 * cambia. Esto vive en endpoints propios.
 *
 * REGLA 10 INTACTA: la orden de servicio y la matriz siguen leyendo `operativo.conductorId/
 * vehiculoId`. Aquí ese par se SINCRONIZA con el PRIMER tramo asignado (con conductor y vehículo)
 * del operativo, a través del servicio publicado de operativos (`asignarTransporte` /
 * `desasignarTransporte`, que auditan). La sincronización corre después de confirmar la escritura de
 * los tramos y es idempotente: si fallara, la siguiente escritura la repone.
 *
 * Toda lectura para evaluar se hace EN LOTE por fecha (sin N+1).
 * ═══════════════════════════════════════════════════════════════════════════════
 */

import { Injectable } from '@nestjs/common';
import {
  AccionAuditoria,
  EstadoTransporte,
  TipoTramo,
  type TurnoConductor,
} from '@prisma/client';

import { AuditoriaService } from '../../../common/auditoria/auditoria.service';
import { CODIGOS_ERROR } from '../../../common/errors/codigos-error';
import {
  RecursoNoEncontradoError,
  ReglaNegocioError,
  ValidacionError,
} from '../../../common/errors/errores-dominio';
import {
  OperativosService,
  type Autor,
} from '../../operativos/application/operativos.service';
import {
  ElegibilidadService,
  type BloqueDeConduccion,
  type EvaluadorConduccion,
} from '../../talento-operativo/application/elegibilidad.service';
import {
  PlanificacionTransporteRepository,
  type NuevoTramo,
  type OperativoDePlanificacion,
  type TramoCompleto,
} from '../infrastructure/planificacion-transporte.repository';
import {
  ParametrosTransporteService,
  type ParametrosPlanificacion,
} from './parametros-transporte.service';
import {
  evaluar,
  finDeAyerEnHoy,
  type CodigoMotivo,
  type ConductorEvaluado,
  type Evaluacion,
  type Motivo,
  type ParametrosAsignacion,
  type TramoEvaluado,
  type VehiculoEvaluado,
} from './politicas/asignacion-conductor.policy';
import { actaVigente } from './politicas/acta-parqueadero';
import { agruparCadenas, type BloqueTransporte } from './politicas/cadenas';
import {
  aEscalaDeLinea,
  franjaDe,
  MINUTOS_DIA,
  seSolapan,
  type Franja,
} from './politicas/linea-de-tiempo';
import { nombreDeUnidad } from './politicas/nombre-unidad';
import { planificarTramos } from './politicas/plan-tramos';
import { claveTraslado, type Lugar } from './politicas/traslados';

const NOMBRE_TIPO: Record<TipoTramo, string> = {
  DEJAR: 'dejar',
  RETIRAR: 'retirar',
  COMPLETO: 'completo',
  TAREA: 'tarea',
};

/** El resultado de evaluar a un conductor para un bloque. */
export interface EvaluacionConductor {
  conductorId: number;
  nombre: string;
  estado: Evaluacion['estado'];
  motivos: (Motivo & { tipo: 'DURO' | 'AVISO' })[];
  costo: number;
  /** Vehículo con el que se evaluó: el enviado o, en la lista de candidatos, el propuesto. */
  vehiculoId: number | null;
}

/** Una placa del día evaluada para un conductor y un bloque (sustitución de flota, 2026-10-15). */
export interface VehiculoParaElBloque {
  vehiculoId: number;
  placa: string;
  descripcion: string | null;
  tipo: string | null;
  asientos: number | null;
  /** La que se le propondría (`vehiculoPropuesto`): la que ya usa hoy o su habitual. */
  propuesto: boolean;
  estado: Evaluacion['estado'];
  motivos: EvaluacionConductor['motivos'];
  /** RN-DAF-01: con quién está esa placa en una franja que se cruza con el bloque. */
  ocupadaPor: {
    conductorId: number | null;
    nombre: string | null;
    horaInicio: string;
    horaFin: string;
  } | null;
}

export interface EvaluacionDeVehiculos {
  conductorId: number;
  propuestoId: number | null;
  /** La propuesta primero; luego ✓ / ⚠ / ✕ y por placa. */
  vehiculos: VehiculoParaElBloque[];
}

/** Lo que se asigna: un bloque de operativos (o unos tramos concretos) a un conductor. */
export interface DatosAsignacionBloque {
  fecha: Date;
  operativoIds: number[];
  /** Si se indican, solo estos tramos (p. ej. solo el «dejar»). Deben ser de esos operativos. */
  tramoIds?: number[];
  conductorId: number;
  vehiculoId: number | null;
}

/** Todo lo que se lee de una vez para evaluar un día (lo comparten la asignación y el optimizador). */
export interface DatosDelDia {
  parametros: ParametrosPlanificacion;
  asignacion: ParametrosAsignacion;
  conductores: Awaited<
    ReturnType<PlanificacionTransporteRepository['conductoresActivos']>
  >;
  vehiculos: Awaited<
    ReturnType<PlanificacionTransporteRepository['vehiculosActivos']>
  >;
  tramosHoy: TramoCompleto[];
  tramosAyer: TramoCompleto[];
  turnos: Map<number, TurnoConductor>;
  activados: Set<number>;
  ausentes: Set<number>;
  enTaller: Set<number>;
  amaneceEn: Map<number, Lugar>;
  /** Vehículo → conductor que se lo llevó anoche a su domicilio (mañana se le repite). */
  llevadoPor: Map<number, number>;
  /**
   * RN-44 y RN-25 (2026-10-14): las restricciones de descanso que decide `talento-operativo`, con
   * los antecedentes de todos los conductores del día ya cargados por lote.
   */
  restriccion: EvaluadorConduccion;
}

/**
 * Cómo se llama en la política de tramos un veredicto de descanso de `talento-operativo`. El
 * evaluador de conducción solo devuelve dos: RN-44 (patrulla consecutiva) y RN-25 (tope).
 */
function codigoDeRestriccion(codigo: string | undefined): CodigoMotivo {
  return codigo === CODIGOS_ERROR.CONDUCTOR_PATRULLA_CONSECUTIVA
    ? 'PATRULLA_DIA_ANTERIOR'
    : 'TOPE_SALIDAS_PESADAS';
}

/** G2 (2026-10-15): asignar sin placa vale, pero el operativo no queda completo sin ella. */
const AVISO_SIN_VEHICULO: Motivo = {
  codigo: 'SIN_VEHICULO',
  mensaje: 'Asignado sin vehículo: falta la placa.',
};

/** RN-DAF-01, en palabras del funcionario: la placa ya está con otro conductor a esa hora. */
function mensajePlacaOcupada(choque: TramoCompleto): string {
  return `La placa ${choque.vehiculo?.placa ?? ''} ya está con ${choque.conductor?.nombreCompleto ?? 'otro conductor'} de ${choque.horaInicio} a ${choque.horaFin}.`;
}

/** Los motivos DUROS de una evaluación, en una frase. */
function mensajeNoViable(
  nombre: string,
  evaluacion: EvaluacionConductor,
): string {
  return `No se puede asignar a ${nombre}: ${evaluacion.motivos
    .filter((m) => m.tipo === 'DURO')
    .map((m) => m.mensaje)
    .join(' ')}`;
}

@Injectable()
export class PlanificacionTransporteService {
  constructor(
    private readonly repositorio: PlanificacionTransporteRepository,
    private readonly parametros: ParametrosTransporteService,
    private readonly operativos: OperativosService,
    private readonly auditoria: AuditoriaService,
    private readonly elegibilidad: ElegibilidadService,
  ) {}

  // ─────────────────────────── Lectura ───────────────────────────

  /**
   * El plan del día para la línea de tiempo: operativos (con su cadena), tramos, conductores con su
   * turno/activación/ausencia, vehículos con taller y dónde amanecen. No escribe nada.
   */
  async planDelDia(fecha: Date) {
    const manana = new Date(fecha.getTime() + MINUTOS_DIA * 60_000);
    const [dia, operativos, tramosManana] = await Promise.all([
      this.datosDelDia(fecha),
      this.repositorio.operativosDeFecha(fecha),
      this.repositorio.tramosDeFecha(manana),
    ]);
    // Fase 5 · «dejar con combustible para el siguiente turno»: el vehículo sale otra vez mañana.
    const saleManana = new Set(
      tramosManana
        .filter((t) => t.vehiculoId !== null)
        .map((t) => t.vehiculoId as number),
    );
    const bloques = this.bloquesDe(operativos, dia.parametros.inicioJornada);
    // La política compara en la escala interna (desde las 00H00); la línea se dibuja desde el
    // inicio de la jornada. La conversión es SOLO de la respuesta (2026-10-07, desfase de +5 h).
    const enLinea = (franja: Franja) =>
      aEscalaDeLinea(franja, dia.parametros.inicioJornada);
    const bloqueDe = new Map<number, number>();
    bloques.forEach((b, indice) =>
      b.operativoIds.forEach((id) => bloqueDe.set(id, indice)),
    );

    return {
      fecha: fecha.toISOString().slice(0, 10),
      inicioJornada: dia.parametros.inicioJornada,
      /**
       * Franjas para DIBUJAR la línea de tiempo (Fase 4), en minutos sobre la línea que empieza en
       * `inicioJornada`: el límite del nombramiento de conductores y la ventana de cada turno. Son
       * los mismos parámetros que evalúa la política (regla 2); el navegador no los recalcula.
       */
      ventanaNombramiento: enLinea(dia.parametros.ventanaNombramiento),
      ventanasTurno: {
        DIA: enLinea(dia.parametros.ventanasTurno.DIA),
        NOCHE: enLinea(dia.parametros.ventanasTurno.NOCHE),
        ECU_NOCHE: enLinea(dia.parametros.ventanasTurno.ECU_NOCHE),
      },
      operativos: operativos.map((o) => ({
        id: o.id,
        identificador: o.identificador,
        formulario: `${o.formulario.numero}. ${o.formulario.nombre}`,
        horaInicio: o.horaInicio,
        horaFin: o.horaFin,
        tipoTransporte: o.tipoTransporte,
        esMacrooperativo: o.esMacrooperativo,
        // ALV-07 (2026-10-07): la DAF lo ve como «Transporte liberado» hasta reasignarlo.
        transporteLiberado: Boolean(o.transporteLiberadoEn),
        estadoTransporte: o.estadoTransporte,
        departamento: nombreDeUnidad(o.creadoPorRol),
        departamentoCodigo: o.creadoPorRol,
        zonal: o.zonales[0]?.zonal ?? null,
        funcionarios: o.personal.map((p) => ({
          id: p.funcionarioId,
          nombre: `${p.funcionario.apellidos} ${p.funcionario.nombres}`,
        })),
        bloque: bloqueDe.get(o.id) ?? null,
      })),
      bloques: bloques.map((b) => ({
        operativoIds: b.operativoIds,
        funcionarioIds: b.funcionarioIds,
        enCadena: b.operativoIds.length > 1,
      })),
      tramos: dia.tramosHoy.map((t) => this.tramoDto(t)),
      conductores: dia.conductores.map((c) => ({
        id: c.id,
        nombre: c.nombreCompleto,
        sector: c.sector,
        tipoContrato: c.tipoContrato,
        parqueaderoAutorizado: c.parqueaderoAutorizado,
        actaVigente: actaVigente(c, fecha),
        turno: dia.turnos.get(c.id) ?? null,
        activado: dia.activados.has(c.id),
        ausente: dia.ausentes.has(c.id),
        /** Minuto de HOY (línea 05H00) en que terminó su último tramo de ayer; > 0 = vino de noche. */
        ultimoFinAyer: this.ultimoFinAyer(c.id, dia),
        vehiculoHabitualId: c.vehiculoHabitualId,
      })),
      vehiculos: dia.vehiculos.map((v) => ({
        id: v.id,
        placa: v.placa,
        tipo: v.tipo,
        asientos: v.asientos,
        enTaller: dia.enTaller.has(v.id),
        amaneceEn: dia.amaneceEn.get(v.id) ?? null,
        /** Quien se lo llevó anoche a su domicilio (se le repite hoy), o null. */
        llevadoPor: dia.llevadoPor.get(v.id) ?? null,
        avisoCombustible: saleManana.has(v.id),
      })),
    };
  }

  /**
   * Evalúa a TODOS los conductores activos para un bloque (o unos tramos): ✓ / ⚠ / ✕ con su motivo
   * y su costo. Los tramos que aún no existen se evalúan con el PLAN que generarían.
   */
  async evaluarBloque(
    fecha: Date,
    operativoIds: number[],
    tramoIds?: number[],
  ): Promise<EvaluacionConductor[]> {
    return (await this.evaluarConContexto(fecha, operativoIds, tramoIds))
      .evaluaciones;
  }

  /**
   * Lo mismo que `evaluarBloque`, con lo que hace falta para redactar los candidatos del diálogo
   * «Asignar / Cambiar conductor» (2026-10-08): los datos del día, los operativos, sus tramos y las
   * franjas del bloque. No escribe nada.
   */
  async evaluarConContexto(
    fecha: Date,
    operativoIds: number[],
    tramoIds?: number[],
  ): Promise<{
    evaluaciones: EvaluacionConductor[];
    dia: DatosDelDia;
    operativos: OperativoDePlanificacion[];
    existentes: TramoCompleto[];
    bloque: { tramos: TramoEvaluado[]; idsTramos: number[] };
  }> {
    const [dia, operativos, existentes] = await Promise.all([
      this.datosDelDia(fecha),
      this.exigirOperativosDe(fecha, operativoIds),
      this.repositorio.tramosDeOperativos(operativoIds),
    ]);
    const bloque = this.bloqueEvaluado(
      operativos,
      existentes,
      tramoIds,
      dia.parametros,
    );
    const ids = new Set(bloque.idsTramos);
    const conBloque = {
      ...bloque.evaluado,
      conduccion: this.conduccionDe(operativos),
    };

    const evaluaciones = dia.conductores
      .map((c) =>
        this.evaluarConductor(
          c,
          this.vehiculoPropuesto(c, ids, dia),
          conBloque,
          ids,
          fecha,
          dia,
        ),
      )
      .sort(
        (a, b) =>
          ORDEN_ESTADO[a.estado] - ORDEN_ESTADO[b.estado] ||
          a.costo - b.costo ||
          a.nombre.localeCompare(b.nombre),
      );
    return {
      evaluaciones,
      dia,
      operativos,
      existentes,
      bloque: { tramos: bloque.evaluado.tramos, idsTramos: bloque.idsTramos },
    };
  }

  /**
   * Dónde está cada vehículo ese día: dónde AMANECE (la guarda que se declaró ayer), dónde QUEDA
   * (la de hoy) y si está en TALLER. Es la tabla de ubicaciones de la línea de tiempo.
   */
  async ubicacionesDelDia(fecha: Date) {
    const ayer = new Date(fecha.getTime() - MINUTOS_DIA * 60_000);
    const [vehiculos, destinosAyer, destinosHoy, enTaller] = await Promise.all([
      this.repositorio.vehiculosActivos(),
      this.repositorio.destinosDe(ayer),
      this.repositorio.destinosDe(fecha),
      this.repositorio.vehiculosEnTaller(fecha),
    ]);
    const describir = (d: (typeof destinosHoy)[number] | undefined) =>
      d
        ? {
            tipo: d.tipo ?? (d.domicilio ? 'DOMICILIO' : 'GARAJE'),
            ubicacion: d.ubicacion
              ? { id: d.ubicacion.id, nombre: d.ubicacion.nombre }
              : null,
            zonalId: d.ubicacion?.zonal?.id ?? null,
            domicilio: d.domicilio,
            observacion: d.observacion,
          }
        : null;
    return vehiculos.map((v) => ({
      vehiculoId: v.id,
      placa: v.placa,
      enTaller: enTaller.has(v.id),
      amaneceEn: describir(destinosAyer.find((d) => d.vehiculoId === v.id)),
      quedaEn: describir(destinosHoy.find((d) => d.vehiculoId === v.id)),
    }));
  }

  // ─────────────────────────── Escritura ───────────────────────────

  /** Genera los tramos de los operativos del día que aún no tienen ninguno. Idempotente. */
  async generarTramosDelDia(
    fecha: Date,
    autor: Autor,
  ): Promise<{ generados: number }> {
    const [operativos, parametros] = await Promise.all([
      this.repositorio.operativosDeFecha(fecha),
      this.parametros.leer(),
    ]);
    const existentes = await this.repositorio.tramosDeOperativos(
      operativos.map((o) => o.id),
    );
    const conTramos = new Set(existentes.map((t) => t.operativoId));
    const nuevos = operativos
      .filter((o) => !conTramos.has(o.id))
      .flatMap((o) => this.planDeOperativo(o, fecha, parametros, autor));

    if (nuevos.length === 0) return { generados: 0 };

    await this.repositorio.ejecutarEnTransaccion(async (cliente) => {
      await this.repositorio.crearTramos(nuevos, cliente);
      await this.auditoria.registrar(
        {
          entidad: 't_tramo_transporte',
          entidadId: 0,
          accion: AccionAuditoria.CREAR,
          cambios: [
            { campo: 'tramos_generados', valorNuevo: String(nuevos.length) },
          ],
          usuario: autor.usuarioId,
          rol: autor.rol,
        },
        cliente,
      );
    });
    return { generados: nuevos.length };
  }

  /**
   * SUSTITUCIÓN DE FLOTA (2026-10-15). Cada placa activa del día evaluada para UN conductor y UN
   * bloque, para que el diálogo de candidatos deje elegir otra que la propuesta (MD §1: un
   * conductor no está amarrado a su vehículo). Mismas reglas que `asignarBloque`: la política de
   * tramos con ese vehículo (taller, asientos, arranque lejos) y RN-DAF-01 (placa con otro
   * conductor a esa hora, como `PLACA_OCUPADA`). Todo sale de `datosDelDia`: una lectura por día,
   * no una por placa. No escribe.
   */
  async evaluarVehiculos(
    fecha: Date,
    operativoIds: number[],
    tramoIds: number[] | undefined,
    conductorId: number,
  ): Promise<EvaluacionDeVehiculos> {
    const [dia, operativos, existentes] = await Promise.all([
      this.datosDelDia(fecha),
      this.exigirOperativosDe(fecha, operativoIds),
      this.repositorio.tramosDeOperativos(operativoIds),
    ]);
    const conductor = dia.conductores.find((c) => c.id === conductorId);
    if (!conductor) {
      throw new RecursoNoEncontradoError(
        'El conductor indicado no existe o está dado de baja.',
        { conductorId },
      );
    }
    const bloque = this.bloqueEvaluado(
      operativos,
      existentes,
      tramoIds,
      dia.parametros,
    );
    const ids = new Set(bloque.idsTramos);
    const conBloque = {
      ...bloque.evaluado,
      conduccion: this.conduccionDe(operativos),
    };
    const propuestoId = this.vehiculoPropuesto(conductor, ids, dia);

    const vehiculos = dia.vehiculos.map((v): VehiculoParaElBloque => {
      const { evaluacion, choque } = this.viabilidad(
        conductor,
        v.id,
        conBloque,
        ids,
        fecha,
        dia,
      );
      const motivos = choque
        ? [
            {
              codigo: 'PLACA_OCUPADA' as const,
              mensaje: mensajePlacaOcupada(choque),
              tipo: 'DURO' as const,
            },
            ...evaluacion.motivos,
          ]
        : evaluacion.motivos;
      return {
        vehiculoId: v.id,
        placa: v.placa,
        descripcion: v.descripcion,
        tipo: v.tipo,
        asientos: v.asientos,
        propuesto: v.id === propuestoId,
        estado: choque ? 'DURO' : evaluacion.estado,
        motivos,
        ocupadaPor: choque
          ? {
              conductorId: choque.conductorId,
              nombre: choque.conductor?.nombreCompleto ?? null,
              horaInicio: choque.horaInicio,
              horaFin: choque.horaFin,
            }
          : null,
      };
    });
    vehiculos.sort(
      (a, b) =>
        Number(b.propuesto) - Number(a.propuesto) ||
        ORDEN_ESTADO[a.estado] - ORDEN_ESTADO[b.estado] ||
        a.placa.localeCompare(b.placa),
    );
    return { conductorId, propuestoId, vehiculos };
  }

  /**
   * Asigna un bloque (o unos tramos) a un conductor y su vehículo. Si la política da algún DURO, se
   * rechaza con todos los motivos; los AVISOS se devuelven para mostrarlos.
   */
  async asignarBloque(
    datos: DatosAsignacionBloque,
    autor: Autor,
  ): Promise<{ evaluacion: EvaluacionConductor; tramosAsignados: number }> {
    if (datos.operativoIds.length === 0) {
      throw new ValidacionError('Indique al menos un operativo.', {});
    }
    // Los tramos que falten se generan primero (mismo plan que «generar»).
    await this.asegurarTramos(datos.fecha, datos.operativoIds, autor);

    const [dia, operativos, existentes] = await Promise.all([
      this.datosDelDia(datos.fecha),
      this.exigirOperativosDe(datos.fecha, datos.operativoIds),
      this.repositorio.tramosDeOperativos(datos.operativoIds),
    ]);
    const conductor = dia.conductores.find((c) => c.id === datos.conductorId);
    if (!conductor) {
      throw new RecursoNoEncontradoError(
        'El conductor indicado no existe o está dado de baja.',
        {
          conductorId: datos.conductorId,
        },
      );
    }
    if (
      datos.vehiculoId !== null &&
      !dia.vehiculos.some((v) => v.id === datos.vehiculoId)
    ) {
      throw new RecursoNoEncontradoError(
        'El vehículo indicado no existe o está dado de baja.',
        {
          vehiculoId: datos.vehiculoId,
        },
      );
    }

    const bloque = this.bloqueEvaluado(
      operativos,
      existentes,
      datos.tramoIds,
      dia.parametros,
    );
    if (bloque.idsTramos.length === 0) {
      throw new ValidacionError(
        'Esos operativos no piden transporte (propios medios) o los tramos indicados no son suyos.',
        { operativoIds: datos.operativoIds },
      );
    }
    const { evaluacion, choque } = this.viabilidad(
      conductor,
      datos.vehiculoId,
      { ...bloque.evaluado, conduccion: this.conduccionDe(operativos) },
      new Set(bloque.idsTramos),
      datos.fecha,
      dia,
    );
    if (choque) {
      throw new ReglaNegocioError(
        CODIGOS_ERROR.VEHICULO_OCUPADO,
        mensajePlacaOcupada(choque),
        { tramoId: choque.id },
      );
    }
    if (evaluacion.estado === 'DURO') {
      throw new ReglaNegocioError(
        CODIGOS_ERROR.ASIGNACION_NO_VIABLE,
        mensajeNoViable(conductor.nombreCompleto, evaluacion),
        { motivos: evaluacion.motivos },
      );
    }

    await this.repositorio.ejecutarEnTransaccion(async (cliente) => {
      await this.repositorio.asignarTramos(
        bloque.idsTramos,
        datos.conductorId,
        datos.vehiculoId,
        cliente,
      );
      await this.auditoria.registrar(
        {
          entidad: 't_tramo_transporte',
          entidadId: bloque.idsTramos[0],
          accion: AccionAuditoria.ACTUALIZAR,
          operativoId: datos.operativoIds[0],
          cambios: [
            { campo: 'cond_id', valorNuevo: String(datos.conductorId) },
            {
              campo: 'vehi_id',
              valorNuevo:
                datos.vehiculoId === null ? '' : String(datos.vehiculoId),
            },
            { campo: 'trtr_ids', valorNuevo: bloque.idsTramos.join(',') },
          ],
          usuario: autor.usuarioId,
          rol: autor.rol,
        },
        cliente,
      );
    });

    await this.sincronizarOperativos(datos.operativoIds, autor);
    return { evaluacion, tramosAsignados: bloque.idsTramos.length };
  }

  /**
   * ═══════════════════════════════════════════════════════════════════════════════
   * EL ADICIONAL HEREDA EL TRANSPORTE DE SU ORIGINAL, POR TRAMOS (2026-10-14).
   *
   * Lo pide `operativos` al crear un adicional, por el puerto `RegistroHerenciaTransporte`
   * (`HerenciaTransporteService` lo inscribe). Se crean los tramos del adicional con el mismo
   * plan que «generar» y, a cada uno, el conductor y el vehículo del tramo del original DEL MISMO
   * TIPO; si el original no tiene un tramo asignado de ese tipo, el reflejo del operativo
   * (`t_operativo.cond_id/vehi_id`, su primer tramo asignado).
   *
   * MISMAS REGLAS QUE LA DAF: cada conductor pasa por `viabilidad`, la misma que `asignarBloque`
   * (política de tramos, placa ocupada, RN-44/RN-25). Se hereda a quien puede; el tramo de quien
   * no, nace libre y la traza dice el motivo.
   *
   * SIN VENTANA: el adicional se dispone por urgencia con la ventana de la DAF cerrada (regla 9).
   * Este método no la consulta y no tiene endpoint propio; solo lo alcanza el puerto.
   *
   * UNA TRANSACCIÓN para crear los tramos y su traza (regla 5): una fila por tramo heredado y el
   * asiento `transporte` del adicional, que dice de dónde salió. El reflejo del operativo se
   * sincroniza después, como en toda asignación.
   * ═══════════════════════════════════════════════════════════════════════════════
   */
  async heredarDeOriginal(
    datos: { padreId: number; adicionalId: number },
    autor: Autor,
  ): Promise<{ heredado: boolean; motivo: string | null }> {
    const [operativos, tramosPadre, existentes] = await Promise.all([
      this.repositorio.operativosPorId([datos.padreId, datos.adicionalId]),
      this.repositorio.tramosDeOperativos([datos.padreId]),
      this.repositorio.tramosDeOperativos([datos.adicionalId]),
    ]);
    const padre = operativos.find((o) => o.id === datos.padreId);
    const adicional = operativos.find((o) => o.id === datos.adicionalId);
    // Ya tiene tramos (o no existe): no se toca lo que haya. Idempotente.
    if (!padre || !adicional || existentes.length > 0) {
      return { heredado: false, motivo: null };
    }

    const asignadosPadre = tramosPadre.filter((t) => t.conductorId !== null);
    const reflejo =
      padre.conductorId !== null && padre.vehiculoId !== null
        ? { conductorId: padre.conductorId, vehiculoId: padre.vehiculoId }
        : null;
    const sinHeredar = (texto: string) =>
      this.asentarHerencia(adicional.id, `sin heredar · ${texto}`, autor);

    if (asignadosPadre.length === 0 && !reflejo) {
      await sinHeredar('el operativo original no tenía transporte asignado');
      return { heredado: false, motivo: null };
    }

    const fecha = adicional.cuadro.fecha;
    const dia = await this.datosDelDia(fecha);
    const plan = this.planDeOperativo(adicional, fecha, dia.parametros, autor);
    if (plan.length === 0) {
      await sinHeredar('el adicional no pide transporte (propios medios)');
      return { heredado: false, motivo: null };
    }

    // De quién es cada tramo: el del original del mismo tipo, o su reflejo.
    const fuenteDe = (tipo: TipoTramo) => {
      const tramo = asignadosPadre.find((t) => t.tipo === tipo);
      return tramo
        ? {
            conductorId: tramo.conductorId as number,
            vehiculoId: tramo.vehiculoId,
          }
        : reflejo;
    };

    // Un bloque por conductor: dos tramos del mismo conductor se evalúan juntos (jornada,
    // traslado). El vehículo es el del primero que lo trae.
    const porConductor = new Map<
      number,
      { vehiculoId: number | null; indices: number[] }
    >();
    const motivos: string[] = [];
    plan.forEach((tramo, indice) => {
      const fuente = fuenteDe(tramo.tipo);
      if (!fuente) {
        motivos.push(
          `El tramo «${NOMBRE_TIPO[tramo.tipo]}» no tiene conductor en ${padre.identificador}.`,
        );
        return;
      }
      const grupo = porConductor.get(fuente.conductorId) ?? {
        vehiculoId: null,
        indices: [],
      };
      grupo.vehiculoId ??= fuente.vehiculoId;
      grupo.indices.push(indice);
      porConductor.set(fuente.conductorId, grupo);
    });

    const zonal = adicional.zonales[0]?.zonal ?? null;
    const lugar = zonal ? { zonalId: zonal.id, sector: zonal.sector } : null;
    const personas = new Set(adicional.personal.map((p) => p.funcionarioId))
      .size;
    const asignacion = new Map<
      number,
      { conductorId: number; vehiculoId: number | null }
    >();

    for (const [conductorId, grupo] of porConductor) {
      const conductor = dia.conductores.find((c) => c.id === conductorId);
      if (!conductor) {
        motivos.push(
          `El conductor de ${padre.identificador} ya no está activo.`,
        );
        continue;
      }
      const vehiculoId =
        grupo.vehiculoId !== null &&
        dia.vehiculos.some((v) => v.id === grupo.vehiculoId)
          ? grupo.vehiculoId
          : null;
      const { evaluacion, choque } = this.viabilidad(
        conductor,
        vehiculoId,
        {
          tramos: grupo.indices.map((i) => ({
            franja: franjaDe(
              plan[i].horaInicio,
              plan[i].horaFin,
              dia.parametros.inicioJornada,
            ),
            origen: lugar,
            destino: lugar,
            etiqueta: `${adicional.identificador} (${NOMBRE_TIPO[plan[i].tipo]})`,
          })),
          personas,
          conduccion: this.conduccionDe([adicional]),
        },
        new Set(),
        fecha,
        dia,
      );
      if (choque) {
        motivos.push(mensajePlacaOcupada(choque));
        continue;
      }
      if (evaluacion.estado === 'DURO') {
        motivos.push(mensajeNoViable(conductor.nombreCompleto, evaluacion));
        continue;
      }
      grupo.indices.forEach((i) =>
        asignacion.set(i, { conductorId, vehiculoId }),
      );
    }

    const nuevos: NuevoTramo[] = plan.map((tramo, indice) => ({
      ...tramo,
      conductorId: asignacion.get(indice)?.conductorId ?? null,
      vehiculoId: asignacion.get(indice)?.vehiculoId ?? null,
    }));
    const motivo = motivos.length > 0 ? motivos.join(' ') : null;
    const origenTexto = `heredado de ${padre.identificador}, donde lo asignó la DAF`;

    await this.repositorio.ejecutarEnTransaccion(async (cliente) => {
      const creados = await this.repositorio.crearTramosDevolviendo(
        nuevos,
        cliente,
      );
      await this.auditoria.registrarVarios(
        [
          ...creados
            .filter((t) => t.conductorId !== null)
            .map((t) => ({
              entidad: 't_tramo_transporte',
              entidadId: t.id,
              accion: AccionAuditoria.CREAR,
              operativoId: adicional.id,
              cambios: [
                { campo: 'cond_id', valorNuevo: String(t.conductorId) },
                { campo: 'vehi_id', valorNuevo: String(t.vehiculoId ?? '') },
                { campo: 'herencia', valorNuevo: origenTexto },
              ],
              usuario: autor.usuarioId,
              rol: autor.rol,
            })),
          this.datosAsiento(
            adicional.id,
            asignacion.size > 0
              ? `${origenTexto}${motivo ? ` · sin heredar en parte: ${motivo}` : ''}`
              : `sin heredar · ${motivo ?? 'no se pudo heredar'}`,
            autor,
          ),
        ],
        cliente,
      );
    });

    if (asignacion.size > 0) {
      await this.sincronizarOperativos([adicional.id], autor);
    }
    return { heredado: asignacion.size > 0, motivo };
  }

  /** El asiento `transporte` del adicional: de dónde salió (o por qué no se heredó). */
  private datosAsiento(operativoId: number, texto: string, autor: Autor) {
    return {
      entidad: 't_operativo',
      entidadId: operativoId,
      accion: AccionAuditoria.ACTUALIZAR,
      operativoId,
      cambios: [{ campo: 'transporte', valorNuevo: texto }],
      usuario: autor.usuarioId,
      rol: autor.rol,
    };
  }

  private async asentarHerencia(
    operativoId: number,
    texto: string,
    autor: Autor,
  ): Promise<void> {
    await this.auditoria.registrar(
      this.datosAsiento(operativoId, texto, autor),
    );
  }

  /**
   * Asigna una TAREA (p. ej. «Llevar a taller», Fase 5) a un conductor. El vehículo es el de la
   * tarea. Mismas reglas que un bloque, salvo «vehículo en taller», que es justamente su objeto.
   */
  async asignarTarea(
    tramoId: number,
    conductorId: number,
    autor: Autor,
  ): Promise<{ evaluacion: EvaluacionConductor }> {
    const tramo = await this.exigirTramo(tramoId);
    if (tramo.tipo !== TipoTramo.TAREA) {
      throw new ValidacionError(
        'El tramo indicado no es una tarea: asígnelo con su operativo.',
        { tramoId },
      );
    }
    const dia = await this.datosDelDia(tramo.fecha);
    const conductor = dia.conductores.find((c) => c.id === conductorId);
    if (!conductor) {
      throw new RecursoNoEncontradoError(
        'El conductor indicado no existe o está dado de baja.',
        { conductorId },
      );
    }
    const evaluacion = this.evaluarConductor(
      conductor,
      tramo.vehiculoId,
      {
        tramos: [this.tramoEvaluado(tramo, dia.parametros.inicioJornada)],
        personas: 0,
        esTareaTaller: true,
      },
      new Set([tramoId]),
      tramo.fecha,
      dia,
    );
    if (evaluacion.estado === 'DURO') {
      throw new ReglaNegocioError(
        CODIGOS_ERROR.ASIGNACION_NO_VIABLE,
        `No se puede asignar la tarea a ${conductor.nombreCompleto}: ${evaluacion.motivos
          .filter((m) => m.tipo === 'DURO')
          .map((m) => m.mensaje)
          .join(' ')}`,
        { motivos: evaluacion.motivos },
      );
    }
    await this.repositorio.ejecutarEnTransaccion(async (cliente) => {
      await this.repositorio.asignarTramos(
        [tramoId],
        conductorId,
        tramo.vehiculoId,
        cliente,
      );
      await this.auditoria.registrar(
        {
          entidad: 't_tramo_transporte',
          entidadId: tramoId,
          accion: AccionAuditoria.ACTUALIZAR,
          cambios: [{ campo: 'cond_id', valorNuevo: String(conductorId) }],
          usuario: autor.usuarioId,
          rol: autor.rol,
        },
        cliente,
      );
    });
    return { evaluacion };
  }

  /** Quita el conductor y el vehículo de un tramo (vuelve a «por cubrir»). */
  async quitarTramo(tramoId: number, autor: Autor): Promise<void> {
    const tramo = await this.exigirTramo(tramoId);
    if (tramo.conductorId === null) return;
    await this.repositorio.ejecutarEnTransaccion(async (cliente) => {
      // Una TAREA (taller) conserva su vehículo: es el objeto de la tarea, no una elección.
      await this.repositorio.asignarTramos(
        [tramoId],
        null,
        tramo.tipo === TipoTramo.TAREA ? tramo.vehiculoId : null,
        cliente,
      );
      await this.auditoria.registrar(
        {
          entidad: 't_tramo_transporte',
          entidadId: tramoId,
          accion: AccionAuditoria.ACTUALIZAR,
          operativoId: tramo.operativoId ?? undefined,
          cambios: [
            {
              campo: 'cond_id',
              valorAnterior: String(tramo.conductorId),
              valorNuevo: '',
            },
          ],
          usuario: autor.usuarioId,
          rol: autor.rol,
        },
        cliente,
      );
    });
    if (tramo.operativoId !== null)
      await this.sincronizarOperativos([tramo.operativoId], autor);
  }

  /**
   * Quita conductor y vehículo de TODOS los tramos de un operativo (2026-10-14). Lo usa
   * `PATCH /transporte/operativos/:id/desasignar`, que desde la ocupación por tramos ya no puede
   * limitarse a vaciar el operativo: si quedaran sus tramos asignados, el conductor seguiría
   * ocupado. Una escritura, con su traza por tramo; después se sincroniza el operativo.
   */
  async liberarOperativo(operativoId: number, autor: Autor): Promise<number> {
    const asignados = (
      await this.repositorio.tramosDeOperativos([operativoId])
    ).filter((t) => t.conductorId !== null);
    if (asignados.length > 0) {
      await this.repositorio.ejecutarEnTransaccion(async (cliente) => {
        await this.repositorio.asignarTramos(
          asignados.map((t) => t.id),
          null,
          null,
          cliente,
        );
        for (const tramo of asignados) {
          await this.auditoria.registrar(
            {
              entidad: 't_tramo_transporte',
              entidadId: tramo.id,
              accion: AccionAuditoria.ACTUALIZAR,
              operativoId,
              cambios: [
                {
                  campo: 'cond_id',
                  valorAnterior: String(tramo.conductorId),
                  valorNuevo: '',
                },
                {
                  campo: 'vehi_id',
                  valorAnterior:
                    tramo.vehiculoId === null ? '' : String(tramo.vehiculoId),
                  valorNuevo: '',
                },
              ],
              usuario: autor.usuarioId,
              rol: autor.rol,
            },
            cliente,
          );
        }
      });
    }
    await this.sincronizarOperativos([operativoId], autor);
    return asignados.length;
  }

  /**
   * Vuelve a generar los tramos de un operativo (p. ej. tras cambiar su tipo de transporte). Solo si
   * ninguno está asignado: lo asignado se quita antes, a propósito, para no borrar trabajo de la DAF.
   */
  async regenerarTramos(
    operativoId: number,
    autor: Autor,
  ): Promise<{ generados: number }> {
    const [operativo] = await this.repositorio.operativosPorId([operativoId]);
    if (!operativo) {
      throw new RecursoNoEncontradoError(
        'El operativo indicado no existe o fue retirado.',
        {
          operativoId,
        },
      );
    }
    const existentes = await this.repositorio.tramosDeOperativos([operativoId]);
    if (existentes.some((t) => t.conductorId !== null)) {
      throw new ReglaNegocioError(
        CODIGOS_ERROR.ASIGNACION_NO_VIABLE,
        `El operativo ${operativo.identificador} tiene tramos asignados: quítelos antes de regenerarlos.`,
        { operativoId },
      );
    }
    const parametros = await this.parametros.leer();
    const nuevos = this.planDeOperativo(
      operativo,
      operativo.cuadro.fecha,
      parametros,
      autor,
    );
    await this.repositorio.ejecutarEnTransaccion(async (cliente) => {
      await this.repositorio.borrarTramosLibres(operativoId, cliente);
      await this.repositorio.crearTramos(nuevos, cliente);
      await this.auditoria.registrar(
        {
          entidad: 't_tramo_transporte',
          entidadId: operativoId,
          operativoId,
          accion: AccionAuditoria.CREAR,
          cambios: [
            { campo: 'tramos_regenerados', valorNuevo: String(nuevos.length) },
          ],
          usuario: autor.usuarioId,
          rol: autor.rol,
        },
        cliente,
      );
    });
    return { generados: nuevos.length };
  }

  /** Activa a un conductor LIBRE ese día (horas extra). Idempotente. */
  async activarLibre(
    conductorId: number,
    fecha: Date,
    motivo: string,
    autor: Autor,
  ): Promise<void> {
    const limpio = motivo.trim();
    if (limpio === '') {
      throw new ValidacionError('Indique el motivo de la activación.', {
        conductorId,
      });
    }
    const conductores = await this.repositorio.conductoresActivos();
    if (!conductores.some((c) => c.id === conductorId)) {
      throw new RecursoNoEncontradoError(
        'El conductor indicado no existe o está dado de baja.',
        {
          conductorId,
        },
      );
    }
    await this.repositorio.ejecutarEnTransaccion(async (cliente) => {
      const fila = await this.repositorio.activar(
        conductorId,
        fecha,
        limpio,
        autor.usuarioId,
        cliente,
      );
      await this.auditoria.registrar(
        {
          entidad: 't_activacion_conductor',
          entidadId: fila.id,
          accion: AccionAuditoria.CREAR,
          cambios: [{ campo: 'acco_motivo', valorNuevo: limpio }],
          usuario: autor.usuarioId,
          rol: autor.rol,
        },
        cliente,
      );
    });
  }

  /** Retira la activación. Si ya tiene tramos ese día, no: quedarían en un conductor libre. */
  async desactivarLibre(
    conductorId: number,
    fecha: Date,
    autor: Autor,
  ): Promise<void> {
    const asignados = await this.repositorio.tramosAsignadosDelConductor(
      conductorId,
      fecha,
    );
    if (asignados > 0) {
      throw new ReglaNegocioError(
        CODIGOS_ERROR.ASIGNACION_NO_VIABLE,
        'El conductor ya tiene tramos asignados ese día: quítelos antes de retirar la activación.',
        { conductorId },
      );
    }
    await this.repositorio.ejecutarEnTransaccion(async (cliente) => {
      const quitadas = await this.repositorio.desactivar(
        conductorId,
        fecha,
        cliente,
      );
      if (quitadas > 0) {
        await this.auditoria.registrar(
          {
            entidad: 't_activacion_conductor',
            entidadId: conductorId,
            accion: AccionAuditoria.ELIMINAR,
            usuario: autor.usuarioId,
            rol: autor.rol,
          },
          cliente,
        );
      }
    });
  }

  // ─────────────────────────── Sincronización (regla 10) ───────────────────────────

  /**
   * `operativo.conductorId/vehiculoId` = el PRIMER tramo asignado con conductor y vehículo. Sin
   * ninguno, el operativo vuelve a PENDIENTE (salvo que la DAF lo haya declarado propios medios).
   */
  async sincronizarOperativos(
    operativoIds: readonly number[],
    autor: Autor,
  ): Promise<void> {
    const [operativos, tramos, parametros] = await Promise.all([
      this.repositorio.operativosPorId(operativoIds),
      this.repositorio.tramosDeOperativos(operativoIds),
      this.parametros.leer(),
    ]);
    for (const operativo of operativos) {
      if (operativo.estadoTransporte === EstadoTransporte.PROPIOS_MEDIOS)
        continue;
      const primero = tramos
        .filter(
          (t) =>
            t.operativoId === operativo.id &&
            t.conductorId !== null &&
            t.vehiculoId !== null,
        )
        .sort(
          (a, b) =>
            franjaDe(a.horaInicio, a.horaFin, parametros.inicioJornada).inicio -
            franjaDe(b.horaInicio, b.horaFin, parametros.inicioJornada).inicio,
        )[0];
      if (primero) {
        if (
          operativo.conductorId !== primero.conductorId ||
          operativo.vehiculoId !== primero.vehiculoId ||
          operativo.estadoTransporte !== EstadoTransporte.ASIGNADO
        ) {
          await this.operativos.asignarTransporte(
            operativo.id,
            {
              conductorId: primero.conductorId as number,
              vehiculoId: primero.vehiculoId as number,
            },
            autor,
          );
        }
      } else if (operativo.estadoTransporte === EstadoTransporte.ASIGNADO) {
        await this.operativos.desasignarTransporte(operativo.id, autor);
      }
    }
  }

  // ─────────────────────────── Apoyo ───────────────────────────

  private async asegurarTramos(
    fecha: Date,
    operativoIds: number[],
    autor: Autor,
  ): Promise<void> {
    const [operativos, existentes, parametros] = await Promise.all([
      this.exigirOperativosDe(fecha, operativoIds),
      this.repositorio.tramosDeOperativos(operativoIds),
      this.parametros.leer(),
    ]);
    const conTramos = new Set(existentes.map((t) => t.operativoId));
    const nuevos = operativos
      .filter((o) => !conTramos.has(o.id))
      .flatMap((o) => this.planDeOperativo(o, fecha, parametros, autor));
    if (nuevos.length === 0) return;
    await this.repositorio.ejecutarEnTransaccion((cliente) =>
      this.repositorio.crearTramos(nuevos, cliente),
    );
  }

  private planDeOperativo(
    operativo: OperativoDePlanificacion,
    fecha: Date,
    parametros: ParametrosPlanificacion,
    autor: Autor,
  ): NuevoTramo[] {
    // Lo que la DAF ya declaró «propios medios» tampoco pide transporte.
    if (operativo.estadoTransporte === EstadoTransporte.PROPIOS_MEDIOS)
      return [];
    const zonalId = operativo.zonales[0]?.zonal.id ?? null;
    return planificarTramos(
      {
        horaInicio: operativo.horaInicio,
        horaFin: operativo.horaFin,
        tipoTransporte: operativo.tipoTransporte,
        zonalId,
      },
      parametros.duracionTramo,
    ).map((t) => ({
      operativoId: operativo.id,
      fecha,
      tipo: t.tipo as TipoTramo,
      horaInicio: t.horaInicio,
      horaFin: t.horaFin,
      cruzaMedianoche: t.cruzaMedianoche,
      zonalOrigenId: t.zonalOrigenId,
      zonalDestinoId: t.zonalDestinoId,
      creadoPor: autor.usuarioId,
    }));
  }

  /**
   * Lo que `talento-operativo` necesita saber del bloque para RN-44 y RN-25: si es de patrulla, si
   * es nocturno (`oper_es_nocturno`, que ya decidió la franja al registrar) y qué operativos lleva.
   */
  conduccionDe(
    operativos: readonly Pick<
      OperativoDePlanificacion,
      'id' | 'esNocturno' | 'formulario'
    >[],
  ): BloqueDeConduccion {
    return {
      esPatrulla: operativos.some((o) => o.formulario.esPatrulla),
      esNocturno: operativos.some((o) => o.esNocturno),
      operativoIds: operativos.map((o) => o.id),
    };
  }

  /**
   * RN-44 y RN-25 para un conductor y un bloque, como motivos DUROS de la política de tramos. Los
   * decide `talento-operativo` (`dia.restriccion`); aquí solo se les pone el código de la política.
   */
  restriccionesDe(
    dia: DatosDelDia,
    conductorId: number,
    conduccion: BloqueDeConduccion,
  ): Motivo[] {
    return dia.restriccion(conductorId, conduccion).map((veredicto) => ({
      codigo: codigoDeRestriccion(veredicto.codigo),
      mensaje: veredicto.motivo ?? 'El conductor no puede tomar el bloque.',
    }));
  }

  /** Las cadenas del día (lo usa también el optimizador). */
  bloquesDe(
    operativos: OperativoDePlanificacion[],
    inicioJornada: string,
  ): BloqueTransporte[] {
    return agruparCadenas(
      operativos.map((o) => ({
        id: o.id,
        horaInicio: o.horaInicio,
        horaFin: o.horaFin,
        funcionarioIds: o.personal.map((p) => p.funcionarioId),
      })),
      inicioJornada,
    );
  }

  /** El bloque a evaluar: tramos existentes (los libres, o los indicados) o, si no hay, el plan. */
  private bloqueEvaluado(
    operativos: OperativoDePlanificacion[],
    existentes: TramoCompleto[],
    tramoIds: number[] | undefined,
    parametros: ParametrosPlanificacion,
  ): {
    evaluado: { tramos: TramoEvaluado[]; personas: number };
    idsTramos: number[];
  } {
    const personas = new Set<number>();
    operativos.forEach((o) =>
      o.personal.forEach((p) => personas.add(p.funcionarioId)),
    );

    let tramos: TramoEvaluado[];
    let ids: number[] = [];
    if (existentes.length > 0) {
      const elegidos = tramoIds
        ? existentes.filter((t) => tramoIds.includes(t.id))
        : existentes;
      ids = elegidos.map((t) => t.id);
      tramos = elegidos.map((t) =>
        this.tramoEvaluado(t, parametros.inicioJornada),
      );
    } else {
      tramos = operativos.flatMap((o) =>
        planificarTramos(
          {
            horaInicio: o.horaInicio,
            horaFin: o.horaFin,
            tipoTransporte: o.tipoTransporte,
            zonalId: o.zonales[0]?.zonal.id ?? null,
          },
          parametros.duracionTramo,
        ).map((t) => {
          const zonal = o.zonales[0]?.zonal ?? null;
          const lugar = zonal
            ? { zonalId: zonal.id, sector: zonal.sector }
            : null;
          return {
            franja: franjaDe(t.horaInicio, t.horaFin, parametros.inicioJornada),
            origen: lugar,
            destino: lugar,
            etiqueta: `${o.identificador} (${NOMBRE_TIPO[t.tipo as TipoTramo]})`,
          };
        }),
      );
    }
    return { evaluado: { tramos, personas: personas.size }, idsTramos: ids };
  }

  /**
   * Si un conductor (con su vehículo) puede tomar un bloque: la política de tramos con RN-44/RN-25
   * y, aparte, RN-DAF-01 (la misma placa con OTRO conductor en una franja que se cruza). La usan
   * `asignarBloque` y la herencia del adicional, para que las dos apliquen las mismas reglas.
   */
  private viabilidad(
    conductor: DatosDelDia['conductores'][number],
    vehiculoId: number | null,
    bloque: {
      tramos: TramoEvaluado[];
      personas: number;
      conduccion: BloqueDeConduccion;
    },
    excluir: Set<number>,
    fecha: Date,
    dia: DatosDelDia,
  ): { evaluacion: EvaluacionConductor; choque: TramoCompleto | undefined } {
    const evaluacion = this.evaluarConductor(
      conductor,
      vehiculoId,
      bloque,
      excluir,
      fecha,
      dia,
    );
    const choque =
      vehiculoId === null
        ? undefined
        : dia.tramosHoy.find(
            (t) =>
              !excluir.has(t.id) &&
              t.vehiculoId === vehiculoId &&
              t.conductorId !== conductor.id &&
              bloque.tramos.some((b) =>
                seSolapan(
                  b.franja,
                  franjaDe(
                    t.horaInicio,
                    t.horaFin,
                    dia.parametros.inicioJornada,
                  ),
                ),
              ),
          );
    return { evaluacion, choque };
  }

  /**
   * La placa que se PROPONE a un conductor en la lista de candidatos: la que ya usa ese día (su
   * primer tramo con vehículo, sin contar `excluir`) o, si no, su habitual. Solo una placa ACTIVA
   * del día; si no hay ninguna, `null` (se le propone sin vehículo).
   *
   * Es una sugerencia, no una regla (PV-33): `evaluarConductor` ya no la deduce por su cuenta.
   */
  vehiculoPropuesto(
    conductor: DatosDelDia['conductores'][number],
    excluir: Set<number>,
    dia: DatosDelDia,
  ): number | null {
    const activo = (id: number | null | undefined): id is number =>
      id !== null && id !== undefined && dia.vehiculos.some((v) => v.id === id);
    const deHoy = dia.tramosHoy.find(
      (t) =>
        t.conductorId === conductor.id &&
        !excluir.has(t.id) &&
        t.vehiculoId !== null,
    )?.vehiculoId;
    if (activo(deHoy)) return deHoy;
    return activo(conductor.vehiculoHabitualId)
      ? conductor.vehiculoHabitualId
      : null;
  }

  /**
   * Evalúa a un conductor con EXACTAMENTE ese vehículo (2026-10-15). `null` es «sin vehículo»: no
   * se aplican taller, asientos ni arranque lejos, porque el tramo se guardará sin placa. Antes,
   * con `null`, se evaluaba contra la placa del día o la habitual —que no se guardaba— y daba
   * bloqueos y avisos falsos. Quien quiera proponer una placa la pide a `vehiculoPropuesto`.
   */
  evaluarConductor(
    conductor: DatosDelDia['conductores'][number],
    vehiculoId: number | null,
    bloque: {
      tramos: TramoEvaluado[];
      personas: number;
      esTareaTaller?: boolean;
      /** Qué operativos lleva el bloque (RN-44/RN-25). Ausente = una TAREA: sin restricción. */
      conduccion?: BloqueDeConduccion;
    },
    excluir: Set<number>,
    fecha: Date,
    dia: DatosDelDia,
  ): EvaluacionConductor {
    const restricciones = bloque.conduccion
      ? this.restriccionesDe(dia, conductor.id, bloque.conduccion)
      : [];
    const suyosHoy = dia.tramosHoy.filter(
      (t) => t.conductorId === conductor.id && !excluir.has(t.id),
    );
    const vehiculoFila =
      vehiculoId !== null
        ? dia.vehiculos.find((v) => v.id === vehiculoId)
        : undefined;
    const vehiculo: VehiculoEvaluado | null = vehiculoFila
      ? {
          id: vehiculoFila.id,
          asientos: vehiculoFila.asientos,
          enTaller: dia.enTaller.has(vehiculoFila.id),
          amaneceEn: dia.amaneceEn.get(vehiculoFila.id) ?? null,
        }
      : null;
    const turno = dia.turnos.get(conductor.id) ?? null;
    const evaluado: ConductorEvaluado = {
      id: conductor.id,
      nombre: conductor.nombreCompleto,
      tipoContrato:
        (conductor.tipoContrato as ConductorEvaluado['tipoContrato']) ?? null,
      turno,
      activado: dia.activados.has(conductor.id),
      ausente: dia.ausentes.has(conductor.id),
      ultimoFinAyer: this.ultimoFinAyer(conductor.id, dia),
    };
    const ventanaTurno =
      turno === 'DIA' || turno === 'NOCHE' || turno === 'ECU_NOCHE'
        ? dia.parametros.ventanasTurno[turno]
        : null;

    const resultado = evaluar(
      evaluado,
      vehiculo,
      {
        tramos: bloque.tramos,
        personas: bloque.personas,
        esTareaTaller: bloque.esTareaTaller,
        restricciones,
      },
      suyosHoy.map((t) => this.tramoEvaluado(t, dia.parametros.inicioJornada)),
      {
        esFinDeSemana: [0, 6].includes(fecha.getUTCDay()),
        ventanaNombramiento: dia.parametros.ventanaNombramiento,
        ventanaTurno,
      },
      dia.asignacion,
    );
    // G2 (2026-10-15): sin placa se asigna igual, pero se dice. Una TAREA siempre lleva la suya.
    const sinVehiculo = vehiculoId === null && !bloque.esTareaTaller;
    const avisos = sinVehiculo
      ? [...resultado.avisos, AVISO_SIN_VEHICULO]
      : resultado.avisos;
    return {
      conductorId: conductor.id,
      nombre: conductor.nombreCompleto,
      estado:
        resultado.estado === 'OK' && sinVehiculo ? 'AVISO' : resultado.estado,
      motivos: [
        ...resultado.duros.map((m) => ({ ...m, tipo: 'DURO' as const })),
        ...avisos.map((m) => ({ ...m, tipo: 'AVISO' as const })),
      ],
      costo: resultado.costo + (sinVehiculo ? dia.asignacion.costoAviso : 0),
      vehiculoId,
    };
  }

  ultimoFinAyer(conductorId: number, dia: DatosDelDia): number | null {
    const suyos = dia.tramosAyer.filter((t) => t.conductorId === conductorId);
    if (suyos.length === 0) return null;
    const fin = Math.max(
      ...suyos.map(
        (t) =>
          franjaDe(t.horaInicio, t.horaFin, dia.parametros.inicioJornada).fin,
      ),
    );
    return finDeAyerEnHoy(fin);
  }

  tramoEvaluado(t: TramoCompleto, inicioJornada: string): TramoEvaluado {
    const origen = t.zonalOrigen
      ? { zonalId: t.zonalOrigen.id, sector: t.zonalOrigen.sector }
      : null;
    const destino = t.zonalDestino
      ? { zonalId: t.zonalDestino.id, sector: t.zonalDestino.sector }
      : origen;
    return {
      franja: franjaDe(t.horaInicio, t.horaFin, inicioJornada),
      origen,
      destino,
      etiqueta: t.operativo
        ? `${t.operativo.identificador} (${NOMBRE_TIPO[t.tipo]})`
        : (t.descripcion ?? 'tarea'),
    };
  }

  private tramoDto(t: TramoCompleto) {
    return {
      id: t.id,
      operativoId: t.operativoId,
      identificador: t.operativo?.identificador ?? null,
      departamento: nombreDeUnidad(t.operativo?.creadoPorRol),
      departamentoCodigo: t.operativo?.creadoPorRol ?? null,
      tipo: t.tipo,
      horaInicio: t.horaInicio,
      horaFin: t.horaFin,
      cruzaMedianoche: t.cruzaMedianoche,
      conductorId: t.conductorId,
      conductor: t.conductor?.nombreCompleto ?? null,
      vehiculoId: t.vehiculoId,
      placa: t.vehiculo?.placa ?? null,
      zonalOrigen: t.zonalOrigen,
      zonalDestino: t.zonalDestino,
      compartidoConTramoId: t.compartidoConTramoId,
      descripcion: t.descripcion,
      /** La cita de taller que originó esta TAREA (Fase 5), o null. */
      mantenimientoId: t.mantenimientoId,
    };
  }

  async datosDelDia(fecha: Date): Promise<DatosDelDia> {
    const ayer = new Date(fecha.getTime() - MINUTOS_DIA * 60_000);
    const [
      parametros,
      traslados,
      conductores,
      vehiculos,
      tramosHoy,
      tramosAyer,
      turnos,
      activaciones,
      ausentes,
      enTaller,
      destinosAyer,
    ] = await Promise.all([
      this.parametros.leer(),
      this.repositorio.traslados(),
      this.repositorio.conductoresActivos(),
      this.repositorio.vehiculosActivos(),
      this.repositorio.tramosDeFecha(fecha),
      this.repositorio.tramosAsignadosEnFechas([ayer]),
      // Solo un mes PUBLICADO alimenta la asignación (2026-10-07): en borrador no hay turno.
      this.repositorio.turnosPublicadosEnRango(fecha, fecha),
      this.repositorio.activacionesDe(fecha),
      this.repositorio.conductoresAusentes(fecha),
      this.repositorio.vehiculosEnTaller(fecha),
      this.repositorio.destinosDe(ayer),
    ]);

    const restriccion = await this.elegibilidad.evaluadorDeConduccion(
      conductores.map((c) => c.id),
      fecha,
    );

    const tabla = new Map<string, number>();
    for (const t of traslados)
      tabla.set(claveTraslado(t.zonalOrigenId, t.zonalDestinoId), t.minutos);

    // Dónde amanece cada vehículo = dónde quedó ayer (guarda final). En el domicilio: el sector del
    // conductor que se lo llevó (su habitual), que es lo único que se sabe del lugar.
    const amaneceEn = new Map<number, Lugar>();
    const llevadoPor = new Map<number, number>();
    for (const destino of destinosAyer) {
      if (destino.ubicacion?.zonal) {
        amaneceEn.set(destino.vehiculoId, {
          zonalId: destino.ubicacion.zonal.id,
          sector: destino.ubicacion.zonal.sector,
        });
      } else if (destino.ubicacion && !destino.domicilio) {
        // Garaje sin zonal («Matriz», 2026-10-06): lugar conocido sin sector → regla de otro sector.
        amaneceEn.set(destino.vehiculoId, {
          zonalId: null,
          sector: null,
          sinSector: true,
        });
      } else if (destino.domicilio) {
        // Quién se lo llevó: el registrado en la guarda (Fase 5) o, si no, su habitual.
        const conductor =
          conductores.find((c) => c.id === destino.conductorId) ??
          conductores.find((c) => c.vehiculoHabitualId === destino.vehiculoId);
        if (conductor) llevadoPor.set(destino.vehiculoId, conductor.id);
        if (conductor?.sector)
          amaneceEn.set(destino.vehiculoId, {
            zonalId: null,
            sector: conductor.sector,
          });
      }
    }

    return {
      parametros,
      asignacion: { ...parametros.asignacion, tablaTraslados: tabla },
      conductores,
      vehiculos,
      tramosHoy,
      tramosAyer,
      turnos: new Map(turnos.map((t) => [t.conductorId, t.turno])),
      activados: new Set(activaciones.map((a) => a.conductorId)),
      ausentes,
      enTaller,
      amaneceEn,
      llevadoPor,
      restriccion,
    };
  }

  private async exigirOperativosDe(
    fecha: Date,
    operativoIds: number[],
  ): Promise<OperativoDePlanificacion[]> {
    const operativos = await this.repositorio.operativosPorId(operativoIds);
    const claveFecha = fecha.toISOString().slice(0, 10);
    const validos = operativos.filter(
      (o) => o.cuadro.fecha.toISOString().slice(0, 10) === claveFecha,
    );
    if (validos.length !== new Set(operativoIds).size) {
      throw new RecursoNoEncontradoError(
        'Alguno de los operativos indicados no existe, fue retirado o no es de esa jornada.',
        { operativoIds },
      );
    }
    return validos;
  }

  private async exigirTramo(id: number): Promise<TramoCompleto> {
    const tramo = await this.repositorio.buscarTramo(id);
    if (!tramo) {
      throw new RecursoNoEncontradoError('El tramo indicado no existe.', {
        tramoId: id,
      });
    }
    return tramo;
  }
}

const ORDEN_ESTADO: Record<Evaluacion['estado'], number> = {
  OK: 0,
  AVISO: 1,
  DURO: 2,
};
