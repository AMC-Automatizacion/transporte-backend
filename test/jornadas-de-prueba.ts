/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Pruebas de integración
 * Archivo: jornadas-de-prueba.ts
 * Responsabilidad: Dar a las suites de integración los ids de las dos jornadas laborales sembradas.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-10-23
 *
 * LA JORNADA LABORAL REEMPLAZA AL TIPO DE CONTRATO (2026-10-23). Las fichas de prueba que antes
 * nacían «de nombramiento» nacen con la jornada «Lunes a Viernes 8 horas», y las «ocasionales» con
 * la «Lunes a Domingo 24/7»: así cada prueba conserva el sentido que tenía. Las dos las siembra la
 * migración 20261023100000 en toda base, también en la de pruebas, y se buscan por su NOMBRE: el
 * id lo asigna la base. Se cargan en `beforeAll`, con `cargarJornadas(prisma)`.
 */

import type { PrismaClient } from '@prisma/client';

export const NOMBRE_JORNADA_LV = 'Lunes a Viernes 8 horas';
export const NOMBRE_JORNADA_24_7 = 'Lunes a Domingo 24/7';

/** Los ids, ya cargados. `lv` = lo que era nombramiento; `total` = lo que era ocasional (24/7). */
export const JORNADAS = { lv: 0, total: 0 };

export async function cargarJornadas(
  prisma: Pick<PrismaClient, 'jornadaLaboral'>,
): Promise<void> {
  const filas = await prisma.jornadaLaboral.findMany({
    where: { nombre: { in: [NOMBRE_JORNADA_LV, NOMBRE_JORNADA_24_7] } },
    select: { id: true, nombre: true },
  });
  const id = (nombre: string): number => {
    const fila = filas.find((f) => f.nombre === nombre);
    if (!fila) {
      throw new Error(
        `Falta la jornada «${nombre}» en la base de pruebas: aplique la migración 20261023100000.`,
      );
    }
    return fila.id;
  };
  JORNADAS.lv = id(NOMBRE_JORNADA_LV);
  JORNADAS.total = id(NOMBRE_JORNADA_24_7);
}
