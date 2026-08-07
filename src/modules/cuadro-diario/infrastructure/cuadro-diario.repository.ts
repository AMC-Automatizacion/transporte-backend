/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Cuadro diario
 * Archivo: cuadro-diario.repository.ts
 * Responsabilidad: Leer y escribir la jornada, y comprobar lo que impide cerrarla.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-08-06
 *
 * EL CUADRO NO CONTIENE A LOS OPERATIVOS (hallazgo HAL-02). Si los contuviera, cada
 * registro competiría con los otros dos departamentos que escriben en paralelo: tres
 * asistentes cargando a la vez sobre el mismo agregado se bloquearían entre sí a las
 * 14H50, que es justo cuando más prisa tienen. El cuadro gobierna el ciclo de vida; los
 * operativos son suyos por referencia.
 *
 * LEE `t_operativo` PARA UNA SOLA PREGUNTA: si queda algún operativo con condicionante
 * nocturno y transporte pendiente (INV-11). Es la misma licencia declarada en M-11 y
 * M-12 —una lectura de solo lectura, sin importar repositorios ajenos— y sin ella el
 * cierre no podría verificar lo único que el negocio exige verificar al cerrar.
 */

import { Injectable } from '@nestjs/common';
import {
  EstadoCuadro,
  EstadoTransporte,
  type CuadroDiario,
  type Prisma,
} from '@prisma/client';

import { RepositorioPrisma } from '../../../common/persistencia/repositorio-prisma';
import { PrismaService } from '../../../prisma/prisma.service';

/** Operativo que impide cerrar la jornada. INV-11. */
export interface OperativoSinTransporte {
  identificador: string;
  horaInicio: string;
  horaFin: string;
}

@Injectable()
export class CuadroDiarioRepository extends RepositorioPrisma {
  constructor(prisma: PrismaService) {
    super(prisma);
  }

  async buscarPorFecha(fecha: Date): Promise<CuadroDiario | null> {
    return this.prisma.cuadroDiario.findUnique({ where: { fecha } });
  }

  // `buscarPorOrdenTrabajo` se retiró al resolverse PV-28 (2026-08-07): la orden de
  // trabajo pasó a derivarse de la fecha, que ya es única, así que la comprobación de
  // duplicados no podía ejecutarse nunca. El índice `uq_cuadro_orden` se conserva: sigue
  // siendo cierto que no puede haber dos, y ahora lo garantiza la base sin que nadie
  // tenga que acordarse.

  async crear(
    datos: {
      fecha: Date;
      ordenTrabajo: string;
      nroSemana: number;
      anioSemana: number;
    },
    cliente: Prisma.TransactionClient,
  ): Promise<CuadroDiario> {
    return cliente.cuadroDiario.create({ data: datos });
  }

  async actualizarEstado(
    fecha: Date,
    datos: {
      estado: EstadoCuadro;
      cerradoPor?: number | null;
      cerradoEn?: Date | null;
      reaperturas?: number;
    },
    cliente: Prisma.TransactionClient,
  ): Promise<CuadroDiario> {
    return cliente.cuadroDiario.update({ where: { fecha }, data: datos });
  }

  /**
   * INV-11. Operativos con condicionante nocturno que siguen sin transporte.
   *
   * Tres condiciones a la vez: el formulario tiene el condicionante, el horario
   * intersecta la franja —`oper_es_nocturno`, derivado al registrar— y la asignación
   * sigue pendiente. Los tres se consultan en la base y no en memoria: al cerrar puede
   * haber cincuenta operativos y solo interesan los que fallan.
   *
   * `activo: true` y era una omisión grave: un operativo nocturno **retirado** del cuadro
   * seguía impidiendo cerrar la jornada, y no había manera de resolverlo. La bandeja de
   * la DAF sí filtra los retirados, así que el operativo que bloqueaba el cierre no
   * aparecía en la única pantalla donde se le podía asignar transporte.
   */
  async operativosConCondicionantePendiente(
    fecha: Date,
  ): Promise<OperativoSinTransporte[]> {
    return this.prisma.operativo.findMany({
      where: {
        activo: true,
        cuadro: { fecha },
        esNocturno: true,
        estadoTransporte: EstadoTransporte.PENDIENTE,
        formulario: { condicionanteNoct: true },
      },
      select: { identificador: true, horaInicio: true, horaFin: true },
      orderBy: { identificador: 'asc' },
    });
  }

  /**
   * Cuántos operativos tiene la jornada. Para el registro del cierre.
   *
   * Los retirados no cuentan: el acta del cierre dice cuántos operativos **quedaron** en
   * el cuadro, y uno dado de baja no quedó.
   */
  async contarOperativos(fecha: Date): Promise<number> {
    return this.prisma.operativo.count({
      where: { activo: true, cuadro: { fecha } },
    });
  }
}
