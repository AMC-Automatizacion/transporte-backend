/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Manejo de errores
 * Archivo: http-exception.filter.ts
 * Responsabilidad: Devolver el formato uniforme de error sin filtrar detalle interno.
 * Desarrollador: Doris Villavicencio · adaptado por Steven Matute
 * Fecha: 2026-08-05
 *
 * Formato obligatorio de docs/IMPLEMENTATION_GUIDE.md §11.2:
 *   statusCode · codigo · mensaje · detalles · correlacionId · timestamp · ruta
 *
 * El campo `mensaje` SE MUESTRA TAL CUAL al funcionario. El campo `codigo` va
 * dirigido al desarrollador y permite al frontend reaccionar de forma diferenciada
 * sin interpretar cadenas de texto.
 */

import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import type { Request, Response } from 'express';

import { ApplicationError } from '../errors/application.error';
import {
  CODIGO_ERROR_INTERNO,
  CODIGO_NO_ENCONTRADO,
  CODIGO_VALIDACION,
  CODIGOS_ERROR,
} from '../errors/codigos-error';
import { obtenerContexto } from '../contexto/contexto-peticion';
import { LoggerService } from '../logger/logger.service';
import { marcaDeTiempo } from '../utilidades/marca-tiempo';

const MENSAJE_GENERICO =
  'Ocurrió un error inesperado. Informe a soporte técnico con el identificador de correlación.';

/** A partir de este estado, el fallo es del servidor y su detalle no se devuelve. */
const ESTADO_ERROR_SERVIDOR = 500;

interface RespuestaError {
  statusCode: number;
  codigo: string;
  mensaje: string;
  detalles?: unknown;
  correlacionId?: string;
  timestamp: string;
  ruta: string;
}

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  constructor(private readonly logger: LoggerService) {}

  catch(excepcion: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const respuesta = ctx.getResponse<Response>();
    const peticion = ctx.getRequest<Request>();

    const cuerpo = this.componer(excepcion, peticion);

    if (cuerpo.statusCode >= ESTADO_ERROR_SERVIDOR) {
      // El detalle interno se registra en el servidor y NUNCA se devuelve: puede
      // traer cadenas de conexión, consultas o rutas del servidor.
      this.logger.error('Error no controlado', {
        ruta: cuerpo.ruta,
        traza: excepcion instanceof Error ? excepcion.stack : String(excepcion),
      });
    }

    respuesta.status(cuerpo.statusCode).json(cuerpo);
  }

  private componer(excepcion: unknown, peticion: Request): RespuestaError {
    const contexto = obtenerContexto();
    const base = {
      correlacionId: contexto?.correlacionId,
      timestamp: marcaDeTiempo(),
      ruta: peticion.originalUrl,
    };

    if (excepcion instanceof ApplicationError) {
      return {
        ...base,
        statusCode: excepcion.statusCode,
        codigo: excepcion.code,
        mensaje: excepcion.message,
        detalles: excepcion.details,
      };
    }

    if (excepcion instanceof HttpException) {
      return { ...base, ...traducirHttpException(excepcion) };
    }

    return {
      ...base,
      statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
      codigo: CODIGO_ERROR_INTERNO,
      mensaje: MENSAJE_GENERICO,
    };
  }
}

/**
 * Traduce las excepciones de NestJS al formato del módulo.
 *
 * El caso importante es el 400 del ValidationPipe con `forbidNonWhitelisted`: es el
 * que rechaza los campos que la DAF no puede escribir, y debe salir con el código
 * CAMPOS_NO_PERMITIDOS y la lista de campos rechazados. Ver §16.2 de la guía.
 */
function traducirHttpException(excepcion: HttpException): {
  statusCode: number;
  codigo: string;
  mensaje: string;
  detalles?: unknown;
} {
  const estado: HttpStatus = excepcion.getStatus();
  const respuesta = excepcion.getResponse();
  const mensajes = extraerMensajes(respuesta);

  if (estado === HttpStatus.BAD_REQUEST) {
    const camposRechazados = mensajes
      .map((mensaje) => /^property (.+) should not exist$/.exec(mensaje)?.[1])
      .filter((campo): campo is string => campo !== undefined);

    if (camposRechazados.length > 0) {
      return {
        statusCode: estado,
        codigo: CODIGOS_ERROR.CAMPOS_NO_PERMITIDOS,
        mensaje:
          'Transportes solo puede modificar el conductor y el vehículo. El resto de la planificación llega bloqueado.',
        detalles: { camposRechazados },
      };
    }

    return {
      statusCode: estado,
      codigo: CODIGO_VALIDACION,
      mensaje: mensajes[0] ?? 'La información enviada no está completa.',
      detalles: mensajes.length > 1 ? { motivos: mensajes } : undefined,
    };
  }

  if (estado === HttpStatus.NOT_FOUND) {
    return {
      statusCode: estado,
      codigo: CODIGO_NO_ENCONTRADO,
      mensaje: 'El recurso solicitado no existe.',
    };
  }

  return {
    statusCode: estado,
    codigo: CODIGO_ERROR_INTERNO,
    mensaje: mensajes[0] ?? excepcion.message,
  };
}

/** Extrae los mensajes de la respuesta de una HttpException, sea cual sea su forma. */
function extraerMensajes(respuesta: string | object): string[] {
  if (typeof respuesta === 'string') return [respuesta];

  const contenido = (respuesta as { message?: unknown }).message;
  if (typeof contenido === 'string') return [contenido];
  if (Array.isArray(contenido)) {
    return contenido.filter((item): item is string => typeof item === 'string');
  }
  return [];
}
