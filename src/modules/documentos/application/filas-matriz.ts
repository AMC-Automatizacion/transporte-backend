/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Matriz consolidada
 * Archivo: filas-matriz.ts
 * Responsabilidad: Componer la fila de un operativo de la matriz, la misma para la pantalla y el Excel.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-12
 *
 * VIVÍA EN `presentation/dto/matriz.dto.ts` hasta el 2026-11-12. Bajó a la capa de aplicación
 * porque el Excel de la matriz (`exportador-matriz-xlsx.ts`) y la agrupación
 * (`agrupacion-matriz.ts`) la necesitan: así la pantalla, el Excel y los totales leen la MISMA
 * fila, con los mismos textos («Propios medios», «No se activa», las notas).
 */

import {
  PoliticaVehiculo,
  type EstadoTransporte,
  type TipoTransporte,
} from '@prisma/client';

import {
  notasDeOperativo,
  type NotaOperativo,
} from '../../../common/notas/notas-operativo';
import type { Alerta } from '../../operativos/application/politicas/alertas-operativo';
import { esLoteDeRegistro } from '../../operativos/domain/registro-operativo';
import { esZonaPrincipal } from '../../operativos/domain/zona-principal';
import type {
  AprobacionCompartida,
  AprobacionOperativo,
} from '../../aprobacion/domain/estado-compartido';
import type { OperativoDeMatriz } from '../infrastructure/matriz.repository';
import type {
  AprobacionDeSeccion,
  AtribucionPersona,
} from './aprobacion-por-persona';
import {
  estadoTransporteVisible,
  type EstadoTransporteVisible,
} from './estado-transporte-visible';
import { comoHoraInstitucional } from './reglas-matriz';
import { textoDeTipoControl } from './tipo-control-texto';
import { celdasDeOtraInstitucion } from './transporte-otra-institucion';
import type { ConEsperaDaf } from '../domain/alertas-daf';
import { sinTramiteDe } from '../../operativos/domain/tramite-por-identificador';

/** Una fila de la matriz: un operativo, con las nueve columnas más observaciones. */
export interface FilaMatriz {
  id: number;
  identificador: string;
  /** Id único del registro (2026-10-27): siempre presente; lo comparten los operativos que nacen de él. */
  grupoRegistro: string;
  /** Se agrupa con su registro (patrulla 5/6 u 8). Lo decide `esLoteDeRegistro`, no el id. */
  esLote: boolean;
  /** Registro por zonas del 8 (2026-10-28): de la zona principal. `null` en los demás. */
  esZonaPrincipal: boolean | null;
  /**
   * ═══════════════════════════════════════════════════════════════════════════════
   * DE QUÉ OPERATIVO NACE, SI ES UN ADICIONAL. Agregado el 2026-08-20.
   *
   * AMPLÍA UN DOCUMENTO APROBADO, y por eso vale la pena decir por qué. La matriz se
   * firma y se distribuye, y desde que la Dirección puede sumar un adicional a un cuadro
   * ya cerrado, **existen dos versiones del mismo documento**. Quien compare la de las
   * 16H00 con la de las 18H00 tiene que ver qué se añadió y de dónde salió.
   *
   * El prefijo `OCAPMO` ya lo delata a quien lo conozca; esto lo dice con palabras, que
   * es lo que exige la regla 6: ninguna información depende de un detalle que hay que
   * saber interpretar.
   * ═══════════════════════════════════════════════════════════════════════════════
   */
  esAdicional: boolean;
  /** Identificador del operativo del que nace. Nulo en un operativo ordinario. */
  origen: string | null;
  horario: string;
  /**
   * ═══════════════════════════════════════════════════════════════════════════════
   * CON TELÉFONO DESDE EL 2026-08-27, y no es un capricho de pantalla.
   *
   * `FASE2 §16.1` verifica contra la Hoja2 del Excel que la columna 3 del cuadro es
   * **PERSONAL ASIGNADO / TELÉFONO**, y RF-015 lo pide con prioridad alta: «recuperar el
   * teléfono desde el maestro sin permitir su edición». HU-07 explica para qué —a un
   * funcionario lo llamaron un domingo por un operativo que no era el suyo—.
   *
   * NO CUESTA NI UNA CONSULTA: `matriz.repository` ya carga `funcionario: true` entero.
   *
   * SALE DEL MAESTRO EN CADA LECTURA, no de una copia guardada en la asignación. Es
   * RN-34: un teléfono corregido en P-07 tiene que corregirse en el cuadro, y una copia
   * en `t_asignacion_personal` dejaría el número viejo en la fila para siempre.
   *
   * `null` ES UN CASO REAL, no teórico: hay fichas del maestro sin teléfono. La pantalla
   * lo dice con palabras; aquí viaja tal cual, sin inventar un guion.
   * ═══════════════════════════════════════════════════════════════════════════════
   */
  personal: ({
    funcionarioId: number;
    nombre: string;
    telefono: string | null;
    /** El cargo ACTUAL del Maestro (`func_cargo`, 2026-10-30), como en Mis operativos; `null` sin cargo. */
    cargo: string | null;
    esResponsable: boolean;
    /**
     * Horario EFECTIVO de la persona (2026-09-08): su ventana propia si la tiene, o la del
     * operativo. Permite que la fila muestre turnos distintos para quienes comparten operativo.
     */
    horaInicio: string;
    horaFin: string;
  } & AtribucionPersona)[];
  /**
   * APROBACIÓN POR PERSONA (2026-11-19): el estado del operativo (del registro, en la patrulla)
   * cuando tiene personal de más de un departamento; `null` si es de uno solo.
   */
  aprobacionCompartida: AprobacionCompartida | null;
  /** El estado de aprobación del registro, compartido o no (2026-11-19, entrega unificada). */
  aprobacionOperativo: AprobacionOperativo;
  zonales: string[];
  puntoEncuentro: string;
  tipoControl: string;
  instituciones: string[];
  conductor: string | null;
  placa: string | null;
  /** Notas del operativo (bitácora, 2026-09-09): los textos, en orden. La matriz las pinta separadas. */
  observaciones: string[];
  /**
   * Las notas de la celda Observaciones (2026-10-19, plan «notas-jornada-matriz»): la bitácora con
   * su autor y la tarjeta COMPARTIDA, la más reciente primero. La Dirección ve el día entero, así
   * que la COMPARTIDA va siempre completa.
   */
  notas: NotaOperativo[];
  estadoTransporte: EstadoTransporte;
  /**
   * Lo que se lee en la columna Estado (2026-11-18): sin vehículo de la DAF no es «Pendiente»
   * (`estado-transporte-visible.ts`). `estadoTransporte` sigue siendo el guardado.
   */
  estadoVisible: EstadoTransporteVisible;
  /** Transporte pedido (2026-10-23): con OTRA_INSTITUCION el distintivo no dice «Pendiente». */
  tipoTransporte: TipoTransporte;
  esNocturno: boolean;
  /** POL-06. Por celda: la pantalla sabe cuál marcar en Amarillo de Alerta. */
  alertas: Alerta[];
  /**
   * Pide vehículo DAF y la jornada aún no está aprobada por todas las áreas (2026-12-09): sus
   * alertas de la DAF se ocultaron y las celdas de transporte dicen que se asigna después.
   */
  esperaDaf: boolean;
  /**
   * TRÁMITE POR IDENTIFICADOR (2026-12-10): el memorando y el motivo del id sin trámite, que la
   * pantalla y las exportaciones escriben bajo el identificador. `null` en los demás.
   */
  sinTramite: { memorando: string; motivo: string } | null;
}

export function aFilaMatriz(
  operativo: OperativoDeMatriz & ConEsperaDaf,
  formulario: { variosPorPersona: boolean },
  aprobacion: AprobacionDeSeccion,
): FilaMatriz {
  return {
    id: operativo.id,
    identificador: operativo.identificador,
    grupoRegistro: operativo.grupoRegistro,
    esLote: esLoteDeRegistro({ origenId: operativo.origenId, formulario }),
    esZonaPrincipal: esZonaPrincipal(operativo),
    // Se deriva de `origenId`, que es la columna, y no de la relación cargada: los dos
    // dicen lo mismo, pero la columna es la fuente y la relación su reflejo.
    esAdicional: operativo.origenId !== null,
    origen: operativo.origen?.identificador ?? null,
    horario: `${comoHoraInstitucional(operativo.horaInicio)} A ${comoHoraInstitucional(operativo.horaFin)}`,
    personal: operativo.personal.map((fila) => ({
      funcionarioId: fila.funcionarioId,
      nombre: `${fila.funcionario.apellidos} ${fila.funcionario.nombres}`,
      telefono: fila.funcionario.telefono,
      cargo: fila.funcionario.cargo?.trim() || null,
      esResponsable: fila.esResponsable,
      horaInicio: fila.horaInicio ?? operativo.horaInicio,
      horaFin: fila.horaFin ?? operativo.horaFin,
      ...aprobacion.persona(fila.id),
    })),
    aprobacionCompartida: aprobacion.compartida(operativo),
    aprobacionOperativo: aprobacion.operativo(operativo),
    zonales: operativo.zonales.map((fila) => fila.zonal.nombre),
    puntoEncuentro:
      operativo.puntoEncuentro?.nombre ?? operativo.puntoLibre ?? '',
    tipoControl: textoDeTipoControl(operativo),
    instituciones: operativo.instituciones.map(
      (fila) => fila.institucion.sigla,
    ),
    // RN-41 y RN-42. Un formulario `NO_APLICA` opera por PROPIOS MEDIOS: no lleva conductor ni
    // placa por definición. Se dice con palabras, como en P-02: «Propios medios» / «No se activa»,
    // en vez de dejar la celda en blanco. Solo cuando no hay conductor/placa asignados.
    // Vehículo de otra institución (2026-10-23): «Otra institución» / «No se activa», como propios medios.
    conductor:
      operativo.conductor?.nombreCompleto ??
      celdasDeOtraInstitucion(operativo)?.conductor ??
      (operativo.formulario.politicaVehiculo === PoliticaVehiculo.NO_APLICA
        ? 'Propios medios'
        : null),
    placa:
      operativo.vehiculo?.placa ??
      celdasDeOtraInstitucion(operativo)?.placa ??
      (operativo.formulario.politicaVehiculo === PoliticaVehiculo.NO_APLICA
        ? 'No se activa'
        : null),
    tipoTransporte: operativo.tipoTransporte,
    observaciones: operativo.observaciones.map((nota) => nota.texto),
    notas: notasDeOperativo(operativo, operativo.autores ?? {}),
    estadoTransporte: operativo.estadoTransporte,
    estadoVisible: estadoTransporteVisible({
      estadoTransporte: operativo.estadoTransporte,
      tipoTransporte: operativo.tipoTransporte,
      politicaVehiculo: operativo.formulario.politicaVehiculo,
    }),
    esNocturno: operativo.esNocturno,
    alertas: (operativo.alertas as unknown as Alerta[] | null) ?? [],
    esperaDaf: operativo.esperaDaf === true,
    sinTramite: sinTramiteDe(operativo),
  };
}
