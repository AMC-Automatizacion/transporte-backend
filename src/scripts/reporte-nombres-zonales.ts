/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Formularios y catálogos
 * Archivo: reporte-nombres-zonales.ts
 * Responsabilidad: Punto de entrada del reporte de nombres de zonales (solo lectura).
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-05
 *
 * Se compila con el resto de `src/` y corre en el contenedor sin `ts-node`:
 *
 *   node dist/scripts/reporte-nombres-zonales.js     (o `npm run reporte:nombres-zonales`)
 *
 * La lógica vive en `reporte-nombres-zonales.logica.ts`. Aquí solo se abre y cierra la conexión.
 */

import { PrismaClient } from '@prisma/client';

import {
  buscarNombresDistintos,
  formatearReporte,
} from './reporte-nombres-zonales.logica';

async function principal(): Promise<void> {
  const prisma = new PrismaClient();
  try {
    const resultado = await buscarNombresDistintos(prisma);
    process.stdout.write(`${formatearReporte(resultado)}\n`);
  } finally {
    await prisma.$disconnect();
  }
}

principal().catch((error: unknown) => {
  process.stderr.write(
    `No se pudo generar el reporte: ${error instanceof Error ? error.message : String(error)}\n`,
  );
  process.exitCode = 1;
});
