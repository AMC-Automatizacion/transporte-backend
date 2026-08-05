/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Trazabilidad
 * Archivo: correlacion.middleware.ts
 * Responsabilidad: Establecer el identificador de correlación de la petición y
 *                  devolverlo en la respuesta.
 * Desarrollador: Steven Matute
 * Fecha: 2026-08-05
 *
 * El identificador se genera en el frontend y viaja en la cabecera x-correlation-id.
 * Si no llega, se genera aquí. Se propaga por todos los registros del backend y se
 * devuelve en las respuestas, incluidas las de error, de modo que una petición se
 * puede reconstruir desde el clic del usuario hasta la consulta a la base.
 * Ver docs/FASE4-arquitectura-tecnica.md §12.3.
 *
 * POR QUÉ MIDDLEWARE Y NO INTERCEPTOR. Se implementó primero como interceptor, como
 * nombra el plan, y las pruebas de ejecución mostraron dos fallos:
 *
 *   1. AsyncLocalStorage NO sobrevive al límite de RxJS. Un interceptor devuelve el
 *      Observable, y Nest se suscribe a él FUERA del `run()`, de modo que el contexto
 *      se pierde antes de que el controlador se ejecute. El registro salía sin
 *      correlación.
 *   2. Los interceptores solo corren en rutas emparejadas. Un 404 de ruta inexistente
 *      no pasaba por él, y su respuesta de error salía sin correlación, que es
 *      justamente cuando más falta hace para dar soporte.
 *
 * Un middleware de Express se ejecuta antes del enrutador y para TODA petición, y
 * `next()` invocado dentro del `run()` propaga el contexto a la cadena completa.
 */

import { randomUUID } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';

import { ejecutarConContexto } from '../contexto/contexto-peticion';

export const CABECERA_CORRELACION = 'x-correlation-id';

/** Middleware de correlación. Se registra con `app.use()` antes de todo lo demás. */
export function correlacionMiddleware(
  peticion: Request,
  respuesta: Response,
  siguiente: NextFunction,
): void {
  const recibido = peticion.headers[CABECERA_CORRELACION];
  const correlacionId =
    (Array.isArray(recibido) ? recibido[0] : recibido) ?? randomUUID();

  respuesta.setHeader(CABECERA_CORRELACION, correlacionId);

  ejecutarConContexto(
    {
      correlacionId,
      metodo: peticion.method,
      ruta: peticion.originalUrl,
    },
    () => {
      siguiente();
    },
  );
}
