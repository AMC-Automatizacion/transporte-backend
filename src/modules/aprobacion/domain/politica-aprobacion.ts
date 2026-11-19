/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Aprobación de la Jornada del Día
 * Archivo: politica-aprobacion.ts
 * Responsabilidad: Decidir qué transición admite cada estado, quién la hace y qué la impide.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-12
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 * CUATRO ESTADOS, CINCO ACCIONES, DOS PAPELES. Sin base de datos ni reloj: pura.
 *
 *   BORRADOR ──enviar──▶ EN_REVISION ──aprobar──▶ APROBADO ──reabrir──▶ DEVUELTO
 *       ▲                 │    │
 *       └────retirar──────┘    └──devolver──▶ DEVUELTO ──enviar (reenviar)──▶ EN_REVISION
 *
 *   · Quien LLENA (el rol del departamento) envía, reenvía y retira.
 *   · El APROBADOR de ese departamento aprueba, devuelve y reabre.
 *
 * REABRIR (2026-11-18, decisión del negocio): una jornada APROBADA se reabre para agregar
 * operativos de urgencia. La reabre el Aprobador de ese departamento, con motivo obligatorio, y
 * queda DEVUELTA: así se edita aunque la ventana de carga haya cerrado, y vuelve a pasar por
 * aprobación. Un cuadro ya firmado por la Dirección no llega aquí (`exigirCuadro`).
 *
 * Lo que la acción no admite por el estado es un 409 (`TRANSICION_NO_PERMITIDA`); lo que falta
 * del pedido —el comentario de «Devolver»— es un 400; y reenviar con observaciones abiertas es
 * un 409 con el texto que el funcionario lee tal cual.
 * ═══════════════════════════════════════════════════════════════════════════════
 */

import { AccionAprobacion, EstadoAprobacion } from '@prisma/client';

import { CODIGOS_ERROR } from '../../../common/errors/codigos-error';
import {
  ReglaNegocioError,
  ValidacionError,
} from '../../../common/errors/errores-dominio';

/** Lo que se pide desde la pantalla. «Reenviar» es enviar desde DEVUELTO. */
export type AccionPedida =
  | 'enviar'
  | 'retirar'
  | 'aprobar'
  | 'devolver'
  | 'reabrir';

/** Quién puede pedir cada acción. */
export type Papel = 'LLENA' | 'APROBADOR';

export const PAPEL_DE: Record<AccionPedida, Papel> = {
  enviar: 'LLENA',
  retirar: 'LLENA',
  aprobar: 'APROBADOR',
  devolver: 'APROBADOR',
  reabrir: 'APROBADOR',
};

/** El estado en palabras, como lo dicen la barra, la franja de la Matriz y el Excel. */
export const NOMBRE_ESTADO_APROBACION: Record<EstadoAprobacion, string> = {
  BORRADOR: 'Borrador',
  EN_REVISION: 'En revisión',
  DEVUELTO: 'Devuelto',
  APROBADO: 'Aprobado',
};

/** Lo que una transición válida produce. */
export interface Transicion {
  nuevo: EstadoAprobacion;
  accion: AccionAprobacion;
}

const NOMBRE_ACCION: Record<AccionPedida, string> = {
  enviar: 'enviar a aprobación',
  retirar: 'retirar el envío',
  aprobar: 'aprobar',
  devolver: 'devolver',
  reabrir: 'reabrir',
};

/** «Marque como resueltas las 3 observaciones antes de reenviar» (en singular si es una). */
export function textoObservacionesAbiertas(cantidad: number): string {
  return cantidad === 1
    ? 'Marque como resuelta la observación antes de reenviar.'
    : `Marque como resueltas las ${cantidad} observaciones antes de reenviar.`;
}

/**
 * La transición que produce `accion` desde `estado`, o el error que la impide.
 *
 * @param abiertas observaciones POR OPERATIVO sin resolver: impiden reenviar.
 */
export function transicion(
  estado: EstadoAprobacion,
  accion: AccionPedida,
  contexto: { comentario?: string | null; abiertas: number },
): Transicion {
  const comentario = contexto.comentario?.trim() ?? '';

  const rechazar = (): never => {
    throw new ReglaNegocioError(
      CODIGOS_ERROR.TRANSICION_NO_PERMITIDA,
      `No se puede ${NOMBRE_ACCION[accion]}: la jornada está ${NOMBRE_ESTADO_APROBACION[estado].toLowerCase()}.`,
      { estado, accion },
    );
  };

  switch (accion) {
    case 'enviar':
      if (estado === EstadoAprobacion.BORRADOR) {
        return {
          nuevo: EstadoAprobacion.EN_REVISION,
          accion: AccionAprobacion.ENVIAR,
        };
      }
      if (estado === EstadoAprobacion.DEVUELTO) {
        if (contexto.abiertas > 0) {
          throw new ReglaNegocioError(
            CODIGOS_ERROR.OBSERVACIONES_ABIERTAS,
            textoObservacionesAbiertas(contexto.abiertas),
            { abiertas: contexto.abiertas },
          );
        }
        return {
          nuevo: EstadoAprobacion.EN_REVISION,
          accion: AccionAprobacion.REENVIAR,
        };
      }
      return rechazar();

    case 'retirar':
      if (estado !== EstadoAprobacion.EN_REVISION) return rechazar();
      return {
        nuevo: EstadoAprobacion.BORRADOR,
        accion: AccionAprobacion.RETIRAR,
      };

    case 'aprobar':
      if (estado !== EstadoAprobacion.EN_REVISION) return rechazar();
      return {
        nuevo: EstadoAprobacion.APROBADO,
        accion: AccionAprobacion.APROBAR,
      };

    case 'devolver':
      if (estado !== EstadoAprobacion.EN_REVISION) return rechazar();
      if (!comentario) {
        throw new ValidacionError(
          'Escriba el motivo para devolver la jornada.',
          { campo: 'comentario' },
        );
      }
      return {
        nuevo: EstadoAprobacion.DEVUELTO,
        accion: AccionAprobacion.DEVOLVER,
      };

    case 'reabrir':
      if (estado !== EstadoAprobacion.APROBADO) return rechazar();
      if (!comentario) {
        throw new ValidacionError(
          'Escriba el motivo para reabrir la jornada.',
          { campo: 'comentario' },
        );
      }
      return {
        nuevo: EstadoAprobacion.DEVUELTO,
        accion: AccionAprobacion.REABRIR,
      };
  }
}

/**
 * Por qué la jornada no admite cambios en este estado, o `null` si los admite. Es el texto del
 * 409 de cualquier escritura y del tooltip del ✎ en la pantalla.
 */
export function motivoDeBloqueo(estado: EstadoAprobacion): string | null {
  if (estado === EstadoAprobacion.EN_REVISION) {
    return 'En revisión: use «Retirar envío» para editar.';
  }
  if (estado === EstadoAprobacion.APROBADO) {
    return 'Jornada aprobada: no se puede editar.';
  }
  return null;
}

/** El error de una escritura sobre una jornada bloqueada. */
export function errorDeBloqueo(estado: EstadoAprobacion): ReglaNegocioError {
  return new ReglaNegocioError(
    CODIGOS_ERROR.JORNADA_EN_APROBACION,
    motivoDeBloqueo(estado) ?? 'La jornada no admite cambios.',
    { estado },
  );
}
