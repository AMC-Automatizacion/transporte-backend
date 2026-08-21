/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Identidad y acceso
 * Archivo: directorio.dto.ts
 * Responsabilidad: Declarar lo que la pantalla recibe del directorio de Auth.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-08-21
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 * NO SE DEVUELVE LA FILA DE AUTH TAL CUAL, y no es ceremonia.
 *
 * `GET /users` de Auth entrega además el bloque de firma electrónica —si la tiene, con qué
 * archivo— y el color con el que se pinta a ese inspector en sus pantallas. Nada de eso
 * significa nada aquí, y arrastrarlo tendría dos costes: la pantalla acabaría mostrando
 * datos de otro sistema que nadie sabría interpretar, y este módulo quedaría atado a un
 * contrato ajeno más ancho de lo que necesita.
 *
 * Se entrega lo que P-07 pinta, ni un campo más.
 * ═══════════════════════════════════════════════════════════════════════════════
 */

import type { FilaDirectorio } from '../../application/directorio-auth.service';

/** Lo que Auth sabe del inspector. Nulo si esa persona no lo es. */
export interface InspectorDto {
  /** `IG` General · `IT` Técnico · `IS` Sustanciador · `IC` CCF/ITCC. */
  tipo: string;
  zonal: string | null;
  codigo: string;
}

/** La ficha local, si existe. Su ausencia es el dato importante de esta pantalla. */
export interface FichaDto {
  id: number;
  apellidos: string;
  nombres: string;
  area: string;
  tipoContrato: string;
  activo: boolean;
}

export interface FilaDirectorioDto {
  authId: number;
  cedula: string;
  /** Nombre completo en un solo campo: Auth no separa apellidos de nombres. */
  nombre: string;
  usuario: string;
  correo: string;
  dependencia: string | null;
  /** Formateados por Auth como `(Subsistema) Rol`. Se muestran tal cual. */
  roles: string[];
  inspector: InspectorDto | null;
  /**
   * `null` ⇒ esa persona **no puede ser convocada a un operativo** todavía.
   *
   * Es la razón de ser de la pantalla, no un adorno: sin ficha no hay a quién asignar, ni
   * reglas de descanso que aplicar, ni orden de servicio que emitir.
   */
  ficha: FichaDto | null;
}

export function aDirectorioResponse(fila: FilaDirectorio): FilaDirectorioDto {
  return {
    authId: fila.authId,
    cedula: fila.cedula,
    nombre: fila.nombre,
    usuario: fila.usuario,
    correo: fila.correo,
    dependencia: fila.dependencia,
    roles: fila.roles,
    inspector: fila.inspector,
    ficha: fila.ficha,
  };
}
