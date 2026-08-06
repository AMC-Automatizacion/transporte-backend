/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Asignación de transporte
 * Archivo: transporte.service.ts
 * Responsabilidad: Asignar conductor y vehículo, o declarar propios medios.
 * Desarrollador: Steven Matute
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
  PoliticaVehiculo,
  type Conductor,
  type Vehiculo,
} from '@prisma/client';

import { CODIGOS_ERROR } from '../../../common/errors/codigos-error';
import {
  RecursoNoEncontradoError,
  ReglaNegocioError,
} from '../../../common/errors/errores-dominio';
import { LoggerService } from '../../../common/logger/logger.service';
import { CuadroDiarioService } from '../../cuadro-diario/application/cuadro-diario.service';
import {
  OperativosService,
  type Autor,
} from '../../operativos/application/operativos.service';
import type { OperativoCompleto } from '../../operativos/infrastructure/operativos.repository';
import { ElegibilidadService } from '../../talento-operativo/application/elegibilidad.service';
import {
  FlotaRepository,
  type ConductorConVehiculo,
} from '../infrastructure/flota.repository';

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

/** Conductor ofrecido a la DAF, con la placa que se propone. Caso 9 del plan. */
export interface ConductorDisponible {
  id: number;
  nombreCompleto: string;
  licenciaTipo: string | null;
  /** RN-45 y caso 9: la placa se propone desde el vehículo habitual. */
  vehiculoHabitual: { id: number; placa: string } | null;
}

@Injectable()
export class TransporteService {
  constructor(
    private readonly flota: FlotaRepository,
    private readonly operativos: OperativosService,
    private readonly elegibilidad: ElegibilidadService,
    private readonly cuadros: CuadroDiarioService,
    private readonly logger: LoggerService,
  ) {}

  // ─────────────────────────── Consulta ───────────────────────────

  /** Los operativos de la jornada que esperan asignación logística. */
  async consultarPendientes(fecha: Date): Promise<OperativoCompleto[]> {
    return this.operativos.consultarPendientesDeTransporte(fecha);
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

    return conductores
      .filter((conductor) => !ausentes.has(conductor.id))
      .map(comoConductorDisponible);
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
   *   4. **POL-02**: el descanso del conductor, que decide `talento-operativo`.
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

    // VAL-19 a VAL-22. El veredicto llega hecho: los antecedentes del conductor no
    // cruzan la frontera de `talento-operativo`.
    const veredicto = await this.elegibilidad.verificarConductor(conductor.id, {
      fecha: operativo.cuadro.fecha,
      horaInicio: operativo.horaInicio,
      horaFin: operativo.horaFin,
      esPatrulla: operativo.formulario.esPatrulla,
      operativoId,
    });

    if (!veredicto.elegible) {
      throw new ReglaNegocioError(
        veredicto.codigo ?? CODIGOS_ERROR.PERSONA_NO_DISPONIBLE,
        veredicto.motivo ?? 'El conductor no puede recibir esta asignación.',
        { operativoId, conductorId: conductor.id },
      );
    }

    const actualizado = await this.operativos.asignarTransporte(
      operativoId,
      datos,
      autor,
    );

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

    // Evento `OperativoDeclaradoPropiosMedios`, después de confirmar.
    this.logger.log('Operativo declarado por propios medios', {
      identificador: operativo.identificador,
    });

    return { operativo: actualizado, conductor: null, vehiculo: null };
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

  /** El vehículo existe, está activo y no está en mantenimiento ese día. */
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
