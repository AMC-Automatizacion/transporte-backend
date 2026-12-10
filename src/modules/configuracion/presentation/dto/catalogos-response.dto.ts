/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Formularios y catálogos
 * Archivo: catalogos-response.dto.ts
 * Responsabilidad: Componer las respuestas de zonales, puntos, tipos e instituciones.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-08-05
 *
 * `capturaLibrePunto` y `capturaLibreTipo` son RN-20: indican qué CATÁLOGO del
 * formulario ofrece la opción ADICIONALES con captura de texto libre. Van aquí y no
 * dentro de cada catálogo porque ADICIONALES no es una fila, sino una opción.
 *
 * Eran una sola bandera hasta el 2026-08-11, y la interfaz la aplicaba a los dos
 * desplegables: ofrecía captura libre del punto de encuentro, que el insumo aprobado no
 * contempla en ninguno de los nueve formularios.
 */

import type {
  Institucion,
  PuntoEncuentro,
  SectorCiudad,
  TipoControl,
  Zonal,
} from '@prisma/client';

import type {
  CatalogosAdminDeFormulario,
  CatalogosDeFormulario,
  ConfiguracionDelRegistro,
  DatosDeAdministracion,
  ZonalAdmin,
} from '../../application/catalogos.service';
import type {
  PuntoConZonal,
  TipoControlDelimitado,
} from '../../infrastructure/catalogos.repository';
import type { ConfiguracionIdOperativo } from '../../domain/configuracion-id-operativo';

export interface ZonalResponseDto {
  id: number;
  codigo: string;
  nombre: string;
  /** NORTE, CENTRO, SUR o VALLE; null en el DMQ (2026-11-05). */
  sector: SectorCiudad | null;
  esDmq: boolean;
  /**
   * Vigente o desactivada. Al registrar solo llegan las vigentes —la cascada las filtra—,
   * así que allí siempre es `true`; importa en administración, que sí ve las inactivas
   * (`GET /zonales?incluirInactivas=true`) para poder reactivarlas.
   */
  activo: boolean;
}

export interface PuntoResponseDto {
  id: number;
  nombre: string;
  zonalId: number;
  zonalNombre?: string;
  /** PV-36. Vigente o desactivado; solo el camino de administración lo trae. */
  activo?: boolean;
  /** El punto de encuentro pertenece a UN formulario (2026-09-29). */
  formularioId: number;
}

export interface TipoControlResponseDto {
  id: number;
  nombre: string;
  activo?: boolean;
  /** El tipo de control pertenece a UN formulario (2026-09-07). */
  formularioId: number;
}

export interface InstitucionResponseDto {
  id: number;
  sigla: string;
  nombre: string;
  activo?: boolean;
  /** La institución pertenece a UN formulario (2026-09-29). */
  formularioId: number;
}

export interface CatalogosFormularioResponseDto {
  zonales: ZonalResponseDto[];
  puntos: PuntoResponseDto[];
  tiposControl: TipoControlResponseDto[];
  instituciones: InstitucionResponseDto[];
  capturaLibrePunto: boolean;
  capturaLibreTipo: boolean;
  /**
   * Si el formulario admite VARIOS tipos de control a la vez (los nueve desde 2026-09-14; al
   * principio solo el 8). El registro pinta un selector múltiple (`SelectorTokens`) en lugar
   * del desplegable único cuando es true. Se serializa aquí a propósito: el servicio lo
   * calcula, pero sin esta línea no llegaba al navegador y quedaba en selección única.
   */
  tipoControlMultiple: boolean;
  /**
   * Si cada persona asignada genera su propio operativo —el SPLIT— (el 8 y el 5, este último
   * para que cada área lleve su código). No implica la columna de cantidad: eso es
   * `cantidadPorPersona`.
   */
  variosPorPersona: boolean;
  /**
   * Si el formulario OFRECE fijar cuántos operativos genera cada persona (cantidad > 1). Solo
   * el 8. El registro pinta la columna «Cantidad de operativos» por persona cuando es true; el
   * 5 divide por persona pero no la ofrece.
   */
  cantidadPorPersona: boolean;
  /**
   * Si al registrar se puede AGREGAR un punto de encuentro al catálogo, ligado a la zonal
   * elegida (Unidad de Operativos, formularios 1-4). Distinto de `capturaLibrePunto`.
   */
  puntoManual: boolean;
  /** Tipo de transporte que toma el operativo si el registro no lo indica (el PMO: INICIO_Y_FIN). */
  tipoTransportePorDefecto: string;
  /** Tope de personas por operativo; `null` sin tope (2026-10-28). El 8 lleva 1. */
  maxPersonas: number | null;
  /** Si el registro elige primero UN tipo de personal y todos son de esa área (2026-10-28). */
  elegirUnaArea: boolean;
  /** Registro por zonas (2026-10-28): cada zona con su lugar, control y cantidad; un transporte. */
  cantidadPorZona: boolean;
  /** Trámite por identificador (2026-12-10): cada id con su trámite o memorando y motivo. */
  tramitePorIdentificador: boolean;
  /** El prefijo ordinario de cada área (IG/IT en el 8): «identificador IG-» en el selector de tipo. */
  prefijosPorArea: { area: string; prefijo: string }[];
  /**
   * El Id Operativo del formulario (2026-11-18): `PREFIJO_FIJO` o `TIPO_ELEGIBLE` con sus tipos
   * (activos e inactivos, con su bandera) y la regla que propone el tipo por defecto.
   */
  idOperativo: ConfiguracionIdOperativo;
  /**
   * Las áreas que el formulario admite y si es patrulla (2026-11-04). Con General y Técnico juntos
   * el registro elige el personal por área, y en la patrulla dice qué área falta (RN-31 y RN-32).
   */
  areasAdmitidas: string[];
  esPatrulla: boolean;
  /**
   * La matriz del registro configurable (2026-11-24): grupos, transporte sugerido y permitidos,
   * OC/IC, varias zonas, una persona, prefijos, franja nocturna y atajos de horario. La pantalla de
   * registro se arma solo con esto.
   */
  configuracion: ConfiguracionDelRegistro;
}

export function aZonalResponse(zonal: Zonal): ZonalResponseDto {
  return {
    id: zonal.id,
    codigo: zonal.codigo,
    nombre: zonal.nombre,
    sector: zonal.sector,
    esDmq: zonal.esDmq,
    activo: zonal.activo,
  };
}

export function aPuntoResponse(punto: PuntoEncuentro): PuntoResponseDto {
  return {
    id: punto.id,
    nombre: punto.nombre,
    zonalId: punto.zonalId,
    activo: punto.activo,
    formularioId: punto.formularioId,
  };
}

/** El nombre de la zonal es el de su zona en «Zonas de la ciudad», la única fuente (2026-11-05). */
export function aPuntoConZonalResponse(punto: PuntoConZonal): PuntoResponseDto {
  return {
    ...aPuntoResponse(punto),
    zonalNombre: punto.zonal.nombre,
  };
}

export function aTipoControlDelimitadoResponse(
  tipo: TipoControlDelimitado,
): TipoControlResponseDto {
  // El tipo ya lleva su `formularioId`; no hay lista de delimitación que anexar.
  return aTipoControlResponse(tipo);
}

export function aTipoControlResponse(
  tipo: TipoControl,
): TipoControlResponseDto {
  return {
    id: tipo.id,
    nombre: tipo.nombre,
    activo: tipo.activo,
    formularioId: tipo.formularioId,
  };
}

export function aInstitucionResponse(
  institucion: Institucion,
): InstitucionResponseDto {
  return {
    id: institucion.id,
    sigla: institucion.sigla,
    nombre: institucion.nombre,
    activo: institucion.activo,
    formularioId: institucion.formularioId,
  };
}

export function aCatalogosResponse(
  catalogos: CatalogosDeFormulario,
): CatalogosFormularioResponseDto {
  return {
    zonales: catalogos.zonales.map(aZonalResponse),
    puntos: catalogos.puntos.map(aPuntoConZonalResponse),
    tiposControl: catalogos.tiposControl.map(aTipoControlDelimitadoResponse),
    instituciones: catalogos.instituciones.map(aInstitucionResponse),
    prefijosPorArea: catalogos.prefijosPorArea,
    idOperativo: catalogos.idOperativo,
    areasAdmitidas: catalogos.areasAdmitidas,
    esPatrulla: catalogos.esPatrulla,
    capturaLibrePunto: catalogos.capturaLibrePunto,
    capturaLibreTipo: catalogos.capturaLibreTipo,
    tipoControlMultiple: catalogos.tipoControlMultiple,
    variosPorPersona: catalogos.variosPorPersona,
    cantidadPorPersona: catalogos.cantidadPorPersona,
    puntoManual: catalogos.puntoManual,
    tipoTransportePorDefecto: catalogos.tipoTransportePorDefecto,
    maxPersonas: catalogos.maxPersonas,
    elegirUnaArea: catalogos.elegirUnaArea,
    cantidadPorZona: catalogos.cantidadPorZona,
    tramitePorIdentificador: catalogos.tramitePorIdentificador,
    configuracion: catalogos.configuracion,
  };
}

// ─────────── Administración (rediseño de P-08, 2026-10-12) ───────────

/**
 * Lo que la lista de ADMINISTRACIÓN añade a cada valor: sus usos y si se puede borrar —con la
 * misma política que el borrado, así el botón nunca ofrece lo que el servidor rechaza—.
 */
export interface DatosDeAdministracionDto {
  usos: number;
  puedeEliminar: boolean;
  motivoNoEliminar: string | null;
}

export type PuntoAdminResponseDto = PuntoResponseDto & DatosDeAdministracionDto;
export type TipoControlAdminResponseDto = TipoControlResponseDto &
  DatosDeAdministracionDto;
export type InstitucionAdminResponseDto = InstitucionResponseDto &
  DatosDeAdministracionDto;

export interface CatalogosAdminResponseDto extends Omit<
  CatalogosFormularioResponseDto,
  | 'puntos'
  | 'tiposControl'
  | 'instituciones'
  | 'prefijosPorArea'
  | 'idOperativo'
  | 'configuracion'
> {
  puntos: PuntoAdminResponseDto[];
  tiposControl: TipoControlAdminResponseDto[];
  instituciones: InstitucionAdminResponseDto[];
  /** Fichas de personal activas por área (2026-12-01): «N personas activas» del popover de áreas. */
  personasPorArea: Record<string, number>;
}

/**
 * Una zonal DEL FORMULARIO para administrar (2026-10-13). `id` es el de su ZONA DE LA CIUDAD —el
 * que llevan sus puntos (`zonalId`) y el que usan las rutas `…/:codigo/zonales/:id`—; nombre y
 * sector son los de la zona (2026-11-05), el estado es el del formulario. Los conteos son SOLO de
 * ese formulario.
 */
export interface ZonalAdminResponseDto extends ZonalResponseDto {
  zonalFormularioId: number;
  orden: number;
  usos: number;
  puntos: number;
  puntosActivos: number;
  puedeEliminar: boolean;
  motivoNoEliminar: string | null;
}

const datosDeAdministracion = (
  valor: DatosDeAdministracion,
): DatosDeAdministracionDto => ({
  usos: valor.usos,
  puedeEliminar: valor.puedeEliminar,
  motivoNoEliminar: valor.motivoNoEliminar,
});

export function aCatalogosAdminResponse(
  catalogos: CatalogosAdminDeFormulario,
): CatalogosAdminResponseDto {
  return {
    zonales: catalogos.zonales.map(aZonalResponse),
    puntos: catalogos.puntos.map((punto) => ({
      ...aPuntoConZonalResponse(punto),
      ...datosDeAdministracion(punto),
    })),
    tiposControl: catalogos.tiposControl.map((tipo) => ({
      ...aTipoControlResponse(tipo),
      ...datosDeAdministracion(tipo),
    })),
    instituciones: catalogos.instituciones.map((institucion) => ({
      ...aInstitucionResponse(institucion),
      ...datosDeAdministracion(institucion),
    })),
    capturaLibrePunto: catalogos.capturaLibrePunto,
    capturaLibreTipo: catalogos.capturaLibreTipo,
    tipoControlMultiple: catalogos.tipoControlMultiple,
    variosPorPersona: catalogos.variosPorPersona,
    cantidadPorPersona: catalogos.cantidadPorPersona,
    puntoManual: catalogos.puntoManual,
    tipoTransportePorDefecto: catalogos.tipoTransportePorDefecto,
    maxPersonas: catalogos.maxPersonas,
    elegirUnaArea: catalogos.elegirUnaArea,
    cantidadPorZona: catalogos.cantidadPorZona,
    tramitePorIdentificador: catalogos.tramitePorIdentificador,
    areasAdmitidas: catalogos.areasAdmitidas,
    esPatrulla: catalogos.esPatrulla,
    personasPorArea: catalogos.personasPorArea,
  };
}

export function aZonalAdminResponse(zonal: ZonalAdmin): ZonalAdminResponseDto {
  return {
    ...aZonalResponse(zonal),
    zonalFormularioId: zonal.zonalFormularioId,
    orden: zonal.orden,
    usos: zonal.usos,
    puntos: zonal.puntos,
    puntosActivos: zonal.puntosActivos,
    puedeEliminar: zonal.puedeEliminar,
    motivoNoEliminar: zonal.motivoNoEliminar,
  };
}
