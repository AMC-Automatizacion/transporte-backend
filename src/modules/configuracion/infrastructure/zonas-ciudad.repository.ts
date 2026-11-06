/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Zonas de la ciudad
 * Archivo: zonas-ciudad.repository.ts
 * Responsabilidad: Leer y escribir las zonas de la ciudad (t_zonal) con su uso por tabla.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-05
 *
 * Solo acceso a datos, por Prisma. Las reglas —DMQ intocable, nombre único, cuándo se desactiva o
 * se elimina— viven en `ZonasCiudadService` y `politicas/zona-ciudad.ts`. La lista sale en UNA
 * consulta con los conteos (`_count`), no una por zona.
 */

import { Injectable } from '@nestjs/common';
import type { Prisma, SectorCiudad, Zonal } from '@prisma/client';

import { RepositorioPrisma } from '../../../common/persistencia/repositorio-prisma';
import { PrismaService } from '../../../prisma/prisma.service';

/** Lo que se escribe de una zona. El código y `esDmq` solo al crear. */
export interface DatosZonaCiudad {
  nombre?: string;
  sector?: SectorCiudad;
  orden?: number;
  activo?: boolean;
}

/** Los pares de traslado que cuentan: hacia o desde otra zona activa que no es el DMQ. */
const PAR_VIGENTE = { activo: true, esDmq: false };

const CON_USO = {
  _count: {
    select: {
      operativos: true,
      tramosDesde: true,
      tramosHacia: true,
      registrosPrincipales: true,
      formularios: true,
      puntos: true,
      funcionarios: true,
      ubicaciones: true,
      talleres: true,
      trasladosDesde: { where: { zonalDestino: PAR_VIGENTE } },
      trasladosHacia: { where: { zonalOrigen: PAR_VIGENTE } },
    },
  },
  formularios: {
    where: { activo: true },
    select: { formulario: { select: { numero: true, nombre: true } } },
    orderBy: { formulario: { numero: 'asc' } },
  },
} satisfies Prisma.ZonalInclude;

/** Una zona con su uso y los formularios que la tienen activa. */
export type ZonaConUso = Prisma.ZonalGetPayload<{ include: typeof CON_USO }>;

@Injectable()
export class ZonasCiudadRepository extends RepositorioPrisma {
  constructor(prisma: PrismaService) {
    super(prisma);
  }

  /** Todas, activas e inactivas, en el orden en que se ofrecen. */
  async listar(): Promise<ZonaConUso[]> {
    return this.prisma.zonal.findMany({
      include: CON_USO,
      orderBy: [{ orden: 'asc' }, { id: 'asc' }],
    });
  }

  async buscar(
    id: number,
    cliente: Prisma.TransactionClient = this.prisma,
  ): Promise<ZonaConUso | null> {
    return cliente.zonal.findUnique({ where: { id }, include: CON_USO });
  }

  /** Nombre, código y orden de todas: el servicio compara sin tildes y deriva el código. */
  async resumenes(): Promise<
    Pick<Zonal, 'id' | 'nombre' | 'codigo' | 'orden'>[]
  > {
    return this.prisma.zonal.findMany({
      select: { id: true, nombre: true, codigo: true, orden: true },
    });
  }

  /** Cuántas zonas activas hay fuera del DMQ: la base de los pares posibles de la matriz. */
  async contarActivasSinDmq(): Promise<number> {
    return this.prisma.zonal.count({ where: PAR_VIGENTE });
  }

  async crear(
    datos: Required<Pick<DatosZonaCiudad, 'nombre' | 'sector' | 'orden'>> & {
      codigo: string;
    },
    cliente: Prisma.TransactionClient,
  ): Promise<Zonal> {
    return cliente.zonal.create({ data: { ...datos, esDmq: false } });
  }

  async actualizar(
    id: number,
    datos: DatosZonaCiudad,
    cliente: Prisma.TransactionClient,
  ): Promise<Zonal> {
    return cliente.zonal.update({ where: { id }, data: datos });
  }

  async eliminar(id: number, cliente: Prisma.TransactionClient): Promise<void> {
    await cliente.zonal.delete({ where: { id } });
  }
}
