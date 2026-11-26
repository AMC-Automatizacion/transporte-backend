/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Formularios y catálogos
 * Archivo: configuracion-id-operativo.ts
 * Responsabilidad: Reglas puras de la configuración del Id Operativo por formulario.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-18
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 * ID OPERATIVO CON TIPO ELEGIBLE (2026-11-18).
 *
 * Cada formulario arma el prefijo de su Id de una de dos formas, y es un DATO del formulario:
 *
 *   · PREFIJO_FIJO: el de `t_formulario_prefijo`, como siempre (OCF, OCPMO, OCL, OCECU…).
 *   · TIPO_ELEGIBLE: quien registra elige uno de los tipos activos y su código es el prefijo.
 *     El formulario 7 queda con OC (Operativo de Control) e IC (Intervención de Control).
 *
 * La regla del tipo por defecto PROPONE un tipo en la pantalla; no decide el Id. Hoy existe un
 * criterio, INSTITUCIONES_EXACTAS: si las instituciones elegidas son exactamente las de la
 * regla (el «solo AMC» del 7), `tipoSiCumple`; si no, `tipoEnOtroCaso`. No hay un `if` con el
 * formulario 7 ni con la sigla AMC: las dos cosas son configuración.
 *
 * El frontend tiene la misma regla en `utils/tipoOperativo.util.ts`; las pruebas de las dos
 * cubren los mismos casos.
 * ═══════════════════════════════════════════════════════════════════════════════
 */

/** Cómo se arma el prefijo del Id. Coincide con el enum `ModoIdOperativo` de Prisma. */
export type ModoIdOperativo = 'PREFIJO_FIJO' | 'TIPO_ELEGIBLE';

/** Criterios de la regla por defecto. Coincide con el enum `CriterioTipoDefecto`. */
export type CriterioTipoDefecto = 'INSTITUCIONES_EXACTAS';

export interface TipoOperativo {
  codigo: string;
  nombre: string;
  orden: number;
  activo: boolean;
}

export interface ReglaTipoDefecto {
  criterio: CriterioTipoDefecto;
  institucionIds: number[];
  tipoSiCumple: string;
  tipoEnOtroCaso: string;
}

export interface ConfiguracionIdOperativo {
  modo: ModoIdOperativo;
  tipos: TipoOperativo[];
  regla: ReglaTipoDefecto | null;
}

/** El código de un tipo es un prefijo: de una a doce letras mayúsculas, como `fpre_prefijo`. */
export const PATRON_CODIGO_TIPO = /^[A-Z]{1,12}$/;

/** Los tipos activos en el orden en que se ofrecen. */
export function tiposActivos(
  configuracion: Pick<ConfiguracionIdOperativo, 'tipos'>,
): TipoOperativo[] {
  return configuracion.tipos
    .filter((tipo) => tipo.activo)
    .sort((a, b) => a.orden - b.orden || a.codigo.localeCompare(b.codigo));
}

/** ¿Las instituciones elegidas son exactamente las de la regla? El orden no importa. */
function cumpleInstitucionesExactas(
  regla: ReglaTipoDefecto,
  institucionIds: readonly number[],
): boolean {
  const elegidas = new Set(institucionIds);
  const esperadas = new Set(regla.institucionIds);
  if (esperadas.size === 0 || elegidas.size !== esperadas.size) return false;
  return [...esperadas].every((id) => elegidas.has(id));
}

/**
 * El tipo que se PROPONE para las instituciones elegidas. Sin regla, o si la regla apunta a un
 * tipo inactivo, el primer tipo activo. `null` si el formulario es de prefijo fijo o no tiene
 * tipos activos.
 */
export function tipoPorDefecto(
  configuracion: ConfiguracionIdOperativo,
  institucionIds: readonly number[],
): string | null {
  if (configuracion.modo !== 'TIPO_ELEGIBLE') return null;
  const activos = tiposActivos(configuracion).map((tipo) => tipo.codigo);
  if (activos.length === 0) return null;

  const regla = configuracion.regla;
  if (!regla) return activos[0];

  const propuesto = cumpleInstitucionesExactas(regla, institucionIds)
    ? regla.tipoSiCumple
    : regla.tipoEnOtroCaso;
  return activos.includes(propuesto) ? propuesto : activos[0];
}

/** Lo que el formulario necesita saber para validar una configuración nueva. */
export interface ContextoConfiguracionId {
  nombreFormulario: string;
  /** El formulario elige el prefijo por el área del personal (5, 6, 8) o registra por zonas. */
  numeraPorArea: boolean;
  /** Instituciones del catálogo del formulario. */
  institucionIds: readonly number[];
  /** Prefijos y códigos de tipo de los DEMÁS formularios. */
  prefijosDeOtros: readonly string[];
  /** Códigos de tipo que ya usan operativos de este formulario: no se pueden quitar. */
  codigosEnUso: readonly string[];
}

/**
 * Por qué se rechaza: VALIDACION (400), DUPLICADO (409, el código lo usa otro formulario) o
 * EN_USO (409, se quita un tipo que ya llevan operativos).
 */
export interface RechazoConfiguracionId {
  mensaje: string;
  motivo: 'VALIDACION' | 'DUPLICADO' | 'EN_USO';
}

/**
 * Valida una configuración del Id. Devuelve el primer motivo de rechazo, redactado para el
 * administrador, o `null` si es válida. Pura: el servicio decide el código HTTP.
 */
export function motivoDeRechazo(
  pedido: ConfiguracionIdOperativo,
  contexto: ContextoConfiguracionId,
): RechazoConfiguracionId | null {
  if (pedido.modo === 'PREFIJO_FIJO') {
    return null;
  }

  if (contexto.numeraPorArea) {
    return {
      mensaje: `El formulario ${contexto.nombreFormulario} elige el prefijo según el tipo de personal o registra por zonas: no puede usar un tipo elegible.`,
      motivo: 'VALIDACION',
    };
  }

  const codigos = pedido.tipos.map((tipo) => tipo.codigo);
  const invalido = codigos.find((codigo) => !PATRON_CODIGO_TIPO.test(codigo));
  if (invalido !== undefined) {
    return {
      mensaje: `El código «${invalido}» no es válido: se escribe en mayúsculas, de una a doce letras.`,
      motivo: 'VALIDACION',
    };
  }

  const repetido = codigos.find(
    (codigo, indice) => codigos.indexOf(codigo) !== indice,
  );
  if (repetido !== undefined) {
    return {
      mensaje: `El tipo ${repetido} está repetido en la lista.`,
      motivo: 'VALIDACION',
    };
  }

  const ajeno = codigos.find((codigo) =>
    contexto.prefijosDeOtros.includes(codigo),
  );
  if (ajeno !== undefined) {
    return {
      mensaje: `El código ${ajeno} ya lo usa otro formulario: los identificadores se confundirían.`,
      motivo: 'DUPLICADO',
    };
  }

  const activos = tiposActivos(pedido).map((tipo) => tipo.codigo);
  if (activos.length === 0) {
    return {
      mensaje: 'Debe quedar al menos un tipo activo.',
      motivo: 'VALIDACION',
    };
  }

  const quitado = contexto.codigosEnUso.find(
    (codigo) => !codigos.includes(codigo),
  );
  if (quitado !== undefined) {
    return {
      mensaje: `El tipo ${quitado} ya lo usan operativos registrados: no se puede quitar, solo desactivar.`,
      motivo: 'EN_USO',
    };
  }

  const regla = pedido.regla;
  if (regla) {
    if (
      !activos.includes(regla.tipoSiCumple) ||
      !activos.includes(regla.tipoEnOtroCaso)
    ) {
      return {
        mensaje:
          'La regla por defecto solo puede proponer tipos activos del formulario.',
        motivo: 'VALIDACION',
      };
    }
    if (regla.institucionIds.length === 0) {
      return {
        mensaje: 'La regla por defecto necesita al menos una institución.',
        motivo: 'VALIDACION',
      };
    }
    const ajena = regla.institucionIds.find(
      (id) => !contexto.institucionIds.includes(id),
    );
    if (ajena !== undefined) {
      return {
        mensaje:
          'La regla por defecto usa una institución que no es de este formulario.',
        motivo: 'VALIDACION',
      };
    }
  }

  return null;
}
