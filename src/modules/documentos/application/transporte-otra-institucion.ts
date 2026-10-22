/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Documentos
 * Archivo: transporte-otra-institucion.ts
 * Responsabilidad: Nombrar en la Matriz, la Jornada y el PDF el transporte de otra institución.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-10-23
 *
 * VEHÍCULO DE OTRA INSTITUCIÓN. La DAF no asigna conductor ni placa, así que las dos celdas
 * quedaban «Pendiente» o en blanco, que es justo lo que NO son. Se dicen con palabras, como
 * «Propios medios» / «No se activa»: el conductor es «Otra institución» y la placa «No se activa».
 * Cuál institución lo presta, si hace falta decirlo, va en las observaciones del operativo. Un solo
 * sitio para que pantalla y PDF digan lo mismo.
 */

/** Lo que va en la celda del conductor. */
export const CONDUCTOR_OTRA_INSTITUCION = 'Otra institución';

/** Lo que va en la celda de la placa: la DAF no activa vehículo. */
export const PLACA_OTRA_INSTITUCION = 'No se activa';

/** Conductor y placa de un operativo en vehículo de otra institución, o `null` si no lo es. */
export function celdasDeOtraInstitucion(operativo: {
  tipoTransporte: string;
}): { conductor: string; placa: string } | null {
  if (operativo.tipoTransporte !== 'OTRA_INSTITUCION') return null;
  return {
    conductor: CONDUCTOR_OTRA_INSTITUCION,
    placa: PLACA_OTRA_INSTITUCION,
  };
}
