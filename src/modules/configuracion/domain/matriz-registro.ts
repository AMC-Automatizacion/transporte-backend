/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Registro de operativo configurable
 * Archivo: matriz-registro.ts
 * Responsabilidad: Derivar de las columnas de `t_formulario` la matriz con que el registro arma su
 *   pantalla, y validar que esa configuración sea coherente.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-24
 *
 * Plan: `docs/PLAN-registro-formulario-configurable.md` (B4 y B5). NO DUPLICA DATOS: cada campo
 * sale de una columna que ya existía (política de vehículo, condicionante nocturno, áreas, modo del
 * Id, cantidad por zona, tope de personas, prefijos) salvo `nombreCorto` y `transportesPermitidos`,
 * que nacieron con la migración `20261124090000`. Ninguna rama mira el número del formulario.
 *
 * Pura: sin Prisma ni Nest. Los tipos de transporte se escriben como texto, igual que en
 * `operativos/domain/tipo-transporte.ts`, que es la fuente de qué tipos piden vehículo a la DAF.
 */

/** Política de vehículo del formulario (`e_politica_vehiculo`). */
export type PoliticaVehiculoValor =
  | 'NO_APLICA'
  | 'CONDICIONAL'
  | 'REQUERIDO'
  | 'OBLIGATORIO';

/** Áreas del personal (`e_area_personal`). */
export type AreaValor = 'GENERAL' | 'TECNICO' | 'INSTRUCCION' | 'OPERATIVOS';

/** Los siete tipos de transporte (`e_tipo_transporte`), en el orden en que se ofrecen. */
export const TIPOS_TRANSPORTE = [
  'COMPLETO',
  'SOLO_MOVILIZACION',
  'SOLO_INICIO',
  'SOLO_FIN',
  'INICIO_Y_FIN',
  'PROPIOS_MEDIOS',
  'OTRA_INSTITUCION',
] as const;

export type TipoTransporteMatriz = (typeof TIPOS_TRANSPORTE)[number];

/** Tipos con los que la DAF no pone vehículo ni conductor. Espejo de `TIPOS_SIN_VEHICULO_DAF`. */
export const TIPOS_SIN_VEHICULO: readonly TipoTransporteMatriz[] = [
  'PROPIOS_MEDIOS',
  'OTRA_INSTITUCION',
];

/** Código corto y nombre de cada grupo de personal, como los nombra el registro. */
const GRUPOS: Record<AreaValor, { codigo: string; etiqueta: string }> = {
  OPERATIVOS: { codigo: 'uo', etiqueta: 'Unidad de Operativos' },
  INSTRUCCION: { codigo: 'pi', etiqueta: 'Personal de Instrucción' },
  GENERAL: { codigo: 'ig', etiqueta: 'Inspector General' },
  TECNICO: { codigo: 'it', etiqueta: 'Inspector Técnico' },
};

/** Orden fijo de los grupos en la pantalla. */
const ORDEN_GRUPOS: readonly AreaValor[] = [
  'GENERAL',
  'TECNICO',
  'INSTRUCCION',
  'OPERATIVOS',
];

/** Un grupo de personal del formulario. */
export interface GrupoPersonal {
  area: AreaValor;
  codigo: string;
  etiqueta: string;
  /** Lo aporta otro departamento (`farea_es_compartida`). */
  compartido: boolean;
}

/** Un prefijo ordinario del formulario, con el área a la que aplica (`null` = el general). */
export interface PrefijoDeMatriz {
  prefijo: string;
  area: AreaValor | null;
  predeterminado: boolean;
}

/** Lo que el registro necesita para armarse, sin preguntar por el número del formulario. */
export interface MatrizRegistro {
  nombreCorto: string;
  color: string;
  grupos: GrupoPersonal[];
  vehiculoObligatorio: boolean;
  conductorNocturno: boolean;
  transporteSugerido: TipoTransporteMatriz;
  transportesPermitidos: TipoTransporteMatriz[];
  usaTipoOcIc: boolean;
  multiZona: boolean;
  seleccionUnica: boolean;
  /**
   * Si el registro ofrece el trámite de Inspección a los inspectores elegidos (2026-11-24, plan de
   * ajustes D1): derivado de las áreas, verdadero si admite Inspector General o Técnico.
   */
  requiereTramiteInspeccion: boolean;
  prefijos: PrefijoDeMatriz[];
}

/** Las columnas de `t_formulario` (y sus hijas) que la matriz lee. */
export interface DatosDeMatriz {
  codigo: string;
  nombreCorto: string | null;
  colorFondo: string;
  politicaVehiculo: PoliticaVehiculoValor;
  condicionanteNoct: boolean;
  tipoTransporteDefecto: TipoTransporteMatriz;
  transportesPermitidos: TipoTransporteMatriz[];
  modoIdOperativo: 'PREFIJO_FIJO' | 'TIPO_ELEGIBLE';
  cantidadPorZona: boolean;
  maxPersonas: number | null;
  elegirUnaArea: boolean;
  areas: { area: AreaValor; esCompartida: boolean }[];
  prefijos: {
    prefijo: string;
    areaAplica: AreaValor | null;
    esPredeterminado: boolean;
    esAdicional: boolean;
  }[];
}

/** REQUERIDO y OBLIGATORIO exigen vehículo; NO_APLICA y CONDICIONAL no. */
export const exigeVehiculo = (politica: PoliticaVehiculoValor): boolean =>
  politica === 'REQUERIDO' || politica === 'OBLIGATORIO';

/** Los permitidos en el orden en que se ofrecen, sin repetidos. */
const enOrden = (
  tipos: readonly TipoTransporteMatriz[],
): TipoTransporteMatriz[] =>
  TIPOS_TRANSPORTE.filter((tipo) => tipos.includes(tipo));

export function matrizDeRegistro(datos: DatosDeMatriz): MatrizRegistro {
  const grupos = ORDEN_GRUPOS.flatMap((area) => {
    const fila = datos.areas.find((candidata) => candidata.area === area);
    return fila
      ? [{ area, ...GRUPOS[area], compartido: fila.esCompartida }]
      : [];
  });
  return {
    nombreCorto: datos.nombreCorto?.trim() || datos.codigo,
    color: datos.colorFondo,
    grupos,
    vehiculoObligatorio: exigeVehiculo(datos.politicaVehiculo),
    conductorNocturno: datos.condicionanteNoct,
    transporteSugerido: datos.tipoTransporteDefecto,
    transportesPermitidos: enOrden(datos.transportesPermitidos),
    usaTipoOcIc: datos.modoIdOperativo === 'TIPO_ELEGIBLE',
    multiZona: datos.cantidadPorZona,
    seleccionUnica: datos.maxPersonas === 1 && datos.elegirUnaArea,
    requiereTramiteInspeccion: datos.areas.some(
      (fila) => fila.area === 'GENERAL' || fila.area === 'TECNICO',
    ),
    prefijos: datos.prefijos
      .filter((fila) => !fila.esAdicional)
      .map((fila) => ({
        prefijo: fila.prefijo,
        area: fila.areaAplica,
        predeterminado: fila.esPredeterminado,
      })),
  };
}

/** Lo que valida B5 al guardar la configuración de transporte de un formulario. */
export interface ConfiguracionTransporte {
  politicaVehiculo: PoliticaVehiculoValor;
  transporteSugerido: TipoTransporteMatriz;
  transportesPermitidos: readonly TipoTransporteMatriz[];
}

/**
 * El motivo por el que la configuración de transporte no es coherente, o `null`. Reglas (plan B5):
 * al menos un permitido; el sugerido entre los permitidos; con vehículo obligatorio, ni el sugerido
 * ni los permitidos pueden ser un tipo sin vehículo de la DAF.
 */
export function motivoConfiguracionInvalida(
  configuracion: ConfiguracionTransporte,
): string | null {
  const { politicaVehiculo, transporteSugerido, transportesPermitidos } =
    configuracion;
  if (transportesPermitidos.length === 0) {
    return 'Elija al menos un tipo de transporte permitido.';
  }
  if (exigeVehiculo(politicaVehiculo)) {
    if (TIPOS_SIN_VEHICULO.includes(transporteSugerido)) {
      return 'El formulario siempre requiere vehículo: el transporte sugerido no puede ser «Propios medios» ni «Vehículo de otra institución».';
    }
    if (
      transportesPermitidos.some((tipo) => TIPOS_SIN_VEHICULO.includes(tipo))
    ) {
      return 'El formulario siempre requiere vehículo: «Propios medios» y «Vehículo de otra institución» no pueden estar entre los permitidos.';
    }
  }
  if (!transportesPermitidos.includes(transporteSugerido)) {
    return 'El transporte sugerido debe estar entre los permitidos.';
  }
  return null;
}

/** Nombre de cada tipo para los mensajes, como lo ve quien registra. */
export const NOMBRE_TRANSPORTE: Record<TipoTransporteMatriz, string> = {
  COMPLETO: 'Completo',
  SOLO_MOVILIZACION: 'Solo movilización',
  SOLO_INICIO: 'Solo dejar',
  SOLO_FIN: 'Solo retirar',
  INICIO_Y_FIN: 'Dejar y retirar',
  PROPIOS_MEDIOS: 'Propios medios',
  OTRA_INSTITUCION: 'Vehículo de otra institución',
};

/**
 * B6 (al registrar y editar): el motivo si el tipo pedido no está entre los permitidos del
 * formulario, o `null`. Un tipo que no cambia (el operativo ya lo tenía) no se juzga: los
 * operativos anteriores a la restricción se siguen editando sin tocar su transporte.
 */
export function motivoTransporteNoPermitido(
  pedido: TipoTransporteMatriz | undefined,
  actual: TipoTransporteMatriz | null,
  formulario: {
    nombre: string;
    transportesPermitidos: readonly TipoTransporteMatriz[];
  },
): string | null {
  if (pedido === undefined || pedido === actual) return null;
  if (formulario.transportesPermitidos.includes(pedido)) return null;
  return `«${NOMBRE_TRANSPORTE[pedido]}» no está permitido en el formulario ${formulario.nombre}.`;
}
