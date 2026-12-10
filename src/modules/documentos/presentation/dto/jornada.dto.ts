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

import type { EstadoCuadro, RolDepartamental } from '@prisma/client';

import {
  filasDeJornada,
  operativosVisibles,
  type FilaJornada,
} from '../../application/filas-jornada';
import type {
  AccesoSeccion,
  JornadaCompuesta,
} from '../../application/jornada.service';
import type {
  EstadoAprobacionVista,
  ObservacionVista,
  ResumenDepartamentoJornada,
} from '../../../aprobacion/application/aprobacion-jornada.service';
import { esFormularioCompartido } from '../../../aprobacion/domain/atribucion';

/**
 * Una fila de la jornada (`filas-jornada.ts`), con las observaciones del Aprobador sobre ese
 * operativo (2026-11-12): abiertas y resueltas, para pintarlas debajo de la fila.
 */
export type FilaJornadaDto = FilaJornada & {
  observacionesRevision: ObservacionVista[];
};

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
  /**
   * ═══════════════════════════════════════════════════════════════════════════════
   * SI ESTA PANTALLA OFRECE LA ACCIÓN DE PERSONAL. 2026-09-01.
   *
   * VIAJA APARTE DE `acceso` PORQUE NO SE DEDUCE DE ÉL. La pantalla lo daba por deducido
   * —ofrecía la acción donde el acceso no era `LECTURA`— y por eso los dos departamentos
   * a los que se abrió la jornada ese mismo día podían asignar desde aquí, cuando la
   * decisión del negocio decía «solo en lectura».
   *
   * Sale de `t_formulario_rol`, igual que `acceso`, así que el cliente no comprueba
   * ningún rol y conceder o retirar el camino es un `UPDATE`.
   * ═══════════════════════════════════════════════════════════════════════════════
   */
  puedeEditarPersonal: boolean;
  totalOperativos: number;
  /**
   * APROBACIÓN POR PERSONA (2026-11-19): el formulario lo llenan varios departamentos (4 y 6). La
   * pantalla pinta «COMPARTIDO» y, si el departamento activo solo aporta, «APORTE DE PERSONAL».
   */
  compartido: boolean;
  /**
   * Cuántas personas del departamento activo hay en la sección (`departamento` de la respuesta);
   * `null` sin departamento. Con 0 en un compartido: «<departamento> no aportó personal…».
   */
  personasDelDepartamento: number | null;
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
    /**
     * Todas las áreas aprobaron su parte (2026-12-09). Antes, la DAF no tiene nada pendiente: sus
     * alertas no viajan y el transporte DAF se lee «se asigna cuando se apruebe la jornada».
     */
    jornadaAprobada: boolean;
    /** Personas del departamento activo en toda la jornada (2026-11-19); `null` sin departamento. */
    personasDelDepartamento: number | null;
  };
  secciones: SeccionJornadaDto[];
  /**
   * La aprobación de la jornada del departamento de quien consulta (2026-11-12). `null` si su
   * departamento no tiene Aprobador: entonces no hay barra de estado.
   */
  aprobacion: EstadoAprobacionVista | null;
  /**
   * Los departamentos entre los que elige quien aprueba o llena más de uno (2026-11-13), con el
   * papel que tiene en cada uno. La pantalla muestra el selector con dos o más.
   */
  departamentos: DepartamentoElegibleDto[];
  /**
   * El departamento con que se compuso esta jornada (2026-11-18): la pestaña activa. `null` para
   * quien no llena ni aprueba (la Dirección pura).
   */
  departamento: RolDepartamental | null;
  /**
   * Los tres departamentos que llenan, con el estado de su jornada (2026-11-19): las tarjetas de
   * quien llena y de la Dirección, y la caja «No se envía» del modal.
   */
  jornadasDelDia: ResumenDepartamentoJornada[];
}

/**
 * Un departamento que se puede elegir en la Jornada, con el estado de su jornada en esa fecha
 * (2026-11-18): la pestaña dice «En revisión con Navarrete desde 16:09» o «Se enviará a …».
 */
export interface DepartamentoElegibleDto extends Omit<
  ResumenDepartamentoJornada,
  'departamentoNombre'
> {
  nombre: string;
  papel: 'APRUEBA' | 'LLENA';
}

export function aJornadaResponse(
  jornada: JornadaCompuesta,
  aprobacion: EstadoAprobacionVista | null = null,
  departamentos: DepartamentoElegibleDto[] = [],
  departamento: RolDepartamental | null = null,
  jornadasDelDia: ResumenDepartamentoJornada[] = [],
): JornadaResponseDto {
  const visibles = operativosVisibles(jornada);
  const observacionesDe = (operativoId: number): ObservacionVista[] =>
    aprobacion?.observaciones.filter((o) => o.operativoId === operativoId) ??
    [];
  const secciones = jornada.secciones.map((seccion) => {
    const filas = filasDeJornada(seccion, visibles, jornada.contexto).map(
      (fila) => ({
        ...fila,
        observacionesRevision: observacionesDe(fila.id),
      }),
    );
    return {
      numero: seccion.formulario.numero,
      codigo: seccion.formulario.codigo,
      nombre: seccion.formulario.nombre,
      colorFondo: seccion.formulario.colorFondo,
      colorAcento: seccion.formulario.colorAcento,
      colorNombre: seccion.formulario.colorNombre,
      responsable: seccion.responsable,
      acceso: seccion.acceso,
      puedeEditarPersonal: seccion.puedeEditarPersonal,
      totalOperativos: seccion.operativos.length,
      compartido: esFormularioCompartido(seccion.formulario.roles),
      personasDelDepartamento: departamento
        ? filas.reduce(
            (suma, fila) =>
              suma +
              fila.personal.filter((p) => p.departamento === departamento)
                .length,
            0,
          )
        : null,
      filas,
      evidencia: seccion.evidencia,
    };
  });
  return {
    aprobacion,
    departamentos,
    departamento,
    jornadasDelDia,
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
      jornadaAprobada: jornada.jornadaAprobada,
      personasDelDepartamento: departamento
        ? secciones.reduce(
            (suma, seccion) => suma + (seccion.personasDelDepartamento ?? 0),
            0,
          )
        : null,
    },
    secciones,
  };
}
