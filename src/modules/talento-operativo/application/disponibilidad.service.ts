/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Disponibilidad del personal
 * Archivo: disponibilidad.service.ts
 * Responsabilidad: Registrar las ausencias y decidir a quién excluyen.
 * Desarrollador: Steven Matute
 * Fecha: 2026-08-05
 *
 * RN-30. Vacaciones, permiso, calamidad y reposo médico excluyen a la persona del
 * cuadro. Es la primera de las reglas que protegen a las personas que llega al sistema,
 * y la más simple de todas: no hay que calcular nada, hay que mirar si está.
 *
 * INV-14. Los períodos de una misma persona NO SE SOLAPAN. Sin esa regla, dos
 * registros contradictorios —de vacaciones y disponible el mismo día— dejarían la
 * decisión al orden en que se consulten, que es la peor forma de decidir.
 *
 * EL MOTIVO DE LA AUSENCIA NO SALE de este submódulo. `disp_motivo` puede decir «cirugía
 * programada»: es un dato de salud. Quien arma el cuadro necesita saber que la persona
 * no está, no por qué. Solo el ADMINISTRADOR, que lo registró, vuelve a verlo.
 */

import { Injectable } from '@nestjs/common';
import {
  AccionAuditoria,
  EstadoDisponibilidad,
  type Disponibilidad,
} from '@prisma/client';

import { AuditoriaService } from '../../../common/auditoria/auditoria.service';
import {
  RecursoNoEncontradoError,
  ValidacionError,
} from '../../../common/errors/errores-dominio';
import {
  DisponibilidadRepository,
  type NuevaAusencia,
} from '../infrastructure/disponibilidad.repository';
import { FuncionariosService } from './funcionarios.service';
import {
  comoFechaIso,
  ESTADOS_DE_PERSONA,
  ESTADOS_QUE_EXCLUYEN,
  seSolapan,
} from './reglas-personal';

export interface DatosAusencia {
  estado: EstadoDisponibilidad;
  desde: Date;
  hasta: Date;
  motivo?: string | null;
}

@Injectable()
export class DisponibilidadService {
  constructor(
    private readonly repositorio: DisponibilidadRepository,
    private readonly funcionarios: FuncionariosService,
    private readonly auditoria: AuditoriaService,
  ) {}

  // ─────────────────────────── Consulta ───────────────────────────

  async listarDe(funcionarioId: number): Promise<Disponibilidad[]> {
    await this.funcionarios.obtener(funcionarioId);
    return this.repositorio.listarDeFuncionario(funcionarioId);
  }

  /**
   * RN-30. Identificadores de las personas ausentes en el rango.
   *
   * Devuelve un conjunto de identificadores, no las ausencias: quien consulta necesita
   * descartar personas, y traer el estado de cada una expondría a quien arma el cuadro
   * si alguien está de reposo médico o de calamidad doméstica.
   */
  async ausentesEntre(desde: Date, hasta: Date): Promise<Set<number>> {
    return this.repositorio.funcionariosAusentesEntre(
      desde,
      hasta,
      ESTADOS_QUE_EXCLUYEN,
    );
  }

  /** Si una persona concreta está excluida en la fecha indicada. */
  async estaAusente(funcionarioId: number, fecha: Date): Promise<boolean> {
    const ausentes = await this.ausentesEntre(fecha, fecha);
    return ausentes.has(funcionarioId);
  }

  // ─────────────────────────── Registro ───────────────────────────

  async registrar(
    funcionarioId: number,
    datos: DatosAusencia,
    usuarioId: number,
  ): Promise<Disponibilidad> {
    const funcionario = await this.funcionarios.obtener(funcionarioId);

    this.exigirEstadoDePersona(datos.estado);
    this.exigirRango(datos.desde, datos.hasta);
    await this.exigirSinSolape(funcionarioId, datos);

    const ausencia: NuevaAusencia = {
      funcionarioId,
      estado: datos.estado,
      desde: datos.desde,
      hasta: datos.hasta,
      motivo: datos.motivo?.trim() || null,
      registradoPor: usuarioId,
    };

    return this.repositorio.ejecutarEnTransaccion(async (cliente) => {
      const creada = await this.repositorio.crear(ausencia, cliente);

      // La traza NO copia el motivo: puede describir una condición de salud. Deja
      // constancia de qué se registró, sobre quién y en qué fechas, que es lo que
      // permite pedir cuentas.
      await this.auditoria.registrar(
        {
          entidad: 't_disponibilidad',
          entidadId: creada.id,
          accion: AccionAuditoria.CREAR,
          cambios: [
            {
              campo: 'disp_estado',
              valorNuevo: this.resumen(
                datos.estado,
                funcionario.id,
                datos.desde,
                datos.hasta,
              ),
            },
          ],
          usuario: usuarioId,
        },
        cliente,
      );

      return creada;
    });
  }

  /**
   * Retira un período registrado por error.
   *
   * Aquí la eliminación SÍ es física, al revés que en los catálogos y en el maestro de
   * personal. El motivo es que una ausencia no es un dato de referencia: nada apunta a
   * ella, y conservarla desactivada obligaría a filtrar por ese estado en cada consulta
   * de RN-30, con el riesgo de que un olvido excluya a alguien que sí está disponible.
   * La traza de auditoría conserva la constancia de que existió y de quién la retiró.
   *
   * EXIGE EL FUNCIONARIO, y no solo el período. La ruta es
   * `/administracion/personal/:id/disponibilidad/:periodoId`: sin comprobar que el
   * período pertenece a esa persona, un identificador equivocado borraba la ausencia
   * de OTRO funcionario, y quien lo hizo creía haber corregido la de este. La traza
   * quedaría impecable sobre el período borrado y no diría nada del error.
   */
  async retirar(
    funcionarioId: number,
    id: number,
    usuarioId: number,
  ): Promise<void> {
    const ausencia = await this.repositorio.buscarPorId(id);

    if (!ausencia || ausencia.funcionarioId !== funcionarioId) {
      throw new RecursoNoEncontradoError(
        `El funcionario ${funcionarioId} no tiene registrado un período de disponibilidad con identificador ${id}.`,
        { funcionarioId, id },
      );
    }

    await this.repositorio.ejecutarEnTransaccion(async (cliente) => {
      await this.repositorio.eliminar(id, cliente);

      await this.auditoria.registrar(
        {
          entidad: 't_disponibilidad',
          entidadId: id,
          accion: AccionAuditoria.ELIMINAR,
          cambios: [
            {
              campo: 'disp_estado',
              valorAnterior: this.resumen(
                ausencia.estado,
                funcionarioId,
                ausencia.desde,
                ausencia.hasta,
              ),
            },
          ],
          usuario: usuarioId,
        },
        cliente,
      );
    });
  }

  // ─────────────────────────── Reglas ───────────────────────────

  private exigirEstadoDePersona(estado: EstadoDisponibilidad): void {
    if (!ESTADOS_DE_PERSONA.includes(estado)) {
      throw new ValidacionError(
        `${estado} no es una situación aplicable a una persona. Las situaciones son: ${ESTADOS_DE_PERSONA.join(', ')}.`,
        { estado },
      );
    }
  }

  /** Caso 6 del plan. Lo respalda `ck_disponibilidad_rango`. */
  private exigirRango(desde: Date, hasta: Date): void {
    if (hasta < desde) {
      throw new ValidacionError(
        `La ausencia no puede terminar antes de empezar: del ${comoFechaIso(desde)} al ${comoFechaIso(hasta)}.`,
        { desde: comoFechaIso(desde), hasta: comoFechaIso(hasta) },
      );
    }
  }

  /** Caso 2 del plan · INV-14. */
  private async exigirSinSolape(
    funcionarioId: number,
    datos: DatosAusencia,
  ): Promise<void> {
    const existentes = await this.repositorio.listarSolapados(
      funcionarioId,
      datos.desde,
      datos.hasta,
    );

    const choque = existentes.find((periodo) =>
      seSolapan(
        { desde: periodo.desde, hasta: periodo.hasta },
        { desde: datos.desde, hasta: datos.hasta },
      ),
    );

    if (choque) {
      throw new ValidacionError(
        `La persona ya tiene registrado un período del ${comoFechaIso(choque.desde)} al ${comoFechaIso(choque.hasta)}, que se cruza con el que intenta registrar. Retire el anterior o ajuste las fechas.`,
        {
          periodoExistenteId: choque.id,
          desde: comoFechaIso(choque.desde),
          hasta: comoFechaIso(choque.hasta),
        },
      );
    }
  }

  /**
   * Resumen de la ausencia para la traza. **No incluye el motivo**, a propósito: es lo
   * que puede describir una condición de salud.
   */
  private resumen(
    estado: EstadoDisponibilidad,
    funcionarioId: number,
    desde: Date,
    hasta: Date,
  ): string {
    return `${estado} · funcionario ${funcionarioId} · ${comoFechaIso(desde)} a ${comoFechaIso(hasta)}`;
  }
}
