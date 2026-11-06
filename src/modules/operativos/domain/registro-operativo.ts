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

/** ¿El operativo se pinta como parte de un bloque de su registro (patrulla 5/6 u 8)? */
export const esLoteDeRegistro = (operativo: {
  origenId: number | null;
  formulario: { variosPorPersona: boolean };
}): boolean =>
  operativo.formulario.variosPorPersona && operativo.origenId === null;
