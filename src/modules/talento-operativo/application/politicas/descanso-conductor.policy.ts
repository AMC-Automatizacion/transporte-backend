/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Políticas de descanso
 * Archivo: descanso-conductor.policy.ts
 * Responsabilidad: Decidir si un conductor puede recibir una asignación.
 * Desarrollador: Steven Matute
 * Fecha: 2026-08-06
 *
 * POL-02. Es **la base** que M-17 aplicará al asignar transporte, y por eso vive aquí:
 * las reglas de descanso están en `talento-operativo` y en ningún otro sitio, tanto si
 * protegen a un inspector como si protegen a quien conduce.
 *
 * DOS REGLAS, NO SEIS. Un conductor no tiene tipo de contrato en el modelo, ni jornada
 * consolidada, ni tope de salidas pesadas: `t_conductor` guarda cédula, nombre,
 * teléfono, licencia y vehículo habitual. Lo que sí tiene es disponibilidad —comparte
 * `t_disponibilidad` con el personal y los vehículos— y un historial de patrullas
 * reconstruible desde los operativos que condujo.
 *
 * Añadir aquí las otras cuatro exigiría inventar datos que el modelo aprobado no
 * guarda. Cuando el negocio entregue el catálogo de conductores (PV-03) sabremos si
 * hace falta más.
 */

import {
  CODIGOS_ERROR,
  type CodigoError,
} from '../../../../common/errors/codigos-error';
import type { VeredictoElegibilidad } from './descanso-personal.policy';

const MILISEGUNDOS_POR_DIA = 24 * 60 * 60 * 1000;

export interface AntecedentesConductor {
  nombre: string;
  ausencia?: { estado: string; hasta: Date };
  /** Última fecha en la que condujo en una patrulla. RN-44. */
  ultimaPatrulla?: Date | null;
}

export interface ContextoConduccion {
  fecha: Date;
  esPatrulla: boolean;
  diasDescansoPatrulla: number;
}

/**
 * Aplica las reglas del conductor y devuelve el primer motivo que impide asignarlo.
 *
 * Mismo orden de prioridad que en el personal: primero si está, después si descansó.
 */
export function verificarDescansoConductor(
  conductor: AntecedentesConductor,
  contexto: ContextoConduccion,
): VeredictoElegibilidad {
  if (conductor.ausencia) {
    return sinElegir(
      CODIGOS_ERROR.PERSONA_NO_DISPONIBLE,
      `${conductor.nombre} no está disponible: registra ${conductor.ausencia.estado.toLowerCase().replace('_', ' ')} hasta el ${conductor.ausencia.hasta.toISOString().slice(0, 10)}.`,
    );
  }

  // RN-44. El conductor que condujo en patrulla el día anterior tampoco repite.
  if (contexto.esPatrulla && conductor.ultimaPatrulla) {
    const dias = diferenciaEnDias(conductor.ultimaPatrulla, contexto.fecha);

    if (dias >= 0 && dias <= contexto.diasDescansoPatrulla) {
      return sinElegir(
        CODIGOS_ERROR.CONDUCTOR_PATRULLA_CONSECUTIVA,
        `${conductor.nombre} condujo en patrulla ${dias === 0 ? 'ese mismo día' : dias === 1 ? 'el día anterior' : `hace ${dias} días`} y no puede repetir.`,
      );
    }
  }

  return { elegible: true };
}

function sinElegir(codigo: CodigoError, motivo: string): VeredictoElegibilidad {
  return { elegible: false, codigo, motivo };
}

function diferenciaEnDias(desde: Date, hasta: Date): number {
  const inicio = Date.UTC(
    desde.getUTCFullYear(),
    desde.getUTCMonth(),
    desde.getUTCDate(),
  );
  const fin = Date.UTC(
    hasta.getUTCFullYear(),
    hasta.getUTCMonth(),
    hasta.getUTCDate(),
  );
  return Math.round((fin - inicio) / MILISEGUNDOS_POR_DIA);
}
