/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Jornada del día (P-13)
 * Archivo: jornada.dto.ts
 * Responsabilidad: Componer la respuesta de la jornada para un rol departamental.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-08-26
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 * NO ES `matriz.dto.ts`, Y TIENE TRES CAMPOS MENOS QUE ÉL. A propósito.
 *
 * | Campo | Por qué no está |
 * |---|---|
 * | `flota` | El indicador de capacidad es de la DAF y de la Dirección. El DMIT no asigna transporte y no decide sobre él |
 * | `admiteAdicionales` | Lo consume P-05 para ofrecer «Adicional», y P-05 es de la Dirección. Esta pantalla no dispone adicionales |
 * | `esPatrulla` | La matriz tampoco lo usa hoy en pantalla. No se transporta lo que nadie lee |
 *
 * Y tiene uno que la matriz no necesita: **`acceso`** por sección.
 *
 * Lo que **no** se recorta es el contenido de las filas. El negocio decidió el 2026-08-26
 * que el DMIT vea la jornada completa, y recortar aquí columnas a medias daría una
 * pantalla que dice algo distinto de lo que se acordó. Si algún día se quiere redactar lo
 * ajeno, el sitio es este y el patrón está escrito en `dato-aislado.ts`: se construye lo
 * que se expone, no se filtra lo que no.
 * ═══════════════════════════════════════════════════════════════════════════════
 *
 * LOS COLORES VIAJAN EN EL JSON, como en M-19: el frontend no los define ni los
 * interpreta, los pinta. Son dato institucional del Excel aprobado.
 */

import type { EstadoCuadro, EstadoTransporte } from '@prisma/client';

import type { Alerta } from '../../../operativos/application/politicas/alertas-operativo';
import type {
  AccesoSeccion,
  JornadaCompuesta,
} from '../../application/jornada.service';
import type { OperativoDeJornada } from '../../infrastructure/jornada.repository';
import { comoHoraInstitucional } from '../../application/reglas-matriz';

/** Una fila de la jornada. Mismas columnas que el documento del día. */
export interface FilaJornadaDto {
  id: number;
  identificador: string;
  esAdicional: boolean;
  /** Identificador del operativo del que nace. Nulo en un operativo ordinario. */
  origen: string | null;
  horario: string;
  personal: { funcionarioId: number; nombre: string; esResponsable: boolean }[];
  zonales: string[];
  puntoEncuentro: string;
  tipoControl: string;
  instituciones: string[];
  conductor: string | null;
  placa: string | null;
  observaciones: string | null;
  estadoTransporte: EstadoTransporte;
  esNocturno: boolean;
  /** POL-06. Por celda: la pantalla sabe cuál marcar en Amarillo de Alerta. */
  alertas: Alerta[];
}

export interface SeccionJornadaDto {
  numero: number;
  codigo: string;
  nombre: string;
  colorFondo: string;
  colorAcento: string;
  colorNombre: string;
  responsable: string;
  /**
   * ═══════════════════════════════════════════════════════════════════════════════
   * QUÉ PUEDE HACER AQUÍ QUIEN CONSULTA. Y VA POR SECCIÓN, NO POR FILA.
   *
   * Una fila no tiene un permiso propio: el personal se asigna en el formulario donde el
   * rol participa, y todas las filas de una sección pertenecen al mismo formulario.
   * Repetir el dato en cada fila daría **dos sitios donde consultarlo y dos que podrían
   * discrepar**, que es exactamente lo que este proyecto evita en el cálculo de duración,
   * en las alertas y en los colores.
   *
   * Lo que sí es por operativo —quién lo registró, y por tanto quién puede editarlo o
   * retirarlo— no viaja por aquí: esta pantalla solo toca personal, y para eso basta con
   * participar en el formulario.
   * ═══════════════════════════════════════════════════════════════════════════════
   */
  acceso: AccesoSeccion;
  totalOperativos: number;
  filas: FilaJornadaDto[];
  /** RN-53 y RN-54. Presente solo si el formulario quedó vacío y su ventana venció. */
  evidencia: {
    leyenda: string;
    responsable: string;
    horaCierre: string | null;
  } | null;
}

export interface JornadaResponseDto {
  cabecera: {
    ordenTrabajo: string;
    fecha: string;
    fechaNatural: string;
    nroSemana: number;
    anioSemana: number;
    estado: EstadoCuadro;
    totalOperativos: number;
    totalAlertas: number;
    formulariosSinCarga: number;
  };
  secciones: SeccionJornadaDto[];
}

export function aJornadaResponse(
  jornada: JornadaCompuesta,
): JornadaResponseDto {
  return {
    cabecera: {
      ordenTrabajo: jornada.cuadro.ordenTrabajo,
      fecha: jornada.cuadro.fecha.toISOString().slice(0, 10),
      fechaNatural: jornada.fechaNatural,
      nroSemana: jornada.cuadro.nroSemana,
      anioSemana: jornada.cuadro.anioSemana,
      estado: jornada.cuadro.estado,
      totalOperativos: jornada.totales.operativos,
      totalAlertas: jornada.totales.alertas,
      formulariosSinCarga: jornada.totales.formulariosSinCarga,
    },
    secciones: jornada.secciones.map((seccion) => ({
      numero: seccion.formulario.numero,
      codigo: seccion.formulario.codigo,
      nombre: seccion.formulario.nombre,
      colorFondo: seccion.formulario.colorFondo,
      colorAcento: seccion.formulario.colorAcento,
      colorNombre: seccion.formulario.colorNombre,
      responsable: seccion.responsable,
      acceso: seccion.acceso,
      totalOperativos: seccion.operativos.length,
      filas: seccion.operativos.map(aFilaJornada),
      evidencia: seccion.evidencia,
    })),
  };
}

function aFilaJornada(operativo: OperativoDeJornada): FilaJornadaDto {
  return {
    id: operativo.id,
    identificador: operativo.identificador,
    // Se deriva de `origenId`, que es la columna, y no de la relación cargada: los dos
    // dicen lo mismo, pero la columna es la fuente y la relación su reflejo.
    esAdicional: operativo.origenId !== null,
    origen: operativo.origen?.identificador ?? null,
    horario: `${comoHoraInstitucional(operativo.horaInicio)} A ${comoHoraInstitucional(operativo.horaFin)}`,
    personal: operativo.personal.map((fila) => ({
      funcionarioId: fila.funcionarioId,
      nombre: `${fila.funcionario.apellidos} ${fila.funcionario.nombres}`,
      esResponsable: fila.esResponsable,
    })),
    zonales: operativo.zonales.map((fila) => fila.zonal.nombre),
    puntoEncuentro:
      operativo.puntoEncuentro?.nombre ?? operativo.puntoLibre ?? '',
    tipoControl: operativo.tipoControl?.nombre ?? operativo.tipoLibre ?? '',
    instituciones: operativo.instituciones.map(
      (fila) => fila.institucion.sigla,
    ),
    conductor: operativo.conductor?.nombreCompleto ?? null,
    placa: operativo.vehiculo?.placa ?? null,
    observaciones: operativo.observaciones,
    estadoTransporte: operativo.estadoTransporte,
    esNocturno: operativo.esNocturno,
    alertas: (operativo.alertas as unknown as Alerta[] | null) ?? [],
  };
}
