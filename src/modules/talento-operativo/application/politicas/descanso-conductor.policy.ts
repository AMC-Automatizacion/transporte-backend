/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Políticas de descanso
 * Archivo: descanso-conductor.policy.ts
 * Responsabilidad: Decidir si un conductor puede recibir una asignación.
 * Desarrollador: Steven Matute
 * Fecha: 2026-08-06
 *
 * POL-02. Es **la base** que M-17 aplica al asignar transporte, y por eso vive aquí:
 * las reglas de descanso están en `talento-operativo` y en ningún otro sitio, tanto si
 * protegen a un inspector como si protegen a quien conduce.
 *
 * CUATRO REGLAS, NO SEIS. M-12 dejó escritas las dos primeras y advirtió que las otras
 * exigirían datos que el modelo no guarda. Al implementar M-17 se comprobó que **dos de
 * las cuatro sí eran calculables**: el solapamiento y la jornada del conductor salen de
 * los operativos que ya conduce ese día —`t_operativo.cond_id` con sus horas—, igual que
 * en el personal. Son VAL-21 y VAL-22, que el plan pide expresamente en M-17.
 *
 * Las dos que siguen sin poder aplicarse son el tipo de contrato y el tope de salidas
 * pesadas: `t_conductor` guarda cédula, nombre, teléfono, licencia y vehículo habitual,
 * y no hay proyección de conductores equivalente a `t_historial_jornada`. Inventarlas
 * exigiría datos que el modelo aprobado no tiene. Cuando el negocio entregue el catálogo
 * de conductores (PV-03) sabremos si hacen falta.
 */

import {
  CODIGOS_ERROR,
  type CodigoError,
} from '../../../../common/errors/codigos-error';
import type { RangoHorario } from '../../../operativos/domain/rango-horario';
import type { VeredictoElegibilidad } from './descanso-personal.policy';

const MILISEGUNDOS_POR_DIA = 24 * 60 * 60 * 1000;

/** Operativo que el conductor ya tiene ese día. VAL-21 y VAL-22. */
export interface ConduccionVigente {
  identificador: string;
  rango: RangoHorario;
  horas: number;
}

export interface AntecedentesConductor {
  nombre: string;
  ausencia?: { estado: string; hasta: Date };
  /** Última fecha en la que condujo en una patrulla. RN-44. */
  ultimaPatrulla?: Date | null;
  /** Operativos del mismo día que ya conduce. VAL-21 y VAL-22. */
  conduccionesDelDia?: ConduccionVigente[];
}

export interface ContextoConduccion {
  fecha: Date;
  esPatrulla: boolean;
  diasDescansoPatrulla: number;
  /** Horario del operativo que se pretende asignar. VAL-21 y VAL-22. */
  rango?: RangoHorario;
  jornadaMaximaHoras?: number;
}

/**
 * Aplica las reglas del conductor y devuelve el primer motivo que impide asignarlo.
 *
 * Mismo orden de prioridad que en el personal: primero si está, después si descansó, y
 * al final si el horario cabe.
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

  return (
    reglaSolapamiento(conductor, contexto) ??
    reglaJornadaMaxima(conductor, contexto) ?? { elegible: true }
  );
}

/**
 * VAL-21. El conductor no puede estar en dos operativos con horarios cruzados.
 *
 * La aritmética la resuelve `RangoHorario`, la misma que usa el personal: el cruce de
 * medianoche es el punto de error más probable del sistema (FASE3 §OV-02) y no admite
 * una segunda versión.
 */
function reglaSolapamiento(
  conductor: AntecedentesConductor,
  contexto: ContextoConduccion,
): VeredictoElegibilidad | undefined {
  if (!contexto.rango || !conductor.conduccionesDelDia) return undefined;

  const conflicto = conductor.conduccionesDelDia.find((conduccion) =>
    conduccion.rango.seSolapaCon(contexto.rango as RangoHorario),
  );

  if (!conflicto) return undefined;

  return sinElegir(
    CODIGOS_ERROR.SOLAPAMIENTO_HORARIO,
    `${conductor.nombre} ya conduce en el operativo ${conflicto.identificador} de ${conflicto.rango.toString()}, que se cruza con este horario.`,
  );
}

/**
 * VAL-22. La suma de horas al volante no supera la jornada máxima.
 *
 * Mismo umbral configurable que el personal —`JORNADA_MAXIMA_HORAS`—, y por el mismo
 * motivo: los accidentes que originaron el proyecto vinieron de jornadas encadenadas, y
 * quien conduce fatigado es exactamente el riesgo del que hablaban las transcripciones.
 */
function reglaJornadaMaxima(
  conductor: AntecedentesConductor,
  contexto: ContextoConduccion,
): VeredictoElegibilidad | undefined {
  if (
    !contexto.rango ||
    !conductor.conduccionesDelDia ||
    contexto.jornadaMaximaHoras === undefined
  ) {
    return undefined;
  }

  const acumuladas = conductor.conduccionesDelDia.reduce(
    (suma, conduccion) => suma + conduccion.horas,
    0,
  );
  const total = acumuladas + contexto.rango.duracionHoras;

  if (total <= contexto.jornadaMaximaHoras) return undefined;

  return sinElegir(
    CODIGOS_ERROR.JORNADA_MAXIMA_SUPERADA,
    `${conductor.nombre} acumularía ${total} horas al volante ese día y el máximo es ${contexto.jornadaMaximaHoras}.`,
  );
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
