/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Trazabilidad
 * Archivo: logger.service.ts
 * Responsabilidad: Emitir registros estructurados sin datos personales.
 * Desarrollador: Steven Matute
 * Fecha: 2026-08-05
 *
 * LO QUE NUNCA SE REGISTRA, de docs/FASE4-arquitectura-tecnica.md §12.4:
 * teléfonos, cédulas, contenido de órdenes de servicio, tokens y credenciales.
 *
 * No basta con la disciplina de quien escribe la llamada: el servicio SUPRIME esos
 * campos aunque se le pasen. Es el mismo criterio que aplica el análisis al dato
 * aislado de la orden de servicio (HAL-04): convertir una regla de conducta en una
 * garantía de la construcción.
 */

import { Injectable, LoggerService as LoggerNest } from '@nestjs/common';

import { appConfig } from '../../config/app.config';
import { obtenerContexto } from '../contexto/contexto-peticion';
import { marcaDeTiempo } from '../utilidades/marca-tiempo';

export type NivelRegistro = 'error' | 'warn' | 'info' | 'debug';

/** Campos cuyo valor nunca sale en un registro, se pasen como se pasen. */
const CAMPOS_SUPRIMIDOS = [
  'telefono',
  'telefonos',
  'cedula',
  'cedulas',
  'datoAislado',
  'oser_dato_aislado',
  'token',
  'accessToken',
  'authorization',
  'password',
  'clave',
  'contrasena',
  'contraseña',
];

const SUPRIMIDO = '[suprimido]';

const ORDEN_NIVEL: Record<NivelRegistro, number> = {
  error: 0,
  warn: 1,
  info: 2,
  debug: 3,
};

/** Datos adicionales que acompañan a un registro. */
export type DatosRegistro = Record<string, unknown>;

@Injectable()
export class LoggerService implements LoggerNest {
  private readonly nivelMinimo: NivelRegistro;

  constructor() {
    const configurado = (process.env.LOG_LEVEL ?? 'info') as NivelRegistro;
    this.nivelMinimo = configurado in ORDEN_NIVEL ? configurado : 'info';
  }

  error(mensaje: string, datos?: DatosRegistro | string): void {
    this.emitir('error', mensaje, datos);
  }

  warn(mensaje: string, datos?: DatosRegistro | string): void {
    this.emitir('warn', mensaje, datos);
  }

  /** Hitos del negocio: cuadro cerrado, orden emitida. */
  log(mensaje: string, datos?: DatosRegistro | string): void {
    this.emitir('info', mensaje, datos);
  }

  debug(mensaje: string, datos?: DatosRegistro | string): void {
    this.emitir('debug', mensaje, datos);
  }

  private emitir(
    nivel: NivelRegistro,
    mensaje: string,
    datos?: DatosRegistro | string,
  ): void {
    if (ORDEN_NIVEL[nivel] > ORDEN_NIVEL[this.nivelMinimo]) {
      return;
    }

    const contexto = obtenerContexto();
    // Nest invoca a su registrador con una cadena de contexto como segundo argumento
    // -«NestApplication», «RoutesResolver»-; el módulo lo hace con un objeto de datos.
    // Se admiten ambas formas para que toda la aplicación emita el mismo formato.
    const adicionales: DatosRegistro =
      typeof datos === 'string' ? { origen: datos } : (datos ?? {});

    const registro = {
      momento: marcaDeTiempo(),
      nivel,
      modulo: 'transporte',
      correlacionId: contexto?.correlacionId,
      usuarioId: contexto?.usuarioId,
      rol: contexto?.rol,
      mensaje,
      ...suprimirDatosPersonales(adicionales),
    };

    const salida = JSON.stringify(registro);

    if (nivel === 'error') {
      console.error(salida);
    } else if (nivel === 'warn') {
      console.warn(salida);
    } else {
      console.log(salida);
    }
  }
}

/**
 * Reemplaza el valor de los campos sensibles, recorriendo objetos y arreglos.
 * Se exporta para poder probarlo por separado.
 */
export function suprimirDatosPersonales(valor: DatosRegistro): DatosRegistro;
export function suprimirDatosPersonales(valor: unknown): unknown;
export function suprimirDatosPersonales(valor: unknown): unknown {
  if (Array.isArray(valor)) {
    return valor.map((elemento) => suprimirDatosPersonales(elemento));
  }

  if (valor === null || typeof valor !== 'object') {
    return valor;
  }

  const resultado: Record<string, unknown> = {};
  for (const [clave, contenido] of Object.entries(
    valor as Record<string, unknown>,
  )) {
    resultado[clave] = CAMPOS_SUPRIMIDOS.includes(clave)
      ? SUPRIMIDO
      : suprimirDatosPersonales(contenido);
  }
  return resultado;
}

/** Nivel mínimo efectivo, expuesto para diagnóstico del arranque. */
export const nivelConfigurado = (): string =>
  appConfig.baseDatos.registroConsultas
    ? 'debug'
    : (process.env.LOG_LEVEL ?? 'info');
