/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Órdenes de servicio
 * Archivo: orden-servicio.repository.ts
 * Responsabilidad: Leer el operativo a emitir y escribir las órdenes.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-08-06
 *
 * INV-23 e INV-25 SE SOSTIENEN EN LA BASE, no en una comprobación previa. El índice
 * `uq_orden_vigente` es único y PARCIAL —solo sobre las filas vigentes—, de modo que:
 *
 *   · no puede haber dos órdenes vigentes para el mismo operativo y funcionario;
 *   · sí puede haber todas las anuladas que hagan falta, que es lo que INV-25 exige
 *     cuando una corrección genera una reemisión.
 *
 * Por eso `anularVigentes` y `crear` ocurren **con el mismo cliente de transacción**:
 * entre marcar la anterior como no vigente y escribir la nueva no puede quedar un hueco
 * en el que otra emisión se cuele.
 *
 * LEE `t_operativo` con la licencia que ya declararon M-11, M-12, M-13 y M-19: una
 * lectura, sin importar el repositorio de otro submódulo. Trae el personal, el conductor
 * y el vehículo porque son de donde salen los cuatro campos del dato aislado.
 */

import { Injectable } from '@nestjs/common';
import type { OrdenServicio, Prisma } from '@prisma/client';

import { RepositorioPrisma } from '../../../common/persistencia/repositorio-prisma';
import { PrismaService } from '../../../prisma/prisma.service';

/** Operativo con lo que el dato aislado necesita, y nada más de lo que ya trae. */
export type OperativoParaOrden = Prisma.OperativoGetPayload<{
  include: {
    personal: { include: { funcionario: true } };
    conductor: true;
    vehiculo: true;
    cuadro: true;
  };
}>;

/** Orden con la persona a la que se entregó, para la consulta propia. */
export type OrdenConOperativo = Prisma.OrdenServicioGetPayload<{
  include: {
    operativo: { include: { cuadro: true; formulario: true } };
    funcionario: true;
  };
}>;

/** Asignación de una persona con su operativo y zonales, para el memorando. */
export type AsignacionParaMemorando = Prisma.AsignacionPersonalGetPayload<{
  include: {
    operativo: {
      include: { zonales: { include: { zonal: true } }; cuadro: true };
    };
  };
}>;

export interface DatosOrden {
  operativoId: number;
  funcionarioId: number;
  codigo: string;
  datoAislado: Prisma.InputJsonValue;
  emitidaPor: number;
}

@Injectable()
export class OrdenServicioRepository extends RepositorioPrisma {
  constructor(prisma: PrismaService) {
    super(prisma);
  }

  // ─────────────────────────── Lectura ───────────────────────────

  async buscarOperativo(id: number): Promise<OperativoParaOrden | null> {
    return this.prisma.operativo.findFirst({
      where: { id, activo: true },
      include: {
        personal: {
          include: { funcionario: true },
          orderBy: [{ esResponsable: 'desc' }, { id: 'asc' }],
        },
        conductor: true,
        vehiculo: true,
        cuadro: true,
      },
    });
  }

  /** Las órdenes vigentes de un operativo, para mostrar lo ya emitido. */
  async listarDeOperativo(operativoId: number): Promise<OrdenConOperativo[]> {
    return this.prisma.ordenServicio.findMany({
      where: { operativoId, vigente: true },
      include: {
        operativo: { include: { cuadro: true, formulario: true } },
        funcionario: true,
      },
      orderBy: { id: 'asc' },
    });
  }

  /**
   * RN-49. Las órdenes de una persona. `idx_orden_funcionario` es exactamente este orden.
   *
   * Solo las vigentes: una orden anulada por reemisión ya no es lo que se comunicó.
   */
  async listarDeFuncionario(
    funcionarioId: number,
    desde?: Date,
  ): Promise<OrdenConOperativo[]> {
    return this.prisma.ordenServicio.findMany({
      where: {
        funcionarioId,
        vigente: true,
        operativo: desde ? { cuadro: { fecha: { gte: desde } } } : undefined,
      },
      include: {
        operativo: { include: { cuadro: true, formulario: true } },
        funcionario: true,
      },
      orderBy: { emitidaEn: 'desc' },
    });
  }

  // ─────────────────────── Plantilla del memorando ───────────────────────

  /** La clave del único registro de plantilla (global). */
  private static readonly CLAVE_PLANTILLA = 'orden-servicio';

  /** Los apartados guardados, o `null` si aún no se ha sembrado la plantilla. */
  async obtenerApartadosPlantilla(): Promise<Prisma.JsonValue | null> {
    const fila = await this.prisma.plantillaOrden.findUnique({
      where: { clave: OrdenServicioRepository.CLAVE_PLANTILLA },
    });

    return fila?.apartados ?? null;
  }

  /** Guarda (o crea) la plantilla global. */
  async guardarApartadosPlantilla(
    apartados: Prisma.InputJsonValue,
    usuarioId: number | null,
  ): Promise<void> {
    await this.prisma.plantillaOrden.upsert({
      where: { clave: OrdenServicioRepository.CLAVE_PLANTILLA },
      create: {
        clave: OrdenServicioRepository.CLAVE_PLANTILLA,
        apartados,
        actualizadoPor: usuarioId,
      },
      update: { apartados, actualizadoPor: usuarioId },
    });
  }

  async buscarPorCodigo(codigo: string): Promise<OrdenConOperativo | null> {
    return this.prisma.ordenServicio.findUnique({
      where: { codigo },
      include: {
        operativo: { include: { cuadro: true, formulario: true } },
        funcionario: true,
      },
    });
  }

  /**
   * Los operativos de UNA persona en una fecha, para el memorando (apartado cuarto).
   *
   * Se parte de `AsignacionPersonal` (el índice `idx_asignacion_funcionario` es este orden)
   * porque el horario que interesa es el de la persona, no el del operativo. Solo la
   * jornada de ESA fecha y operativos activos: es el mismo aislamiento por persona que rige
   * la orden, solo que enumerado.
   */
  async operativosDeFuncionarioEnFecha(
    funcionarioId: number,
    fecha: Date,
  ): Promise<AsignacionParaMemorando[]> {
    return this.prisma.asignacionPersonal.findMany({
      where: {
        funcionarioId,
        operativo: { activo: true, cuadro: { fecha } },
      },
      include: {
        operativo: {
          include: { zonales: { include: { zonal: true } }, cuadro: true },
        },
      },
      orderBy: { operativo: { identificador: 'asc' } },
    });
  }

  /**
   * Cuántas emisiones lleva esa persona en ese operativo, vigentes o no.
   *
   * Se cuenta **con el cliente de la transacción**: el número forma parte del código
   * único, y contar desde fuera vería un estado anterior al de la emisión en curso.
   */
  async contarEmisiones(
    operativoId: number,
    funcionarioId: number,
    cliente: Prisma.TransactionClient,
  ): Promise<number> {
    return cliente.ordenServicio.count({
      where: { operativoId, funcionarioId },
    });
  }

  /** El funcionario al que corresponde una cuenta de acceso. M-20. */
  async funcionarioDeUsuario(usuarioId: number): Promise<number | null> {
    const usuario = await this.prisma.usuario.findUnique({
      where: { id: usuarioId },
      select: { funcionarioId: true },
    });

    return usuario?.funcionarioId ?? null;
  }

  // ─────────────────────────── Escritura ───────────────────────────

  /**
   * INV-25. Deja sin vigencia lo emitido antes para esa persona en ese operativo.
   *
   * **No borra nada.** La orden anterior sigue en la tabla como evidencia de lo que se
   * comunicó: es la diferencia entre corregir y hacer desaparecer.
   */
  async anularVigentes(
    operativoId: number,
    funcionarioId: number,
    cliente: Prisma.TransactionClient,
  ): Promise<number> {
    const anuladas = await cliente.ordenServicio.updateMany({
      where: { operativoId, funcionarioId, vigente: true },
      data: { vigente: false },
    });

    return anuladas.count;
  }

  async crear(
    datos: DatosOrden,
    cliente: Prisma.TransactionClient,
  ): Promise<OrdenServicio> {
    return cliente.ordenServicio.create({ data: datos });
  }
}
