/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Órdenes de servicio · envío por correo
 * Archivo: correo-notificaciones.client.ts
 * Responsabilidad: Encolar un correo con un PDF adjunto en el servicio de Notificaciones de la AMC.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-12
 *
 * CONTRATO (Notificaciones v1.2.1, `README.md` y `config/docs/authentication.md` de ese repositorio):
 *
 *   · `POST {url}/emails/send`, multipart: `to` (uno por destinatario), `subject`, `body` (HTML) y
 *     `attachments`. Sin `Content-Type` a mano: lo pone `fetch` con su boundary.
 *   · Responde **201 `{ message, id, status: "QUEUED" }`**: el correo quedó EN COLA. El envío SMTP lo
 *     hace después su daemon, con reintentos; la respuesta no confirma la entrega.
 *   · `X-Idempotency-Key`: repetir la clave devuelve el correo ya registrado en lugar de crear otro.
 *
 * AUTENTICACIÓN: un JWT de tipo `service` que este backend firma JUSTO ANTES de cada petición, con
 * HS256 y el secreto de Auth central del ambiente (`AUTH_JWT_SECRET`: Notificaciones valida con el
 * mismo), vida de 30 s y `service: "transporte"`. El nombre tiene que estar en
 * `NOTIFICATIONS_ALLOWED_SERVICES` de Notificaciones: si no, responde 401 «Servicio no autorizado».
 * El token no se guarda ni se reutiliza; el secreto nunca sale de este proceso.
 *
 * SIN AXIOS NI `form-data`: `fetch`/`FormData`/`Blob` globales de Node 20, como la firma.
 * El modo simulado (`EMAIL_SERVICE_MOCK`) está encendido por omisión fuera de producción.
 * Las direcciones nunca van a la bitácora: son datos personales.
 */

import { Injectable, Logger } from '@nestjs/common';
import jwt from 'jsonwebtoken';

import { ApplicationError } from '../../../common/errors/application.error';
import { CODIGOS_ERROR } from '../../../common/errors/codigos-error';
import { appConfig } from '../../../config/app.config';

/** Espera máxima por correo: si el servicio no contesta, el lote se detiene. */
const ESPERA_CORREO_MS = 15_000;

/** Vida del token de servicio: Notificaciones rechaza los de más de 30 s. */
const VIDA_TOKEN_SERVICIO_S = 30;

export const MOTIVO_CORREO_SIN_CONFIGURAR =
  'El envío por correo no está configurado en este servidor. Avise al administrador del sistema.';

export const MOTIVO_CORREO_SIN_RESPUESTA =
  'El servicio de correo de la AMC no respondió. Inténtelo de nuevo en unos minutos.';

export const MOTIVO_CORREO_SIN_AUTORIZACION =
  'El servicio de correo de la AMC no reconoce a Transporte (falta autorizarlo en Notificaciones). Avise al administrador del sistema.';

/** El servicio de correo no está configurado, no respondió o rechazó la petición. */
export class CorreoNoDisponibleError extends ApplicationError {
  constructor(mensaje: string, estado = 503) {
    super(mensaje, estado, CODIGOS_ERROR.SERVICIO_CORREO_NO_DISPONIBLE);
    this.name = 'CorreoNoDisponibleError';
  }
}

export interface CorreoSaliente {
  para: string[];
  asunto: string;
  /** HTML, como lo espera el servicio. */
  cuerpo: string;
  adjunto: { nombre: string; contenido: Buffer };
  /** `X-Idempotency-Key`: la misma clave no crea un correo nuevo. */
  claveIdempotencia: string;
}

export interface ResultadoCorreo {
  /** El `id` del correo en Notificaciones. */
  mensajeId: string | null;
  /** Lo que respondió el servicio: «QUEUED» al encolar (o el estado del ya registrado). */
  estadoServicio: string | null;
  /** Las direcciones que el servicio aceptó en la cola: todas, si respondió 2xx. */
  aceptados: string[];
  rechazados: string[];
  simulado: boolean;
}

/** El token `service` de 30 s, firmado con el secreto de Auth del ambiente. */
export function tokenDeServicio(servicio: string, secreto: string): string {
  return jwt.sign(
    { userId: -1, tokenType: 'service', service: servicio },
    secreto,
    {
      algorithm: 'HS256',
      expiresIn: VIDA_TOKEN_SERVICIO_S,
    },
  );
}

@Injectable()
export class CorreoNotificacionesClient {
  private readonly logger = new Logger(CorreoNotificacionesClient.name);

  /** ¿Se puede enviar? Lo pregunta la pantalla antes de ofrecer el botón. */
  disponible(): {
    habilitado: boolean;
    motivo: string | null;
    simulado: boolean;
  } {
    const { url, servicio, simulado } = appConfig.notificaciones;
    if (simulado) return { habilitado: true, motivo: null, simulado: true };
    if (!url || !servicio || !appConfig.sesion.secretoAuth.trim()) {
      return {
        habilitado: false,
        motivo: MOTIVO_CORREO_SIN_CONFIGURAR,
        simulado: false,
      };
    }
    return { habilitado: true, motivo: null, simulado: false };
  }

  async enviar(correo: CorreoSaliente): Promise<ResultadoCorreo> {
    const { url, servicio, simulado } = appConfig.notificaciones;
    if (simulado) {
      return {
        mensajeId: `simulado-${Date.now()}`,
        estadoServicio: 'QUEUED',
        aceptados: [...correo.para],
        rechazados: [],
        simulado: true,
      };
    }
    const secreto = appConfig.sesion.secretoAuth.trim();
    if (!url || !servicio || !secreto) {
      throw new CorreoNoDisponibleError(MOTIVO_CORREO_SIN_CONFIGURAR);
    }

    const formulario = new FormData();
    for (const direccion of correo.para) formulario.append('to', direccion);
    formulario.append('subject', correo.asunto);
    formulario.append('body', correo.cuerpo);
    formulario.append(
      'attachments',
      new Blob([new Uint8Array(correo.adjunto.contenido)], {
        type: 'application/pdf',
      }),
      correo.adjunto.nombre,
    );

    let respuesta: Response;
    try {
      respuesta = await fetch(`${url}/emails/send`, {
        method: 'POST',
        body: formulario,
        headers: {
          // Uno nuevo por petición: dura 30 s y no se guarda.
          Authorization: `Bearer ${tokenDeServicio(servicio, secreto)}`,
          'X-Idempotency-Key': correo.claveIdempotencia,
        },
        signal: AbortSignal.timeout(ESPERA_CORREO_MS),
      });
    } catch (causa) {
      this.logger.error(
        `El servicio de correo no respondió: ${causa instanceof Error ? causa.name : 'error'}`,
      );
      throw new CorreoNoDisponibleError(MOTIVO_CORREO_SIN_RESPUESTA, 502);
    }

    if (!respuesta.ok) {
      const motivo = await this.motivoDelServicio(respuesta);
      this.logger.warn(
        `El servicio de correo respondió ${respuesta.status}${motivo ? ` («${motivo}»)` : ''}.`,
      );
      throw new CorreoNoDisponibleError(
        this.mensajeDeRechazo(respuesta.status, motivo),
        502,
      );
    }

    let cuerpo: Record<string, unknown> = {};
    try {
      cuerpo = (await respuesta.json()) as Record<string, unknown>;
    } catch {
      // Sin cuerpo legible: respondió 2xx, el correo quedó registrado.
    }
    const id = cuerpo.id;
    return {
      mensajeId:
        typeof id === 'string' || typeof id === 'number' ? String(id) : null,
      estadoServicio: typeof cuerpo.status === 'string' ? cuerpo.status : null,
      aceptados: [...correo.para],
      rechazados: [],
      simulado: false,
    };
  }

  /** El texto para el funcionario según lo que rechazó Notificaciones. */
  private mensajeDeRechazo(estado: number, motivo: string): string {
    if (estado === 401 && /servicio no autorizado/i.test(motivo)) {
      return MOTIVO_CORREO_SIN_AUTORIZACION;
    }
    if (estado === 401 || estado === 403) {
      return 'El servicio de correo rechazó la credencial de este servidor. Avise al administrador del sistema.';
    }
    if (estado === 400) {
      return `El servicio de correo no aceptó el mensaje${motivo ? `: ${motivo}` : '.'}`;
    }
    return `El servicio de correo respondió con un error (${estado}). Inténtelo de nuevo en unos minutos.`;
  }

  private async motivoDelServicio(respuesta: Response): Promise<string> {
    try {
      const cuerpo = (await respuesta.json()) as { message?: unknown };
      if (typeof cuerpo.message === 'string') return cuerpo.message.trim();
      if (Array.isArray(cuerpo.message)) return cuerpo.message.join(' ').trim();
    } catch {
      // Sin cuerpo legible.
    }
    return '';
  }
}
