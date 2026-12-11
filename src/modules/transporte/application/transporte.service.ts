/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Asignación de transporte
 * Archivo: transporte.service.ts
 * Responsabilidad: Asignar conductor y vehículo, o declarar propios medios.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-08-06
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 * ES EL SUBMÓDULO MÁS ACOTADO DEL SISTEMA, Y ESA ES SU FUNCIÓN.
 *
 * La DAF escribe **dos campos** de los nueve formularios. La restricción se sostiene en
 * cuatro niveles independientes, para que ninguno sea el único punto de defensa:
 *
 *   1. **Ruta.** Endpoints propios bajo `/transporte`, con `@Roles(DAF)`.
 *   2. **Contrato.** `ActualizarTransporteDto` tiene exactamente dos propiedades.
 *   3. **Validación.** `forbidNonWhitelisted` rechaza cualquier campo adicional.
 *   4. **Servicio.** La escritura pasa por `OperativosService.asignarTransporte()`, cuya
 *      firma **no puede expresar** otra columna.
 *
 * El cuarto nivel es el que sobrevive a un descuido en los tres anteriores: aunque
 * alguien añadiera un campo al DTO y relajara la validación, no habría por dónde
 * escribirlo.
 * ═══════════════════════════════════════════════════════════════════════════════
 *
 * NO CONTIENE REGLAS DE DESCANSO. Las del conductor son POL-02 y viven en
 * `talento-operativo`, igual que las del personal: aquí se pregunta y se traslada el
 * veredicto (regla 1 de CLAUDE.md). Lo que sí decide este submódulo es la política de
 * vehículo del formulario, que es suya.
 */

import { Injectable } from '@nestjs/common';
import {
  EstadoTransporte,
  PoliticaVehiculo,
  TipoNotificacion,
  type Conductor,
  type Vehiculo,
} from '@prisma/client';

import { CODIGOS_ERROR } from '../../../common/errors/codigos-error';
import {
  RecursoNoEncontradoError,
  ReglaNegocioError,
  ValidacionError,
} from '../../../common/errors/errores-dominio';
import { LoggerService } from '../../../common/logger/logger.service';
import { NotificacionesService } from '../../campana/application/notificaciones.service';
import { CuadroDiarioService } from '../../cuadro-diario/application/cuadro-diario.service';
import {
  OperativosService,
  type Autor,
} from '../../operativos/application/operativos.service';
import type { OperativoCompleto } from '../../operativos/infrastructure/operativos.repository';
import { ElegibilidadService } from '../../talento-operativo/application/elegibilidad.service';
import type { NivelFatiga } from '../../talento-operativo/application/politicas/indice-fatiga.policy';
import {
  FlotaRepository,
  type ConductorConVehiculo,
} from '../infrastructure/flota.repository';
import { PlanificacionTransporteService } from './planificacion-transporte.service';

/**
 * Resultado de una asignación, con lo que la respuesta necesita nombrar.
 *
 * El conductor y el vehículo se devuelven **ya cargados** en lugar de incorporarlos a la
 * carga anticipada de `OperativoCompleto`: esa carga la comparten todas las consultas de
 * operativos, y añadirle dos relaciones más costaría dos `JOIN` en cada listado de la
 * jornada para un dato que solo esta pantalla usa.
 */
export interface ResultadoTransporte {
  operativo: OperativoCompleto;
  conductor: Conductor | null;
  vehiculo: Vehiculo | null;
}

/**
 * Vehículo de la flota tal como lo ve la DAF ese día. PV-33.
 *
 * `utilizable` en falso NO significa «no mostrar»: significa mostrarlo inhabilitado, con
 * `motivo` escrito en palabras junto a la placa.
 */
export interface VehiculoDeLaFlota {
  id: number;
  placa: string;
  descripcion: string | null;
  utilizable: boolean;
  motivo: string | null;
}

/** Conductor ofrecido a la DAF, con la placa que se propone. Caso 9 del plan. */
export interface ConductorDisponible {
  id: number;
  nombreCompleto: string;
  licenciaTipo: string | null;
  /** RN-45 y caso 9: la placa se propone desde el vehículo habitual. */
  vehiculoHabitual: { id: number; placa: string } | null;
  /**
   * Semáforo de carga del conductor (FRMS / ISO 39001+45001, 2026-09-24). ADVISORY: da
   * visibilidad de cuánto lleva ese día/período para repartir de forma pareja; NO bloquea (la
   * restricción de descanso la comprueba la asignación por tramos). Lo calcula
   * `talento-operativo` y aquí solo se adjunta. Ausente si no se pudo calcular.
   */
  nivelCarga?: NivelFatiga;
}

@Injectable()
export class TransporteService {
  constructor(
    private readonly flota: FlotaRepository,
    private readonly operativos: OperativosService,
    private readonly elegibilidad: ElegibilidadService,
    private readonly cuadros: CuadroDiarioService,
    private readonly logger: LoggerService,
    private readonly planificacion: PlanificacionTransporteService,
    private readonly notificaciones: NotificacionesService,
  ) {}

  // ─────────────────────────── Consulta ───────────────────────────

  /**
   * Los operativos de la jornada que esperan asignación logística.
   *
   * Con `incluirResueltos` llegan también los ya asignados y los de propios medios: es la
   * bandeja de CORRECCIÓN, y sin ella la DAF no tenía forma de deshacer un error desde la
   * aplicación.
   */
  async consultarPendientes(
    fecha: Date,
    incluirResueltos = false,
  ): Promise<OperativoCompleto[]> {
    return this.operativos.consultarPendientesDeTransporte(
      fecha,
      !incluirResueltos,
    );
  }

  /**
   * RN-45. Conductores que se pueden ofrecer ese día.
   *
   * El desplegable **excluye a quienes están ausentes**, y esa exclusión se hace aquí y
   * no en el navegador: si la lista llegara completa, bastaría con no filtrarla para
   * asignar a alguien de vacaciones. El servidor no ofrece lo que después rechazaría.
   *
   * La comprobación completa —patrulla consecutiva, solapamiento, jornada— sigue estando
   * al asignar: depende del operativo concreto y no de la fecha.
   */
  async conductoresDisponibles(fecha: Date): Promise<ConductorDisponible[]> {
    const [conductores, ausentes] = await Promise.all([
      this.flota.listarConductores(),
      this.flota.conductoresAusentes(fecha),
    ]);

    const disponibles = conductores.filter(
      (conductor) => !ausentes.has(conductor.id),
    );

    // Semáforo de carga (advisory) por lote. La fatiga la calcula `talento-operativo` (regla 1);
    // aquí solo se adjunta el nivel. No filtra ni ordena: un conductor con carga alta sigue
    // ofreciéndose, y la DAF decide.
    const cargas = await this.elegibilidad.calcularCargasConductores(
      disponibles.map((conductor) => conductor.id),
      fecha,
    );

    return disponibles.map((conductor) => ({
      ...comoConductorDisponible(conductor),
      nivelCarga: cargas.get(conductor.id)?.nivelFatiga,
    }));
  }

  /**
   * ═══════════════════════════════════════════════════════════════════════════════
   * PV-33 · 2026-08-31. LA DAF PASA A VER LA FLOTA ENTERA.
   *
   * Hasta hoy las placas que podía elegir salían de `conductoresDisponibles`: cada
   * conductor viajaba con su **vehículo habitual** y la pantalla componía el desplegable
   * a partir de ahí. La consecuencia era que **un vehículo sin conductor habitual era
   * inasignable**, aunque estuviera libre y en perfecto estado, y nadie lo veía: la placa
   * sencillamente no existía en la pantalla.
   *
   * SE DEVUELVEN TAMBIÉN LAS NO UTILIZABLES, y es lo contrario de lo que hace
   * `conductoresDisponibles`. La asimetría es deliberada:
   *
   *   · Un conductor ausente se excluye porque el desplegable de conductores es largo y
   *     la ausencia es del todo ajena a la decisión de la DAF.
   *   · Una placa en taller **sí le interesa**: es la que esperaba usar, y saber que está
   *     en el taller hasta el jueves es justamente lo que le permite planificar.
   *
   * Es el criterio que el proyecto ya aplica al personal: «quien no puede ser convocado se
   * muestra, no se oculta, deshabilitado y con su motivo en palabras» (regla 14 del
   * frontend). Ocultarlo produce la misma sorpresa que produjo `ficha: null` en P-07.
   * ═══════════════════════════════════════════════════════════════════════════════
   */
  async vehiculosDeLaFlota(fecha: Date): Promise<VehiculoDeLaFlota[]> {
    const [vehiculos, ausencias] = await Promise.all([
      this.flota.listarVehiculos(),
      this.flota.ausenciasDeVehiculos(fecha),
    ]);

    return vehiculos.map((vehiculo) => {
      const ausencia = ausencias.get(vehiculo.id);

      return {
        id: vehiculo.id,
        placa: vehiculo.placa,
        descripcion: vehiculo.descripcion,
        utilizable: !ausencia,
        // Se redacta aquí y no en la pantalla: es el mismo texto que devolvería el
        // rechazo al asignar, y dos redacciones del mismo hecho acaban divergiendo.
        // El taller se nombra cuando consta: «en mantenimiento» dice que no está, y
        // «en AMBACAR» dice además dónde preguntar cuándo vuelve.
        motivo: ausencia
          ? `En ${ausencia.estado.toLowerCase().replace('_', ' ')}${
              ausencia.taller ? ` (${ausencia.taller})` : ''
            } hasta el ${ausencia.hasta.toISOString().slice(0, 10)}.`
          : null,
      };
    });
  }

  // ─────────────────────────── Asignación ───────────────────────────

  /**
   * RN-40. La DAF completa conductor y vehículo.
   *
   * Orden de las comprobaciones, cada una en su sitio:
   *
   *   1. El operativo existe y la jornada admite escritura (RN-58).
   *   2. **INV-13**: el formulario habilita vehículo. Es de este submódulo.
   *   3. Conductor y vehículo existen, están activos y el vehículo no está en taller.
   *   4. La asignación POR TRAMOS (2026-10-14): todos los tramos del operativo pasan a ese
   *      conductor y vehículo con las MISMAS reglas que «Planificar el día» —solapamiento y
   *      traslado por tramo, jornada, turno, asientos, la placa ocupada (RN-DAF-01) y el descanso
   *      que decide `talento-operativo` (RN-44, RN-25)—. Hay una sola fuente de ocupación: un
   *      «dejar y retirar» ocupa al conductor en sus dos tramos, no en todo el operativo.
   *
   * El contrato no cambia (regla 3): siguen siendo exactamente dos campos.
   */
  async asignar(
    operativoId: number,
    datos: { conductorId: number; vehiculoId: number },
    autor: Autor,
  ): Promise<ResultadoTransporte> {
    const operativo = await this.exigirOperativo(operativoId, autor);
    await this.cuadros.exigirEscritura(operativo.cuadro.fecha);

    this.exigirVehiculoHabilitado(operativo);

    const conductor = await this.exigirConductor(datos.conductorId);
    const vehiculo = await this.exigirVehiculoUtilizable(
      datos.vehiculoId,
      operativo.cuadro.fecha,
    );

    await this.planificacion.asignarBloque(
      {
        fecha: operativo.cuadro.fecha,
        operativoIds: [operativoId],
        conductorId: conductor.id,
        vehiculoId: vehiculo.id,
      },
      autor,
    );
    const actualizado = await this.operativos.obtener(operativoId, autor);

    // Evento `TransporteAsignado`, después de confirmar.
    this.logger.log('Transporte asignado', {
      identificador: operativo.identificador,
      conductorId: conductor.id,
      vehiculoId: datos.vehiculoId,
    });

    return { operativo: actualizado, conductor, vehiculo };
  }

  /**
   * RN-41. El operativo se cubre por propios medios.
   *
   * **No es lo mismo que dejarlo pendiente**: es una decisión de la DAF, y por eso
   * retira las alertas de conductor y placa. `ck_operativo_transporte` garantiza en la
   * base que este estado no conserve conductor ni vehículo.
   */
  async declararPropiosMedios(
    operativoId: number,
    autor: Autor,
  ): Promise<ResultadoTransporte> {
    const operativo = await this.exigirOperativo(operativoId, autor);
    await this.cuadros.exigirEscritura(operativo.cuadro.fecha);
    await this.cuadros.exigirTransporteHabilitado(operativo.cuadro.fecha);

    // Declararlo dos veces no es un error: el resultado es el mismo y rechazarlo
    // obligaría a la pantalla a comprobar el estado antes de cada clic.

    // RN-43. Un operativo con condicionante nocturno y horario en la franja EXIGE
    // conductor: declararlo por propios medios lo dejaría sin transporte la noche en que
    // más falta hace, y además impediría cerrar la jornada (INV-11).
    if (operativo.formulario.condicionanteNoct && operativo.esNocturno) {
      throw new ReglaNegocioError(
        CODIGOS_ERROR.CONDICIONANTE_NOCTURNO,
        `El operativo ${operativo.identificador} tiene horario nocturno y requiere conductor asignado obligatoriamente. No se puede declarar por propios medios.`,
        { operativoId },
      );
    }

    const actualizado = await this.operativos.asignarTransporte(
      operativoId,
      null,
      autor,
    );
    // Registro por zonas del 8 (2026-10-28): la decisión vale para todo el registro.
    for (const otroId of await this.operativos.otrosDelRegistroPorZonas(
      operativoId,
    )) {
      await this.operativos.asignarTransporte(otroId, null, autor);
    }

    // Evento `OperativoDeclaradoPropiosMedios`, después de confirmar.
    this.logger.log('Operativo declarado por propios medios', {
      identificador: operativo.identificador,
    });

    return { operativo: actualizado, conductor: null, vehiculo: null };
  }

  /**
   * Deshace la decisión y devuelve el operativo a `PENDIENTE`. 2026-08-31.
   *
   * CIERRA UN HUECO QUE OBLIGABA A ENTRAR EN LA BASE. La bandeja solo listaba operativos
   * pendientes y no existía ninguna transición de salida: una vez asignado o declarado
   * por propios medios, corregirse exigía un `UPDATE` a mano. Es el problema P-07 del
   * análisis funcional del 2026-08-28.
   *
   * SIRVE A LOS DOS ESTADOS, y por eso no se llama «desasignar conductor»: revierte tanto
   * `ASIGNADO` como `PROPIOS_MEDIOS`, que son las dos decisiones que la DAF puede tomar y
   * por tanto las dos que puede equivocar.
   *
   * NO COMPRUEBA EL CONDICIONANTE NOCTURNO, al revés que `declararPropiosMedios`. Volver
   * a `PENDIENTE` no deja al operativo sin transporte: lo deja **pendiente de resolver**,
   * que es exactamente el estado en el que nació y en el que las alertas vuelven a
   * exigir que alguien lo atienda. Bloquearlo aquí dejaría un operativo nocturno mal
   * asignado sin ninguna salida por la aplicación, que es el defecto que esto corrige.
   */
  async desasignar(
    operativoId: number,
    autor: Autor,
  ): Promise<ResultadoTransporte> {
    const operativo = await this.exigirOperativo(operativoId, autor);
    await this.cuadros.exigirEscritura(operativo.cuadro.fecha);
    await this.cuadros.exigirTransporteHabilitado(operativo.cuadro.fecha);

    // Deshacer lo que ya está pendiente no es un error: el resultado es el mismo, y
    // rechazarlo obligaría a la pantalla a comprobar el estado antes de cada clic. Mismo
    // criterio que `declararPropiosMedios`.

    // Desde la ocupación por tramos (2026-10-14) se vacían también sus TRAMOS: si quedaran
    // asignados, el conductor seguiría ocupado aunque el operativo dijera «pendiente».
    // `liberarOperativo` sincroniza el operativo al terminar; lo de propios medios no tiene
    // tramos y vuelve a pendiente por la vía de siempre.
    const actualizado =
      operativo.estadoTransporte === EstadoTransporte.PROPIOS_MEDIOS
        ? await this.operativos.desasignarTransporte(operativoId, autor)
        : await this.planificacion
            .liberarOperativo(operativoId, autor)
            .then(() => this.operativos.obtener(operativoId, autor));
    // Registro por zonas (2026-10-28): «propios medios» se deshace en todo el registro. Lo asignado
    // ya lo libera `liberarOperativo`, que sincroniza a todos sus identificadores.
    if (operativo.estadoTransporte === EstadoTransporte.PROPIOS_MEDIOS) {
      for (const otroId of await this.operativos.otrosDelRegistroPorZonas(
        operativoId,
      )) {
        await this.operativos.desasignarTransporte(otroId, autor);
      }
    }

    // Evento `TransporteDesasignado`, después de confirmar.
    this.logger.log('Transporte desasignado', {
      identificador: operativo.identificador,
      estadoAnterior: operativo.estadoTransporte,
    });

    return { operativo: actualizado, conductor: null, vehiculo: null };
  }

  /**
   * «SIN CUBRIR» (2026-12-11, plan `PLAN-flujo-jornada-secuencial.md`, fase 3). La DAF no puede
   * cubrir el transporte y lo deja dicho con un motivo: el operativo deja de bloquear la firma de la
   * Matriz y quien lo registró recibe un aviso que le pide revisarlo. Con la jornada aprobada (el
   * mismo candado que asignar) y el cuadro abierto.
   */
  async marcarSinCubrir(
    operativoId: number,
    motivo: string,
    autor: Autor,
  ): Promise<{ identificadores: string[]; motivo: string }> {
    const texto = motivo.trim();
    if (texto === '') {
      throw new ValidacionError(
        'Indique por qué no se puede cubrir el transporte.',
        { operativoId },
      );
    }
    const operativo = await this.exigirParaSinCubrir(operativoId, autor);
    const { identificadores } = await this.operativos.marcarSinCubrir(
      operativoId,
      texto,
      autor,
    );
    await this.notificaciones.notificar([operativo.creadoPor], {
      texto: `La DAF no pudo cubrir el transporte de ${compactar(identificadores)}`,
      detalle: `Jornada ${fechaCorta(operativo.cuadro.fecha)} · «${texto}»`,
      tipo: TipoNotificacion.SIN_TRANSPORTE,
      enlace: `/cuadro/mis-operativos?fecha=${aIso(operativo.cuadro.fecha)}`,
      clave: claveSinTransporte(operativo),
      excluir: autor.usuarioId,
      requiereAccionPara: [operativo.creadoPor],
      departamento: operativo.creadoPorRol,
    });
    return { identificadores, motivo: texto };
  }

  /** Quita la marca «Sin cubrir» y resuelve el aviso a quien registró. */
  async quitarSinCubrir(
    operativoId: number,
    autor: Autor,
  ): Promise<{ identificadores: string[] }> {
    const operativo = await this.exigirParaSinCubrir(operativoId, autor);
    const { identificadores } = await this.operativos.marcarSinCubrir(
      operativoId,
      null,
      autor,
    );
    await this.notificaciones.resolver(claveSinTransporte(operativo), [
      TipoNotificacion.SIN_TRANSPORTE,
    ]);
    return { identificadores };
  }

  private async exigirParaSinCubrir(
    operativoId: number,
    autor: Autor,
  ): Promise<OperativoCompleto> {
    const operativo = await this.exigirOperativo(operativoId, autor);
    await this.cuadros.exigirEscritura(operativo.cuadro.fecha);
    await this.cuadros.exigirTransporteHabilitado(operativo.cuadro.fecha);
    return operativo;
  }

  // ─────────────────────────── Apoyo ───────────────────────────

  /**
   * El operativo, visto por quien pregunta.
   *
   * `OperativosService.obtener` ya resuelve la visibilidad y por eso se reutiliza: la DAF
   * ve la jornada completa —asigna transporte en los nueve formularios (PER-02, M-14)—,
   * y si algún día otro rol llegara aquí, la misma comprobación lo detendría.
   */
  private async exigirOperativo(
    id: number,
    autor: Autor,
  ): Promise<OperativoCompleto> {
    return this.operativos.obtener(id, autor);
  }

  /**
   * INV-13, RN-41 y RN-42. El formulario tiene que habilitar vehículo.
   *
   * Los formularios 1 y 3 operan por propios medios y el 9 no habilita conductor ni
   * placa. Asignarles transporte contradiría el instrumento aprobado, y el operativo
   * quedaría con un conductor que su propio formulario dice que no existe.
   */
  private exigirVehiculoHabilitado(operativo: OperativoCompleto): void {
    if (operativo.formulario.politicaVehiculo !== PoliticaVehiculo.NO_APLICA) {
      return;
    }

    throw new ReglaNegocioError(
      CODIGOS_ERROR.CAMPOS_NO_PERMITIDOS,
      `El formulario ${operativo.formulario.nombre} opera por propios medios y no habilita conductor ni vehículo.`,
      { operativoId: operativo.id },
    );
  }

  private async exigirConductor(id: number): Promise<ConductorConVehiculo> {
    const conductor = await this.flota.buscarConductor(id);

    if (!conductor) {
      throw new RecursoNoEncontradoError(
        'El conductor seleccionado no existe.',
        { conductorId: id },
      );
    }

    if (!conductor.activo) {
      throw new ReglaNegocioError(
        CODIGOS_ERROR.PERSONA_NO_DISPONIBLE,
        `${conductor.nombreCompleto} está dado de baja en el catálogo de conductores.`,
        { conductorId: id },
      );
    }

    return conductor;
  }

  /**
   * El vehículo existe, está activo y no está en taller.
   *
   * QUE NO ESTÉ YA OCUPADO (RN-DAF-01) ya no se mira aquí desde el 2026-10-14: lo comprueba la
   * asignación por tramos, tramo a tramo, contra los tramos de la placa con otro conductor. Mirarlo
   * con el horario entero del operativo daba por ocupada la placa en el intervalo libre de un
   * «dejar y retirar».
   */
  private async exigirVehiculoUtilizable(
    id: number,
    fecha: Date,
  ): Promise<Vehiculo> {
    const vehiculo = await this.flota.buscarVehiculo(id);

    if (!vehiculo) {
      throw new RecursoNoEncontradoError(
        'El vehículo seleccionado no existe.',
        {
          vehiculoId: id,
        },
      );
    }

    if (!vehiculo.activo) {
      throw new ReglaNegocioError(
        CODIGOS_ERROR.PERSONA_NO_DISPONIBLE,
        `El vehículo de placa ${vehiculo.placa} está dado de baja.`,
        { vehiculoId: id },
      );
    }

    const ausencia = await this.flota.ausenciaDeVehiculo(id, fecha);

    if (ausencia) {
      throw new ReglaNegocioError(
        CODIGOS_ERROR.PERSONA_NO_DISPONIBLE,
        `El vehículo de placa ${vehiculo.placa} registra ${ausencia.estado.toLowerCase().replace('_', ' ')} hasta el ${ausencia.hasta.toISOString().slice(0, 10)}.`,
        { vehiculoId: id },
      );
    }

    return vehiculo;
  }
}

function comoConductorDisponible(
  conductor: ConductorConVehiculo,
): ConductorDisponible {
  return {
    id: conductor.id,
    nombreCompleto: conductor.nombreCompleto,
    licenciaTipo: conductor.licenciaTipo,
    vehiculoHabitual: conductor.vehiculoHabitual
      ? {
          id: conductor.vehiculoHabitual.id,
          placa: conductor.vehiculoHabitual.placa,
        }
      : null,
  };
}

const aIso = (fecha: Date): string => fecha.toISOString().slice(0, 10);

/** «09/12». */
const fechaCorta = (fecha: Date): string => {
  const [, mes, dia] = aIso(fecha).split('-');
  return `${dia}/${mes}`;
};

/** «OCPMO-001-09-DIC-2026» o «IGECU-001-09-DIC-2026 y 2 más». */
const compactar = (identificadores: readonly string[]): string =>
  identificadores.length <= 1
    ? (identificadores[0] ?? '')
    : `${identificadores[0]} y ${identificadores.length - 1} más`;

/** Una clave por registro: marcar otra vez deja obsoleto el aviso anterior. */
const claveSinTransporte = (operativo: OperativoCompleto): string =>
  `sin-transporte:${aIso(operativo.cuadro.fecha)}:${operativo.grupoRegistro}`;
