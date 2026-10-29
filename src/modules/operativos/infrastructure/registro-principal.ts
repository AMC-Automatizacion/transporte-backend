import type { Prisma } from '@prisma/client';

import type { PrismaService } from '../../../prisma/prisma.service';
import { gruposPorZonas } from '../domain/zona-principal';

/**
 * La zona principal de los registros por zonas de una lista de operativos (2026-10-28, Form 8), en
 * UNA consulta: `grupoRegistro → zona_id`. Los listados la usan para poner la principal primero.
 * Sin registros por zonas en la lista, no consulta nada.
 */
export async function zonasPrincipalesDe(
  cliente: PrismaService | Prisma.TransactionClient,
  operativos: readonly {
    grupoRegistro: string;
    formulario: { cantidadPorZona: boolean };
  }[],
): Promise<Map<string, number>> {
  const grupos = gruposPorZonas(operativos);
  if (grupos.length === 0) return new Map();
  const filas = await cliente.registroOperativo.findMany({
    where: { grupoRegistro: { in: grupos } },
    select: { grupoRegistro: true, zonaId: true },
  });
  return new Map(filas.map((fila) => [fila.grupoRegistro, fila.zonaId]));
}
