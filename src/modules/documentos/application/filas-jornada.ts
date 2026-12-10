/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Jornada del día (P-13)
 * Archivo: filas-jornada.ts
 * Responsabilidad: Componer las filas de la jornada para un rol: la pantalla y el Excel leen las mismas.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-12
 *
 * VIVÍA EN `presentation/dto/jornada.dto.ts` hasta el 2026-11-12. Bajó a la capa de aplicación
 * porque el Excel de la jornada (`exportador-jornada-xlsx.ts`) necesita las mismas filas que
 * P-13: el mismo personal con su cargo, las mismas notas (con la COMPARTIDA ajena oculta, RN-48) y
 * la misma nota de composición en Observaciones.
 */

import type {
  AreaPersonal,
  EstadoTransporte,
  TipoTransporte,
} from '@prisma/client';
import { PoliticaVehiculo } from '@prisma/client';

import {
  notasDeOperativo,
  ocultarCompartidaAjena,
  type NotaOperativo,
} from '../../../common/notas/notas-operativo';
import type { Alerta } from '../../operativos/application/politicas/alertas-operativo';
import {
  areasPorInformar,
  claveDeRegistro,
  estadoDeComposicion,
  personalPorRegistro,
  type AsignacionExistente,
  type FormularioParaComposicion,
} from '../../operativos/application/politicas/composicion-personal';
import { esLoteDeRegistro } from '../../operativos/domain/registro-operativo';
import { esZonaPrincipal } from '../../operativos/domain/zona-principal';
import type {
  AprobacionCompartida,
  AprobacionOperativo,
  ContextoAprobacion,
} from '../../aprobacion/domain/estado-compartido';
import type { OperativoDeJornada } from '../infrastructure/jornada.repository';
import {
  aprobacionDeSeccion,
  type AprobacionDeSeccion,
  type AtribucionPersona,
} from './aprobacion-por-persona';
import type { JornadaCompuesta, SeccionJornada } from './jornada.service';
import {
  estadoTransporteVisible,
  type EstadoTransporteVisible,
} from './estado-transporte-visible';
import { comoHoraInstitucional } from './reglas-matriz';
import { textoDeTipoControl } from './tipo-control-texto';
import { celdasDeOtraInstitucion } from './transporte-otra-institucion';
import type { ConEsperaDaf } from '../domain/alertas-daf';
import { sinTramiteDe } from '../../operativos/domain/tramite-por-identificador';

/**
 * RN-48 (J3): los operativos que este rol ve en su jornada. Una COMPARTIDA hacia uno de fuera no
 * lo nombra (`ocultarCompartidaAjena`).
 */
export function operativosVisibles(jornada: JornadaCompuesta): Set<number> {
  return new Set(
    jornada.secciones.flatMap((seccion) =>
      seccion.operativos.map((operativo) => operativo.id),
    ),
  );
}

/** Una fila de la jornada. Mismas columnas que el documento del día. */
export interface FilaJornada {
  id: number;
  identificador: string;
  /** Id único del registro (2026-10-27): siempre presente; lo comparten los operativos que nacen de él. */
  grupoRegistro: string;
  /** Se agrupa con su registro (patrulla 5/6 u 8). Lo decide `esLoteDeRegistro`, no el id. */
  esLote: boolean;
  /**
   * Registro por zonas del 8 (2026-10-28): si es de la zona principal, que va primero en el bloque
   * de la persona. `null` en los demás formularios.
   */
  esZonaPrincipal: boolean | null;
  esAdicional: boolean;
  /** Identificador del operativo del que nace. Nulo en un operativo ordinario. */
  origen: string | null;
  horario: string;
  /**
   * ═══════════════════════════════════════════════════════════════════════════════
   * CON TELÉFONO DESDE EL 2026-08-27, igual que la matriz y el listado.
   *
   * Decía «lo justo para nombrarlo en la tabla, **sin `area` ni `telefono`**», y ese
   * recorte tenía sentido mientras la celda solo pintaba nombres unidos por comas. Al
   * agrupar la fila por persona el teléfono pasa a ser columna del cuadro —`FASE2 §16.1`,
   * RF-015, RN-34— y P-13 muestra los nueve formularios: recortarlo aquí dejaría al DMIT
   * mirando una columna vacía en las secciones ajenas.
   *
   * `area` SIGUE SIN VIAJAR, y esa parte del recorte se mantiene: para editar el personal
   * se pide `GET /operativos/:id`, igual que hace P-05 al abrir una fila.
   *
   * NO CUESTA NI UNA CONSULTA: `jornada.repository` ya carga `funcionario: true` entero.
   * ═══════════════════════════════════════════════════════════════════════════════
   *
   * ═══════════════════════════════════════════════════════════════════════════════
   * Y DESDE EL 2026-09-01 ESTA LISTA LLEGA VACÍA EN LAS SECCIONES DE SOLO LECTURA.
   *
   * El razonamiento de arriba —«recortarlo aquí dejaría al DMIT mirando una columna vacía
   * en las secciones ajenas»— se dio la vuelta al abrir la jornada a los tres roles
   * departamentales: **esa columna vacía pasó a ser justamente lo que se quiere**.
   *
   * Alcanza también al DMIT, y es deliberado: la regla es una —participo, veo; solo leo,
   * no— y hacerla depender de qué rol pregunta habría vuelto a meter un rol dentro de un
   * `if`. El DMIT pierde con ello el teléfono ajeno que ganó el 27-AGO; conserva entero
   * el de las secciones donde escribe o aporta, que es donde lo necesita.
   *
   * El vaciado NO ocurre aquí sino en `jornada.service.ts`: si el dato no sale del
   * servicio, un descuido futuro en este mapeo no puede publicarlo.
   * ═══════════════════════════════════════════════════════════════════════════════
   */
  personal: ({
    funcionarioId: number;
    nombre: string;
    telefono: string | null;
    /**
     * El cargo ACTUAL del Maestro (`func_cargo`, 2026-10-27), leído en cada respuesta; vacío llega
     * como `null`. Viaja en esta misma lista, así que las secciones de solo lectura tampoco lo publican.
     */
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
  /** Notas del operativo (bitácora, 2026-09-09): los textos, en orden. */
  observaciones: string[];
  /**
   * Las notas de la celda Observaciones (2026-10-19, plan «notas-jornada-matriz»): la bitácora con
   * su autor y la tarjeta COMPARTIDA, la más reciente primero. Misma forma que en P-01/P-02. Si el
   * anfitrión de la COMPARTIDA es de un formulario que este rol no ve, no se nombra (RN-48, J3).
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
  /**
   * ═══════════════════════════════════════════════════════════════════════════════
   * DE QUÉ ÁREAS ESPERA ESTE OPERATIVO PERSONAL **DE QUIEN CONSULTA**. Vacío si no
   * espera nada, y vacío siempre en una sección de solo lectura.
   *
   * Es lo que hace que P-13 avise sin que exista un subsistema de notificaciones: cuando
   * DMIP Operativos registra un operativo de la 4 · Patrulla ECU Diurna, el DMIT lo ve
   * aquí con `['INSTRUCCION']` y sabe que le toca poner a su gente.
   *
   * **NO ES `EstadoComposicion.areasPendientes`, aunque salga de él.** Aquella son las
   * áreas que le faltan al operativo, mire quien mire; esta es la parte de aquellas que
   * le corresponde a quien está mirando. En la 6 · Patrulla Reacción Nocturna un
   * operativo sin nadie tiene tres áreas pendientes y solo una es del DMIT.
   *
   * Se deriva en el servidor por el mismo motivo que las alertas (POL-06): un segundo
   * cálculo en el navegador podría discrepar del que aplica el servidor al asignar.
   * ═══════════════════════════════════════════════════════════════════════════════
   */
  areasPendientesDelRol: AreaPersonal[];
  /**
   * LO QUE SE INFORMA A QUIEN REGISTRA (2026-10-22): las áreas que el formulario admite y que
   * ningún operativo del REGISTRO tiene (`grupoRegistro`). La pantalla lo pinta como nota
   * informativa en Observaciones; quien registra decide si agrega a esa persona. Solo en las
   * secciones con ESCRITURA y en formularios de varias áreas; vacío en el resto.
   *
   * Es la otra mitad de `areasPendientesDelRol`: aquella queda para quien APORTA (el DMIT en
   * la patrulla), que es a quien el aviso de arriba le pide gente.
   */
  composicionPorInformar: AreaPersonal[];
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

/**
 * Las filas de una sección. El personal se junta POR REGISTRO una sola vez (2026-10-22): la
 * sección trae todos los operativos del formulario en el día, así que los de una misma
 * patrulla están todos aquí, también los que aportó otro departamento.
 */
export function filasDeJornada(
  seccion: SeccionJornada,
  visibles: ReadonlySet<number>,
  contexto?: ContextoAprobacion,
): FilaJornada[] {
  const registros = personalPorRegistro(
    seccion.operativos.map((operativo) => ({
      id: operativo.id,
      grupoRegistro: operativo.grupoRegistro,
      personal: asignadasDe(operativo),
    })),
  );
  const aprobacion = aprobacionDeSeccion(
    seccion.operativos,
    seccion.formulario.roles,
    contexto,
  );
  return seccion.operativos.map((operativo) =>
    aFilaJornada(
      operativo,
      seccion,
      visibles,
      registros.get(claveDeRegistro(operativo)) ?? [],
      aprobacion,
    ),
  );
}

function aFilaJornada(
  operativo: OperativoDeJornada & ConEsperaDaf,
  seccion: SeccionJornada,
  visibles: ReadonlySet<number>,
  asignadasDelRegistro: AsignacionExistente[],
  aprobacion: AprobacionDeSeccion,
): FilaJornada {
  return {
    id: operativo.id,
    identificador: operativo.identificador,
    grupoRegistro: operativo.grupoRegistro,
    esLote: esLoteDeRegistro({
      origenId: operativo.origenId,
      formulario: seccion.formulario,
    }),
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
    // placa por definición, y la celda quedaba en blanco (indistinguible de «aún no asignado»). Se
    // dice con palabras, como en P-02: «Propios medios» / «No se activa». Solo cuando de verdad no
    // hay conductor/placa asignados; si la DAF ya los puso, se muestran.
    // Vehículo de otra institución (2026-10-23): «Otra institución» / «No se activa», como propios medios.
    conductor:
      operativo.conductor?.nombreCompleto ??
      celdasDeOtraInstitucion(operativo)?.conductor ??
      (seccion.formulario.politicaVehiculo === PoliticaVehiculo.NO_APLICA
        ? 'Propios medios'
        : null),
    placa:
      operativo.vehiculo?.placa ??
      celdasDeOtraInstitucion(operativo)?.placa ??
      (seccion.formulario.politicaVehiculo === PoliticaVehiculo.NO_APLICA
        ? 'No se activa'
        : null),
    tipoTransporte: operativo.tipoTransporte,
    observaciones: operativo.observaciones.map((nota) => nota.texto),
    notas: ocultarCompartidaAjena(
      notasDeOperativo(operativo, operativo.autores ?? {}),
      visibles,
    ),
    estadoTransporte: operativo.estadoTransporte,
    estadoVisible: estadoTransporteVisible({
      estadoTransporte: operativo.estadoTransporte,
      tipoTransporte: operativo.tipoTransporte,
      politicaVehiculo: seccion.formulario.politicaVehiculo,
    }),
    esNocturno: operativo.esNocturno,
    areasPendientesDelRol: areasPendientesDelRol(seccion, asignadasDelRegistro),
    composicionPorInformar:
      seccion.acceso === 'ESCRITURA'
        ? areasPorInformar(composicionDe(seccion), asignadasDelRegistro)
        : [],
    alertas: (operativo.alertas as unknown as Alerta[] | null) ?? [],
    esperaDaf: operativo.esperaDaf === true,
    sinTramite: sinTramiteDe(operativo),
  };
}

/**
 * Qué le falta a este REGISTRO **de lo que quien consulta APORTA**.
 *
 * Se apoya en `estadoDeComposicion`, que es donde vive la definición de «área pendiente»
 * (RN-31 y RN-32), y solo le recorta el alcance al rol. Escribir aquí un segundo recuento
 * daría dos sitios que podrían discrepar el día que cambie qué cuenta como presente.
 *
 * DOS CAMBIOS DEL 2026-10-22, pedidos por el negocio:
 *   · Se mide sobre el personal de TODO el registro (`grupoRegistro`), no del operativo: en
 *     la 6 el IGNECU ya no reclama a Instrucción cuando el INECU de su patrulla la puso.
 *   · Solo para quien APORTA. A quien registra (ESCRITURA) ya no se le cuenta como pendiente:
 *     se le informa en Observaciones (`composicionPorInformar`) y decide él.
 */
function areasPendientesDelRol(
  seccion: SeccionJornada,
  asignadasDelRegistro: AsignacionExistente[],
): AreaPersonal[] {
  if (seccion.acceso !== 'APORTA' || seccion.areasDelRol.length === 0) {
    return [];
  }

  const { areasPendientes } = estadoDeComposicion(
    composicionDe(seccion),
    asignadasDelRegistro,
  );

  return areasPendientes.filter((area) => seccion.areasDelRol.includes(area));
}

/** La definición del formulario de la sección, como la lee la regla de composición. */
function composicionDe(seccion: SeccionJornada): FormularioParaComposicion {
  const { formulario } = seccion;
  return {
    nombre: formulario.nombre,
    rolDueno: formulario.rolDueno,
    roles: formulario.roles,
    esPatrulla: formulario.esPatrulla,
    areas: formulario.areas,
    elegirUnaArea: formulario.elegirUnaArea,
  };
}

/** El personal del operativo, como lo lee la regla de composición. */
function asignadasDe(operativo: OperativoDeJornada): AsignacionExistente[] {
  return operativo.personal.map((fila) => ({
    funcionarioId: fila.funcionarioId,
    area: fila.funcionario.area,
    asignadoPorRol: fila.asignadoPorRol,
  }));
}
