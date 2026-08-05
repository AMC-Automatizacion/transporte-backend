/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Personal elegible
 * Archivo: personal.controller.ts
 * Responsabilidad: Exponer el personal al que se le puede asignar un operativo.
 * Desarrollador: Steven Matute
 * Fecha: 2026-08-05
 *
 * LO CONSULTAN LOS DEPARTAMENTALES, y por eso la respuesta es pobre a propósito: id,
 * apellidos, nombres, área y cargo. Ni cédula ni teléfono. RN-34 los reserva al maestro
 * de personal, y quien arma el cuadro elige personas, no las contacta.
 *
 * TAMPOCO DICE POR QUÉ FALTA ALGUIEN. Si una persona está de reposo médico
 * simplemente no aparece; devolver «excluida por reposo médico» convertiría esta
 * consulta en un parte de salud de la institución.
 */

import { Controller, Get, Query, UseGuards } from '@nestjs/common';

import { IdentidadGuard } from '../../../common/auth/guards/identidad.guard';
import { RolesGuard } from '../../../common/auth/guards/roles.guard';
import { ValidacionError } from '../../../common/errors/errores-dominio';
import { PersonalElegibleService } from '../application/personal-elegible.service';
import { aFechaUtc } from '../application/reglas-personal';
import {
  aPersonaElegibleResponse,
  type PersonaElegibleResponseDto,
} from './dto/personal.dto';

@Controller('personal')
@UseGuards(IdentidadGuard, RolesGuard)
export class PersonalController {
  constructor(private readonly elegibles: PersonalElegibleService) {}

  /**
   * `GET /personal/elegible?formulario=INSP&inicio=2026-08-06&fin=2026-08-06`
   *
   * `fin` es opcional: la mayoría de los operativos ocurren en un solo día, y repetir
   * la fecha en cada consulta sería ruido.
   */
  @Get('elegible')
  async elegible(
    @Query('formulario') formulario: string,
    @Query('inicio') inicio: string,
    @Query('fin') fin?: string,
  ): Promise<PersonaElegibleResponseDto[]> {
    if (!formulario) {
      throw new ValidacionError(
        'Indique el formulario para el que consulta el personal.',
        {},
      );
    }

    const desde = exigirFecha(inicio, 'inicio');
    const hasta = fin ? exigirFecha(fin, 'fin') : desde;

    if (hasta < desde) {
      throw new ValidacionError(
        'La fecha de fin no puede ser anterior a la de inicio.',
        { inicio, fin },
      );
    }

    const personas = await this.elegibles.consultar({
      formularioCodigo: formulario,
      desde,
      hasta,
    });

    return personas.map(aPersonaElegibleResponse);
  }
}

function exigirFecha(texto: string | undefined, cual: string): Date {
  const fecha = texto ? aFechaUtc(texto) : undefined;

  if (!fecha) {
    throw new ValidacionError(
      `Indique la fecha «${cual}» del operativo, escrita como AAAA-MM-DD.`,
      { [cual]: texto ?? null },
    );
  }

  return fecha;
}
