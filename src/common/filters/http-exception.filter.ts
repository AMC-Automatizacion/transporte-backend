/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Manejo de errores
 * Archivo: http-exception.filter.ts
 * Responsabilidad: Devolver un formato uniforme de error sin filtrar detalle interno.
 * Desarrollador: Doris Villavicencio · adaptado por Steven Matute
 * Fecha: 2026-08-04
 */

import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Request, Response } from 'express';
import { ApplicationError } from '../errors/application.error';

/**
 * Filtro global de excepciones.
 *
 * El formato completo del apartado §11.2 de la guía —con `codigo`, `detalles` y
 * `correlacionId`— se incorpora en el módulo M-04, junto con la jerarquía de errores
 * y el interceptor de correlación.
 */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let mensaje: unknown =
      'Ocurrió un error inesperado. Informe a soporte técnico.';

    if (exception instanceof ApplicationError) {
      status = exception.statusCode;
      mensaje = exception.message;
    } else if (exception instanceof HttpException) {
      status = exception.getStatus();
      mensaje = exception.getResponse();
    } else {
      // Un error no controlado puede traer detalle interno —cadenas de conexión,
      // consultas, rutas del servidor—. Se registra en el servidor y NUNCA se
      // devuelve al cliente. Ver docs/IMPLEMENTATION_GUIDE.md §16.3 y
      // docs/FASE4-arquitectura-tecnica.md §13.4.
      this.logger.error(
        `Error no controlado en ${request.method} ${request.url}`,
        exception instanceof Error ? exception.stack : String(exception),
      );
    }

    response.status(status).json({
      statusCode: status,
      message: mensaje,
      timestamp: new Date().toISOString(),
      path: request.url,
    });
  }
}
