/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Órdenes de servicio · envío por correo
 * Archivo: envio-correo.repository.ts
 * Responsabilidad: Leer las órdenes firmadas con los correos de su funcionario y guardar cada envío.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-12
 *
 * Las lecturas NO cargan el PDF: lo trae `OrdenServicioRepository.pdfFirmado` solo al enviar.
 */

import { Injectable } from '@nestjs/common';
import type { EstadoEnvioCorreo, Prisma } from '@prisma/client';

import { RepositorioPrisma } from '../../../common/persistencia/repositorio-prisma';
import { PrismaService } from '../../../prisma/prisma.service';

const SELECT_ORDEN_CORREO = {
  id: true,
  codigo: true,
  vigente: true,
  numeroAnio: true,
  numeroSecuencial: true,
  operativoId: true,
  operativo: {
    select: { identificador: true, cuadro: { select: { fecha: true } } },
  },
  funcionario: {
    select: {
      apellidos: true,
      nombres: true,
      correoInstitucional: true,
      correoPersonal: true,
    },
  },
  firma: { select: { certificado: true, firmadaEn: true } },
  // Los envíos ya entregados al servicio: forman la clave de idempotencia del siguiente.
  _count: {
    select: {
      enviosCorreo: { where: { estado: { in: ['ENVIADO', 'PARCIAL'] } } },
    },
  },
  enviosCorreo: {
    orderBy: { enviadoEn: 'desc' },
    take: 1,
    select: {
      estado: true,
      destinatarios: true,
      aceptados: true,
      rechazados: true,
      motivo: true,
      simulado: true,
      enviadoEn: true,
    },
  },
} as const satisfies Prisma.OrdenServicioSelect;

/** Una orden con lo que el envío por correo necesita, sin el PDF. */
export type OrdenParaCorreo = Prisma.OrdenServicioGetPayload<{
  select: typeof SELECT_ORDEN_CORREO;
}>;

export interface DatosEnvioCorreo {
  ordenId: number;
  destinatarios: string[];
  aceptados: string[];
  rechazados: string[];
  estado: EstadoEnvioCorreo;
  mensajeId: string | null;
  motivo: string | null;
  simulado: boolean;
  usuarioId: number;
}

@Injectable()
export class EnvioCorreoRepository extends RepositorioPrisma {
  constructor(prisma: PrismaService) {
    super(prisma);
  }

  /** Las órdenes vigentes y firmadas de una jornada, por operativo y número. */
  async firmadasEnFecha(fecha: Date): Promise<OrdenParaCorreo[]> {
    return this.prisma.ordenServicio.findMany({
      where: {
        vigente: true,
        firma: { isNot: null },
        operativo: { activo: true, cuadro: { fecha } },
      },
      select: SELECT_ORDEN_CORREO,
      orderBy: [
        { operativo: { identificador: 'asc' } },
        { numeroSecuencial: 'asc' },
      ],
    });
  }

  /** Las órdenes pedidas, para releerlas justo antes de enviar. */
  async buscarPorIds(ids: number[]): Promise<OrdenParaCorreo[]> {
    return this.prisma.ordenServicio.findMany({
      where: { id: { in: ids } },
      select: SELECT_ORDEN_CORREO,
    });
  }

  async guardar(
    datos: DatosEnvioCorreo,
    cliente: Prisma.TransactionClient,
  ): Promise<void> {
    await cliente.ordenEnvioCorreo.create({
      data: {
        ...datos,
        motivo: datos.motivo?.slice(0, 300) ?? null,
        mensajeId: datos.mensajeId?.slice(0, 200) ?? null,
      },
    });
  }
}
