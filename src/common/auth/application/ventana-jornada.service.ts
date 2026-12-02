/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Identidad y acceso
 * Archivo: ventana-jornada.service.ts
 * Responsabilidad: Decir, en un solo lugar, si el registro de una jornada está abierto para un
 *   departamento, cuándo cierra y cuál es la próxima fecha abierta.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-12-01
 *
 * RN-56 por jornada (plan `docs/PLAN-ventana-por-jornada.md`). La regla es `ventana-jornada.ts`;
 * este servicio le pone la ventana del rol, leída de la base en cada consulta (misma razón que la
 * guarda: la frescura vale más que la velocidad).
 *
 * SOLO RIGE A LOS TRES DEPARTAMENTOS QUE REGISTRAN (`ROLES_DE_REGISTRO`). La DAF conserva su
 * ventana diaria en `VentanaCargaGuard`; los demás roles no tienen cierre.
 *
 * Vive en `common/auth` porque lo consumen `cuadro-diario`, `operativos`, `aprobacion`,
 * `documentos` y `configuracion`, y aquí está el repositorio de las ventanas.
 */

import { Injectable } from '@nestjs/common';
import type { RolDepartamental } from '@prisma/client';

import { obtenerContexto } from '../../contexto/contexto-peticion';
import { JornadaCerradaError } from '../../errors/errores-dominio';
import { VentanaCargaRepository } from '../infrastructure/ventana-carga.repository';
import { ROLES_DE_REGISTRO } from './horario-ventana';
import {
  estadoDeJornada,
  proximaJornadaAbierta,
  type EstadoJornada,
} from './ventana-jornada';

@Injectable()
export class VentanaJornadaService {
  constructor(private readonly ventanas: VentanaCargaRepository) {}

  /** El estado del registro de la jornada `fecha` (`AAAA-MM-DD`) para ese rol. */
  async estado(
    rol: RolDepartamental,
    fecha: string,
    ahora: Date = new Date(),
  ): Promise<EstadoJornada> {
    return estadoDeJornada(await this.ventanaDe(rol), fecha, ahora);
  }

  /** La primera jornada abierta desde mañana para ese rol. */
  async proximaAbierta(
    rol: RolDepartamental,
    ahora: Date = new Date(),
  ): Promise<EstadoJornada> {
    return proximaJornadaAbierta(await this.ventanaDe(rol), ahora);
  }

  /**
   * La jornada cerrada para el rol con que se ESCRIBE en esta petición, o `null` si está abierta o
   * el rol no registra operativos. Quien lo llama decide si hay una excepción (jornada devuelta).
   */
  async cerradaParaLaPeticion(
    fecha: string,
    ahora: Date = new Date(),
  ): Promise<EstadoJornada | null> {
    const contexto = obtenerContexto();
    const rol = contexto?.rolActivo ?? contexto?.rol;
    if (!rol || !ROLES_DE_REGISTRO.includes(rol)) return null;

    const estado = await this.estado(rol, fecha, ahora);
    return estado.abierta ? null : estado;
  }

  /** El 409 de una jornada cerrada, con su fecha y su cierre en los detalles. */
  error(estado: EstadoJornada): JornadaCerradaError {
    return new JornadaCerradaError(estado.mensaje, {
      fecha: estado.fecha,
      cierre: estado.cierre?.toISOString() ?? null,
      horaCierre: estado.horaCierre,
    });
  }

  /** La ventana que rige al rol: solo los departamentos que registran tienen cierre. */
  private async ventanaDe(rol: RolDepartamental) {
    return ROLES_DE_REGISTRO.includes(rol)
      ? this.ventanas.buscarPorRol(rol)
      : null;
  }
}
