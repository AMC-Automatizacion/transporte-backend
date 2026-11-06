/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Transporte DAF · registro agrupado (patrulla 5/6 y registro por zonas del 8)
 * Archivo: tramos-registro-agrupado.ts
 * Responsabilidad: Punto de entrada del reporte (o la limpieza) de tramos de los registros agrupados.
 * Fecha: 2026-10-28
 *
 * Se compila con el resto de `src/` y corre en el contenedor sin `ts-node`:
 *
 *   node dist/scripts/tramos-registro-agrupado.js                          → solo reporta
 *   node dist/scripts/tramos-registro-agrupado.js --aplicar --usuario=<id> → borra los sin conductor
 *
 * La lógica vive en `tramos-registro-agrupado.logica.ts`. Aquí solo se abre y cierra la conexión.
 */

import { PrismaClient } from '@prisma/client';

import {
  ejecutarRegistroAgrupado,
  leerOpciones,
} from './tramos-registro-agrupado.logica';

async function principal(): Promise<void> {
  const prisma = new PrismaClient();
  try {
    await ejecutarRegistroAgrupado(
      prisma,
      leerOpciones(process.argv.slice(2)),
      (texto) => process.stdout.write(`${texto}\n`),
    );
  } finally {
    await prisma.$disconnect();
  }
}

principal().catch((error: unknown) => {
  process.stderr.write(
    `La limpieza de tramos no se aplicó: ${error instanceof Error ? error.message : String(error)}\n`,
  );
  process.exitCode = 1;
});
