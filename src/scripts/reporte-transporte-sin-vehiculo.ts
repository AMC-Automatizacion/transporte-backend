/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Transporte requerido
 * Archivo: reporte-transporte-sin-vehiculo.ts
 * Responsabilidad: Punto de entrada del reporte del transporte en formularios sin vehículo (solo lectura).
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-09
 *
 * Se compila con el resto de `src/` y corre en el contenedor sin `ts-node`:
 *
 *   node dist/scripts/reporte-transporte-sin-vehiculo.js   (o `npm run reporte:transporte-sin-vehiculo`)
 *
 * La lógica vive en `reporte-transporte-sin-vehiculo.logica.ts`. Aquí solo se abre y cierra la conexión.
 */

import { PrismaClient } from '@prisma/client';

import {
  buscarTransporteSinVehiculo,
  formatearReporte,
} from './reporte-transporte-sin-vehiculo.logica';

async function principal(): Promise<void> {
  const prisma = new PrismaClient();
  try {
    const resultado = await buscarTransporteSinVehiculo(prisma);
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
