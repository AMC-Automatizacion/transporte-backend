/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Objetos de valor del dominio
 * Archivo: tipo-transporte.ts
 * Responsabilidad: Decidir en UN solo sitio qué tipos de transporte piden vehículo a la DAF.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-10-23
 *
 * ANTES ERA UN `=== 'PROPIOS_MEDIOS'` REPETIDO en tramos, alertas, la Jornada DAF, las
 * coincidencias y la demanda de flota. Al llegar «Vehículo de otra institución» (2026-10-23),
 * que tampoco pide vehículo, cada copia olvidada era un operativo con tramos fantasma: el
 * `switch` de `plan-tramos.ts` cae en COMPLETO por omisión. Todos preguntan aquí.
 *
 * NO IMPORTA EL ENUMERADO DE PRISMA, igual que `estado-transporte.ts`: los nombres coinciden con
 * `e_tipo_transporte` y el dominio no depende de la capa de datos.
 */

export type TipoTransporteValor =
  | 'COMPLETO'
  | 'SOLO_INICIO'
  | 'SOLO_FIN'
  | 'INICIO_Y_FIN'
  | 'PROPIOS_MEDIOS'
  | 'OTRA_INSTITUCION'
  | 'SOLO_MOVILIZACION';

/**
 * SOLO MOVILIZACIÓN (2026-11-18, decisión del negocio): el conductor y el vehículo acompañan al
 * equipo de inicio a fin solo para movilizarse. No dejan ni retiran a nadie —ni al propio equipo
 * ni a otros operativos— y la unidad nunca se comparte: es SIEMPRE exclusiva. Ocupa al conductor
 * como COMPLETO (un tramo de inicio a fin).
 */
export const esExclusivoPorTipo = (tipo: TipoTransporteValor): boolean =>
  tipo === 'SOLO_MOVILIZACION';

/** Tipos con los que la DAF no asigna vehículo: no generan tramos ni alertas de transporte. */
export const TIPOS_SIN_VEHICULO_DAF = [
  'PROPIOS_MEDIOS',
  'OTRA_INSTITUCION',
] as const satisfies readonly TipoTransporteValor[];

/** ¿El operativo pide vehículo a la DAF? */
export const pideVehiculoDaf = (tipo: TipoTransporteValor): boolean =>
  !(TIPOS_SIN_VEHICULO_DAF as readonly TipoTransporteValor[]).includes(tipo);
