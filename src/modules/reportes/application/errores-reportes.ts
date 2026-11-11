/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Reportes · generador
 * Archivo: errores-reportes.ts
 * Responsabilidad: Los rechazos propios del centro de descargas, cada uno con su estado HTTP.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-10
 *
 * Van aparte de `CODIGOS_ERROR` porque solo los produce este submódulo y la pantalla los distingue
 * por el estado (409, 410, 429, 503), no por el código.
 */

import { ApplicationError } from '../../../common/errors/application.error';

/** El archivo todavía no está (en cola, generándose o fallido). */
export class ReporteNoListoError extends ApplicationError {
  constructor(mensaje = 'Este reporte todavía no está listo para descargar.') {
    super(mensaje, 409, 'REPORTE_NO_LISTO');
    this.name = 'ReporteNoListoError';
  }
}

/** El archivo caducó y se borró. */
export class ReporteCaducadoError extends ApplicationError {
  constructor() {
    super(
      'Este archivo caducó. Puede volver a generarlo.',
      410,
      'REPORTE_CADUCADO',
    );
    this.name = 'ReporteCaducadoError';
  }
}

/** Ya tiene el máximo de reportes en cola o generándose. */
export class LimiteEnCursoError extends ApplicationError {
  constructor(maximo: number) {
    super(
      `Ya tiene ${maximo} reportes en cola o generándose. Espere a que termine alguno.`,
      429,
      'REPORTES_EN_CURSO_MAXIMO',
      { maximo },
    );
    this.name = 'LimiteEnCursoError';
  }
}

/** El servidor no tiene la clave de cifrado: no puede guardar ni entregar archivos. */
export class CifradoNoConfiguradoError extends ApplicationError {
  constructor() {
    super(
      'El servidor no tiene configurada la clave de cifrado de los reportes. Avise al administrador del sistema.',
      503,
      'REPORTES_SIN_CIFRADO',
    );
    this.name = 'CifradoNoConfiguradoError';
  }
}

/** La ejecución lista que ya tiene la misma configuración, para el aviso. */
export interface EjecucionRepetida {
  id: string;
  titulo: string;
  formato: string;
  solicitadoEn: string;
  caducaEn: string | null;
}

/**
 * Ya tiene ese mismo reporte listo y sin caducar (misma huella). La pantalla ofrece descargarlo o
 * generarlo de nuevo con `repetir: true`.
 */
export class ReporteYaListoError extends ApplicationError {
  constructor(ejecucion: EjecucionRepetida) {
    super('Ya tiene este reporte listo.', 409, 'REPORTE_YA_LISTO', {
      ejecucion,
    });
    this.name = 'ReporteYaListoError';
  }
}

/** Ya tiene una plantilla activa con ese nombre. */
export class PlantillaRepetidaError extends ApplicationError {
  constructor(nombre: string) {
    super(
      `Ya tiene una plantilla llamada «${nombre}». Elija otro nombre.`,
      409,
      'PLANTILLA_NOMBRE_REPETIDO',
      { nombre },
    );
    this.name = 'PlantillaRepetidaError';
  }
}
