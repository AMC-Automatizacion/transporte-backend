/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Documentos
 * Archivo: estado-transporte-visible.ts
 * Responsabilidad: Decir en UN solo sitio qué estado de transporte se lee en la Matriz, la Jornada, el Excel y el PDF.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-18
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 * EL ESTADO GUARDADO NO ES EL ESTADO QUE SE LEE (2026-11-18).
 *
 * Todo operativo nace con `oper_estado_transporte = PENDIENTE` (RN-40) y solo la DAF lo cambia.
 * En un formulario que no habilita vehículo (`NO_APLICA`, RN-41/42) o con el tipo «Propios medios»
 * u «Otra institución», la DAF no tiene nada que decidir: el operativo se quedaba «Pendiente» para
 * siempre, con «Propios medios» / «No se activa» en Conductor y Placa justo al lado
 * (OCF-001-18-NOV-2026), y el Resumen lo contaba entre los pendientes.
 *
 * Esta regla solo cambia lo que SE MUESTRA. La columna no se toca: la bandeja de la DAF, las
 * alertas y la planificación siguen leyendo el estado guardado. El frontend tiene su espejo en
 * `utils/estadoTransporte.util.ts` (`estadoTransporteVisible`): si cambia uno, cambie el otro.
 * ═══════════════════════════════════════════════════════════════════════════════
 */

import {
  pideVehiculoDaf,
  type TipoTransporteValor,
} from '../../operativos/domain/tipo-transporte';

export type EstadoTransporteVisible =
  | 'PENDIENTE'
  | 'ASIGNADO'
  | 'PROPIOS_MEDIOS'
  | 'OTRA_INSTITUCION';

/** Lo que se lee en la columna Estado. */
export const NOMBRE_ESTADO_VISIBLE: Record<EstadoTransporteVisible, string> = {
  PENDIENTE: 'Pendiente',
  ASIGNADO: 'Asignado',
  PROPIOS_MEDIOS: 'Propios medios',
  OTRA_INSTITUCION: 'Otra institución',
};

/**
 * El estado que se lee. Una asignación real manda (como en Conductor y Placa, donde el nombre
 * asignado va primero); después, el tipo sin vehículo de la DAF; después, el formulario sin
 * vehículo. Lo demás es el estado guardado.
 */
export function estadoTransporteVisible(operativo: {
  estadoTransporte: 'PENDIENTE' | 'ASIGNADO' | 'PROPIOS_MEDIOS';
  tipoTransporte: TipoTransporteValor;
  politicaVehiculo: string;
}): EstadoTransporteVisible {
  if (operativo.estadoTransporte === 'ASIGNADO') return 'ASIGNADO';
  if (operativo.tipoTransporte === 'OTRA_INSTITUCION')
    return 'OTRA_INSTITUCION';
  if (
    operativo.estadoTransporte === 'PROPIOS_MEDIOS' ||
    !pideVehiculoDaf(operativo.tipoTransporte) ||
    operativo.politicaVehiculo === 'NO_APLICA'
  ) {
    return 'PROPIOS_MEDIOS';
  }
  return 'PENDIENTE';
}
