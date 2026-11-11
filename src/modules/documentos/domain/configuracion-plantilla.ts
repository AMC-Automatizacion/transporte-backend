/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Órdenes de servicio · plantilla configurable
 * Archivo: configuracion-plantilla.ts
 * Responsabilidad: La configuración del ARMADO de la orden por plantilla —encabezado, tabla de
 *                  control, columnas del Apartado Cuarto e IDS de la tabla inferior— y sus reglas.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-10
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 * UNA SOLA FUENTE para el editor, el render y la validación del guardado. Se guarda por VERSIÓN de
 * plantilla (`plor_configuracion` / `plov_configuracion`), así una orden vigente se sigue viendo con
 * la configuración con la que se emitió.
 *
 * NULA = EL PDF DE ANTES. Toda versión anterior a esta función queda sin configuración y
 * `aConfiguracion` le da los valores por omisión, que reproducen el documento de siempre (encabezado
 * y tabla de control encendidos; Fecha, Zonal, Funcionario, Teléfono, Institución; IDS abajo).
 *
 * LAS COLUMNAS VAN EN UN ORDEN FIJO (IDs, Fecha, Zonal, Control, Punto, Funcionario, Teléfono,
 * Conductor, Placa, Institución): se elige cuáles, no en qué orden. Al menos una.
 * ═══════════════════════════════════════════════════════════════════════════════
 */

export const COLUMNAS_APARTADO4 = [
  'ids',
  'fecha',
  'zonal',
  'control',
  'punto',
  'funcionario',
  'telefono',
  'conductor',
  'placa',
  'institucion',
] as const;

export type ColumnaApartado4 = (typeof COLUMNAS_APARTADO4)[number];

/** El nombre corto que lleva cada columna en el PDF. */
export const TITULO_COLUMNA: Record<ColumnaApartado4, string> = {
  ids: 'IDs',
  fecha: 'Fecha',
  zonal: 'Zonal',
  control: 'Control',
  punto: 'Punto',
  funcionario: 'Funcionario',
  telefono: 'Teléfono',
  conductor: 'Conductor',
  placa: 'Placa',
  institucion: 'Institución',
};

/** Ancho relativo de cada columna; se normaliza al 100 % de las marcadas. */
export const ANCHO_RELATIVO: Record<ColumnaApartado4, number> = {
  ids: 22,
  fecha: 14,
  zonal: 22,
  control: 22,
  punto: 26,
  funcionario: 28,
  telefono: 15,
  conductor: 24,
  placa: 12,
  institucion: 26,
};

/** Con más columnas que esto, la tabla del Apartado Cuarto baja su letra. */
export const COLUMNAS_CON_LETRA_NORMAL = 7;
/** La letra de la tabla con muchas columnas, en puntos. */
export const LETRA_TABLA_DENSA = 7.5;

/** Lo que va en Conductor y Placa sin asignación de la DAF. */
export const POR_ASIGNAR = 'Por asignar';
/** Lo que imprime `{{funcionarios}}` sin nombre. */
export const SIN_FUNCIONARIOS = 'Sin funcionarios asignados';

export interface ConfiguracionPlantilla {
  /** PARA y ASUNTO bajo «Ciudad y fecha». */
  mostrarEncabezado: boolean;
  /** La fila Acción / Siglas Unidad / Fecha del cierre. */
  mostrarTablaControl: boolean;
  /** Las columnas del Apartado Cuarto, en el orden fijo. */
  columnasApartado4: ColumnaApartado4[];
  /** La columna IDS de la tabla inferior (IDS · Memorando u oficio · Motivo). */
  idsTablaInferior: boolean;
  /**
   * Versión SIN configuración guardada (anterior al 2026-11-11): el render conserva hasta los anchos
   * de columna de siempre, para que una orden vigente se vea exactamente igual.
   */
  legada?: true;
}

/** La configuración que reproduce el PDF de antes. */
export const CONFIGURACION_POR_DEFECTO: ConfiguracionPlantilla = {
  mostrarEncabezado: true,
  mostrarTablaControl: true,
  columnasApartado4: [
    'fecha',
    'zonal',
    'funcionario',
    'telefono',
    'institucion',
  ],
  idsTablaInferior: true,
};

export const esColumnaApartado4 = (valor: unknown): valor is ColumnaApartado4 =>
  typeof valor === 'string' &&
  (COLUMNAS_APARTADO4 as readonly string[]).includes(valor);

/** Las columnas dadas, sin repetir y en el orden fijo. */
export const enOrdenFijo = (
  columnas: readonly ColumnaApartado4[],
): ColumnaApartado4[] => COLUMNAS_APARTADO4.filter((c) => columnas.includes(c));

/**
 * La configuración guardada (JSON), tolerante: lo que falte o no se entienda toma el valor por
 * omisión. Nula → el PDF de antes. Sin ninguna columna válida → las de omisión.
 */
export function aConfiguracion(valor: unknown): ConfiguracionPlantilla {
  if (valor === null || typeof valor !== 'object') {
    return {
      ...CONFIGURACION_POR_DEFECTO,
      columnasApartado4: [...CONFIGURACION_POR_DEFECTO.columnasApartado4],
      legada: true,
    };
  }
  const dato = valor as Record<string, unknown>;
  const bandera = (clave: keyof ConfiguracionPlantilla): boolean =>
    typeof dato[clave] === 'boolean'
      ? dato[clave]
      : (CONFIGURACION_POR_DEFECTO[clave] as boolean);
  const columnas = Array.isArray(dato.columnasApartado4)
    ? enOrdenFijo(dato.columnasApartado4.filter(esColumnaApartado4))
    : [];
  return {
    mostrarEncabezado: bandera('mostrarEncabezado'),
    mostrarTablaControl: bandera('mostrarTablaControl'),
    columnasApartado4:
      columnas.length > 0
        ? columnas
        : [...CONFIGURACION_POR_DEFECTO.columnasApartado4],
    idsTablaInferior: bandera('idsTablaInferior'),
  };
}

/** Por qué una configuración que llega del editor no se puede guardar, o `null`. */
export function errorDeConfiguracion(valor: unknown): string | null {
  if (valor === null || typeof valor !== 'object') {
    return 'La configuración de la plantilla no es válida.';
  }
  const dato = valor as Record<string, unknown>;
  for (const clave of [
    'mostrarEncabezado',
    'mostrarTablaControl',
    'idsTablaInferior',
  ] as const) {
    if (typeof dato[clave] !== 'boolean') {
      return 'La configuración de la plantilla no es válida.';
    }
  }
  const columnas = dato.columnasApartado4;
  if (!Array.isArray(columnas) || columnas.length === 0) {
    return 'El Apartado Cuarto debe imprimir al menos una columna.';
  }
  const desconocida: unknown = (columnas as unknown[]).find(
    (c) => !esColumnaApartado4(c),
  );
  if (desconocida !== undefined) {
    return `La columna ${JSON.stringify(desconocida)} no existe en el Apartado Cuarto.`;
  }
  if (new Set(columnas).size !== columnas.length) {
    return 'Una columna del Apartado Cuarto está repetida.';
  }
  return null;
}

/**
 * Los anchos de las columnas marcadas, en porcentaje, que suman exactamente 100 (con dos
 * decimales; el redondeo se ajusta en la última).
 */
export function anchosDeColumnas(
  columnas: readonly ColumnaApartado4[],
): number[] {
  if (columnas.length === 0) return [];
  const total = columnas.reduce((suma, c) => suma + ANCHO_RELATIVO[c], 0);
  const anchos = columnas.map(
    (c) => Math.round((ANCHO_RELATIVO[c] / total) * 10000) / 100,
  );
  const desvio =
    Math.round((100 - anchos.reduce((suma, a) => suma + a, 0)) * 100) / 100;
  anchos[anchos.length - 1] =
    Math.round((anchos[anchos.length - 1] + desvio) * 100) / 100;
  return anchos;
}

/** ¿La tabla del Apartado Cuarto lleva la letra reducida? */
export const conLetraDensa = (columnas: readonly ColumnaApartado4[]): boolean =>
  columnas.length > COLUMNAS_CON_LETRA_NORMAL;
