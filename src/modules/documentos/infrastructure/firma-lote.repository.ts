/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Órdenes de servicio · firma en lote
 * Archivo: firma-lote.repository.ts
 * Responsabilidad: Leer y escribir los lotes de firma y el estado de cada orden del lote.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-11
 *
 * EL LOTE NO GUARDA LA CLAVE. Guarda quién firma, qué órdenes, en qué orden y cómo terminó cada una:
 * con eso la pantalla muestra el avance y la auditoría sabe de qué lote salió cada firma.
 */

import { randomUUID } from 'node:crypto';

import { Injectable } from '@nestjs/common';
import type { EstadoFirmaLoteItem, Prisma } from '@prisma/client';

import { RepositorioPrisma } from '../../../common/persistencia/repositorio-prisma';
import { PrismaService } from '../../../prisma/prisma.service';

/** Un lote con sus órdenes, en el orden en que se firman, para el avance. */
export type LoteConItems = Prisma.OrdenFirmaLoteGetPayload<{
  include: {
    items: {
      include: {
        orden: {
          select: {
            codigo: true;
            numeroAnio: true;
            numeroSecuencial: true;
            operativoId: true;
            funcionario: { select: { apellidos: true; nombres: true } };
            operativo: { select: { identificador: true } };
          };
        };
      };
    };
  };
}>;

@Injectable()
export class FirmaLoteRepository extends RepositorioPrisma {
  constructor(prisma: PrismaService) {
    super(prisma);
  }

  /** Crea el lote con sus órdenes en cola, en el orden recibido. */
  async crear(usuarioId: number, ordenIds: number[]): Promise<string> {
    const lote = await this.prisma.ordenFirmaLote.create({
      data: {
        id: randomUUID(),
        usuarioId,
        total: ordenIds.length,
        items: {
          create: ordenIds.map((ordenId, posicion) => ({ ordenId, posicion })),
        },
      },
      select: { id: true },
    });
    return lote.id;
  }

  /** ¿El usuario tiene un lote sin terminar? Uno a la vez por firmante. */
  async loteEnCurso(usuarioId: number): Promise<string | null> {
    const lote = await this.prisma.ordenFirmaLote.findFirst({
      where: { usuarioId, terminadoEn: null },
      select: { id: true },
    });
    return lote?.id ?? null;
  }

  async marcarItem(
    loteId: string,
    ordenId: number,
    estado: EstadoFirmaLoteItem,
    motivo: string | null = null,
  ): Promise<void> {
    const terminado = estado !== 'EN_COLA' && estado !== 'FIRMANDO';
    await this.prisma.ordenFirmaLoteItem.update({
      where: { loteId_ordenId: { loteId, ordenId } },
      data: {
        estado,
        motivo: motivo?.slice(0, 300) ?? null,
        terminadoEn: terminado ? new Date() : null,
      },
    });
  }

  /** Cierra el lote: cuenta cómo quedó cada orden y fija la hora de término. */
  async cerrar(loteId: string): Promise<void> {
    const conteo = await this.prisma.ordenFirmaLoteItem.groupBy({
      by: ['estado'],
      where: { loteId },
      _count: { _all: true },
    });
    const de = (estado: EstadoFirmaLoteItem) =>
      conteo.find((fila) => fila.estado === estado)?._count._all ?? 0;
    await this.prisma.ordenFirmaLote.update({
      where: { id: loteId },
      data: {
        firmadas: de('FIRMADA'),
        fallidas: de('FALLIDA'),
        omitidas: de('YA_FIRMADA'),
        terminadoEn: new Date(),
      },
    });
  }

  async buscar(loteId: string): Promise<LoteConItems | null> {
    return this.prisma.ordenFirmaLote.findUnique({
      where: { id: loteId },
      include: {
        items: {
          orderBy: { posicion: 'asc' },
          include: {
            orden: {
              select: {
                codigo: true,
                numeroAnio: true,
                numeroSecuencial: true,
                operativoId: true,
                funcionario: { select: { apellidos: true, nombres: true } },
                operativo: { select: { identificador: true } },
              },
            },
          },
        },
      },
    });
  }

  /**
   * Al arrancar el servidor: lo que quedó en cola o firmándose se perdió con el proceso (la clave
   * vivía solo en memoria). Pasa a FALLIDA con el motivo y los lotes se cierran. Cuántos cerró.
   */
  async cerrarInterrumpidos(motivo: string): Promise<number> {
    const abiertos = await this.prisma.ordenFirmaLote.findMany({
      where: { terminadoEn: null },
      select: { id: true },
    });
    for (const { id } of abiertos) {
      await this.prisma.ordenFirmaLoteItem.updateMany({
        where: { loteId: id, estado: { in: ['EN_COLA', 'FIRMANDO'] } },
        data: { estado: 'FALLIDA', motivo, terminadoEn: new Date() },
      });
      await this.cerrar(id);
    }
    return abiertos.length;
  }
}
