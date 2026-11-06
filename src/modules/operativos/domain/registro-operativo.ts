/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Objetos de valor del dominio
 * Archivo: registro-operativo.ts
 * Responsabilidad: Decidir en UN solo sitio si un operativo se agrupa en pantalla con los demás
 *                  de su registro (lote).
 * Desarrollador: Jose Sosa
 * Fecha: 2026-10-27
 *
 * TODO OPERATIVO LLEVA SU ID DE REGISTRO (2026-10-27). `oper_grupo_registro` ya no es nulo: cada
 * registro recibe un UUID, y lo comparten los operativos que nacen de él (la patrulla 5/6 y el 8
 * reparten uno por persona/código). Antes «nulo» quería decir «va suelto»; ahora eso lo dice esta
 * regla: solo los formularios `variosPorPersona` se agrupan, y el adicional va siempre suelto.
 */

import { representanteDelRegistro } from './registro-por-zonas';

/** ¿El operativo se pinta como parte de un bloque de su registro (patrulla 5/6 u 8)? */
export const esLoteDeRegistro = (operativo: {
  origenId: number | null;
  formulario: { variosPorPersona: boolean };
}): boolean =>
  operativo.formulario.variosPorPersona && operativo.origenId === null;

/**
 * EL REPRESENTANTE DE UN REGISTRO AGRUPADO ante la DAF (2026-11-04: patrulla 5/6 y 8, una sola
 * regla). De él cuelgan los tramos del registro; los demás códigos reciben su reflejo.
 *
 *   1. Solo cuentan los códigos del ROL DUEÑO: el que registró, que es el `creadoPorRol` del código
 *      más antiguo (menor `oper_id`). Así el código que aporta el DMIT a una patrulla nunca pasa a
 *      representarla, aunque su secuencial sea menor.
 *   2. Entre ellos, `representanteDelRegistro`: el primero de la zona principal, por secuencial.
 *   3. Si el dueño ya no tiene códigos, se elige entre todos.
 *
 * En el 8 todos los códigos son del mismo rol, así que el representante es el de siempre.
 */
export function representanteDeLote<
  T extends {
    id: number;
    secuencial: number;
    zonalId: number | null;
    creadoPorRol: string | null;
  },
>(miembros: readonly T[], zonaPrincipalId: number | null): T | undefined {
  if (miembros.length === 0) return undefined;
  const dueno = [...miembros].sort((a, b) => a.id - b.id)[0].creadoPorRol;
  const delDueno = miembros.filter((m) => m.creadoPorRol === dueno);
  return representanteDelRegistro(
    delDueno.length > 0 ? delDueno : miembros,
    zonaPrincipalId,
  );
}
