/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Personal elegible
 * Archivo: personal-elegible.service.ts
 * Responsabilidad: Responder a quién se le puede asignar un operativo.
 * Desarrollador: Steven Matute
 * Fecha: 2026-08-05
 *
 * POR QUÉ ES UN TERCER SERVICIO Y NO UN MÉTODO DE LOS OTROS DOS. La pregunta cruza
 * tres fuentes: qué áreas admite el formulario (submódulo `configuracion`), quién
 * pertenece a esas áreas (maestro de personal) y quién está ausente (disponibilidad).
 * Ponerlo en `FuncionariosService` lo obligaría a depender de `DisponibilidadService`,
 * que ya depende de él: una dependencia circular. Este servicio es la costura natural.
 *
 * ES TAMBIÉN DONDE ENTRARÁ M-12. Hoy responde con dos filtros —área y ausencia—; las
 * políticas de descanso añadirán patrulla consecutiva, tope de salidas pesadas,
 * jornada máxima y tipo de contrato. El contrato de salida ya contempla el motivo del
 * descarte, de modo que M-12 amplía la lista de motivos sin cambiar la forma.
 *
 * LO QUE DEVUELVE ES DELIBERADAMENTE POBRE. Ni cédula ni teléfono: quien arma el
 * cuadro elige personas por su nombre y su área. RN-34 dice que el teléfono vive solo
 * en el maestro, y la orden de servicio lo incorpora después, para el conductor.
 */

import { Injectable } from '@nestjs/common';
import type { AreaPersonal } from '@prisma/client';

import { FormulariosService } from '../../configuracion/application/formularios.service';
import type { DatosParaSeleccion } from '../infrastructure/funcionarios.repository';
import { DisponibilidadService } from './disponibilidad.service';
import { ElegibilidadService } from './elegibilidad.service';
import { FuncionariosService } from './funcionarios.service';

/** Persona que puede recibir la asignación, con lo mínimo para elegirla. */
export interface PersonaElegible {
  id: number;
  apellidos: string;
  nombres: string;
  area: AreaPersonal;
  cargo: string | null;
}

export interface ConsultaElegibles {
  formularioCodigo: string;
  /** Jornada del operativo. Se admite un rango para la planificación de varios días. */
  desde: Date;
  hasta: Date;
  /**
   * Horario del operativo. **Opcional.**
   *
   * Sin él la lista solo puede filtrar por área y ausencia, que es lo que M-10 hacía.
   * Con él se aplican las seis reglas de descanso: sin horario no se puede saber si el
   * turno es nocturno, si se solapa con otro ni cuántas horas sumaría.
   */
  horaInicio?: string;
  horaFin?: string;
}

@Injectable()
export class PersonalElegibleService {
  constructor(
    private readonly formularios: FormulariosService,
    private readonly funcionarios: FuncionariosService,
    private readonly disponibilidad: DisponibilidadService,
    private readonly elegibilidad: ElegibilidadService,
  ) {}

  /**
   * Personal al que se le puede asignar el formulario en esas fechas.
   *
   * SI EL FORMULARIO NO DECLARA ÁREAS, la lista sale vacía. Es el mismo criterio que
   * en los catálogos de M-07: devolver a todo el personal «mientras llega la
   * delimitación» ofrecería a Inspecciones gente de Instrucción sin que nadie lo
   * notara. Una lista vacía se ve, se pregunta y se corrige.
   */
  async consultar(consulta: ConsultaElegibles): Promise<PersonaElegible[]> {
    const formulario = await this.formularios.obtenerDefinicion(
      consulta.formularioCodigo,
    );

    const areas = formulario.areas.map((area) => area.area);
    if (areas.length === 0) return [];

    const candidatos = await this.funcionarios.listarPorAreas(areas);
    if (candidatos.length === 0) return [];

    // RN-30. Una sola consulta para todas las personas del rango, en lugar de una por
    // persona: son varias decenas de candidatos y la pantalla los pide al abrirse.
    const ausentes = await this.disponibilidad.ausentesEntre(
      consulta.desde,
      consulta.hasta,
    );

    const disponibles = candidatos.filter(
      (candidato) => !ausentes.has(candidato.id),
    );

    if (!consulta.horaInicio || !consulta.horaFin) {
      return disponibles.map(aPersonaElegible);
    }

    // Con el horario ya se pueden aplicar las seis reglas de descanso (M-12). El
    // filtrado en lote evita una consulta por candidato.
    const elegibles = await this.elegibilidad.filtrarElegibles(
      disponibles.map((candidato) => candidato.id),
      {
        fecha: consulta.desde,
        horaInicio: consulta.horaInicio,
        horaFin: consulta.horaFin,
        esPatrulla: formulario.esPatrulla,
      },
    );

    return disponibles
      .filter((candidato) => elegibles.has(candidato.id))
      .map(aPersonaElegible);
  }
}

/**
 * La conversión es directa porque el repositorio ya trae solo estos campos: la cédula
 * y el teléfono nunca llegaron hasta aquí.
 */
function aPersonaElegible(funcionario: DatosParaSeleccion): PersonaElegible {
  return {
    id: funcionario.id,
    apellidos: funcionario.apellidos,
    nombres: funcionario.nombres,
    area: funcionario.area,
    cargo: funcionario.cargo,
  };
}
