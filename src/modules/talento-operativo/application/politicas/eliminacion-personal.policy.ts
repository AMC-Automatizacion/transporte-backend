/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Maestro de personal
 * Archivo: eliminacion-personal.policy.ts
 * Responsabilidad: Decidir si una ficha de personal se puede ELIMINAR y, si no, decir por qué.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-06
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 * UNA FICHA SOLO SE BORRA SI NO TIENE NINGUNA RELACIÓN (2026-11-06, decisión del negocio).
 *
 * La baja sigue siendo lógica (`DELETE /administracion/personal/:id`). El borrado físico es
 * para la ficha que nunca llegó a usarse —típicamente, un alta equivocada—, y se decide con
 * esta regla única: la usan el listado (que apaga «Eliminar» con este motivo) y la escritura
 * (que responde 409 `PERSONAL_CON_REGISTROS` con el mismo texto). Así no pueden contradecirse.
 *
 * Cuenta como relación, en cualquier fecha y estado:
 *   - una asignación a un operativo (también retirado);
 *   - una orden de servicio;
 *   - un día en el historial de jornada;
 *   - un turno de cobertura;
 *   - una cuenta de usuario vinculada.
 *
 * Las AUSENCIAS propias NO impiden: son datos de la ficha y se borran con ella.
 * ═══════════════════════════════════════════════════════════════════════════════
 */

/** Cuántos registros de otras tablas dependen de una ficha. */
export interface RelacionesPersonal {
  operativos: number;
  ordenes: number;
  historial: number;
  coberturas: number;
  /** Si tiene una cuenta de usuario vinculada (`t_usuario.func_id`). */
  cuenta: boolean;
}

/** Sin ninguna relación: lo que vale para una ficha recién creada. */
export const SIN_RELACIONES: RelacionesPersonal = {
  operativos: 0,
  ordenes: 0,
  historial: 0,
  coberturas: 0,
  cuenta: false,
};

function contar(cantidad: number, singular: string, plural: string): string {
  return `${cantidad} ${cantidad === 1 ? singular : plural}`;
}

/** «a», «a y b», «a, b y c». */
function enumerar(partes: string[]): string {
  if (partes.length <= 1) return partes.join('');
  return `${partes.slice(0, -1).join(', ')} y ${partes[partes.length - 1]}`;
}

/**
 * `null` si la ficha se puede eliminar; si no, el motivo en palabras, nombrando solo lo que
 * tiene: «Tiene 12 operativos, 3 órdenes de servicio y 5 jornadas en el historial. Desactívelo en
 * su lugar.».
 */
export function motivoNoEliminable(
  relaciones: RelacionesPersonal,
): string | null {
  const partes: string[] = [];
  if (relaciones.operativos > 0) {
    partes.push(contar(relaciones.operativos, 'operativo', 'operativos'));
  }
  if (relaciones.ordenes > 0) {
    partes.push(
      contar(relaciones.ordenes, 'orden de servicio', 'órdenes de servicio'),
    );
  }
  if (relaciones.historial > 0) {
    partes.push(
      contar(
        relaciones.historial,
        'jornada en el historial',
        'jornadas en el historial',
      ),
    );
  }
  if (relaciones.coberturas > 0) {
    partes.push(
      contar(
        relaciones.coberturas,
        'turno de cobertura',
        'turnos de cobertura',
      ),
    );
  }
  if (relaciones.cuenta) partes.push('una cuenta de usuario vinculada');

  if (partes.length === 0) return null;
  return `Tiene ${enumerar(partes)}. Desactívelo en su lugar.`;
}
