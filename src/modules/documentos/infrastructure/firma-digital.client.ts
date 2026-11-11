/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Órdenes de servicio · firma electrónica del Director
 * Archivo: firma-digital.client.ts
 * Responsabilidad: Firmar un PDF con la firma electrónica (.p12) que el Director tiene guardada en
 *                  Auth central, con la clave que él escribe en ese momento.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-09-22
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 * FIRMA PERSONAL DESDE AUTH (2026-11-10, plan «firma-electronica-director», variante A). Antes firmaba
 * con UN `.p12` del servidor puesto por variables de entorno (`FIRMA_P12_PATH`…); se retiró. Ahora:
 *
 *   1. `estado`: ¿el usuario del token tiene firma ACTIVA en Auth? (`GET /users`, `signature.enabled`).
 *   2. `abrirSesionDeFirma`: pide su `.p12` (`GET /users/:id/signature/file`) UNA vez por lote.
 *   3. `firmar`: `POST /firmas/sign-pdf/upload` con el PDF, el `.p12`, la clave y dónde va el sello.
 *
 * QUÉ SE PROTEGE, Y CÓMO:
 *   · El id de Auth sale del TOKEN DE LA SESIÓN (su `userId`), nunca de algo que mande el navegador:
 *     solo se pide el `.p12` del propio Director.
 *   · El `.p12` y la clave viven en memoria durante el lote y se descartan. Nunca van a disco ni a
 *     la bitácora (los registros de este archivo nombran el estado HTTP, nunca el contenido).
 *   · Los rechazos de Auth («Contraseña incorrecta», «La firma electrónica ha caducado») se devuelven
 *     con su texto: están escritos para el funcionario (regla 7 del frontend).
 *
 * Para pasar a la variante B (una ruta de Auth que firme con el `.p12` guardado, sin que salga de
 * Auth) basta reescribir `abrirSesionDeFirma` y `firmar`: el servicio no cambia.
 *
 * SIN AXIOS NI `form-data`: `fetch`/`FormData`/`Blob` globales de Node 20.
 * ═══════════════════════════════════════════════════════════════════════════════
 */

import { Injectable, Logger } from '@nestjs/common';
import {
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFString,
} from 'pdf-lib';

import { conBearer } from '../../../common/auth/con-bearer';
import { ApplicationError } from '../../../common/errors/application.error';
import { CODIGOS_ERROR } from '../../../common/errors/codigos-error';
import { appConfig } from '../../../config/app.config';
import type { UbicacionFirma } from '../application/exportador-orden-memorando';

/** Auth responde en segundos; firmar un PDF puede tardar algo más. */
const ESPERA_CONSULTA_MS = 8000;
const ESPERA_FIRMA_MS = 30000;

/** Lo que dura un lote: el `.p12` del Director, en memoria. */
export interface SesionDeFirma {
  readonly tokenAuth: string;
  readonly certificado: Buffer;
  readonly nombreArchivo: string;
}

/** ¿Puede firmar? Con el motivo en palabras si no. */
export interface EstadoFirma {
  habilitada: boolean;
  motivo: string | null;
}

/** Un rechazo de la firma: 400 si es del funcionario (clave, caducada), 502 si es del servicio. */
export class FirmaRechazadaError extends ApplicationError {
  constructor(mensaje: string, estado = 400) {
    super(mensaje, estado, CODIGOS_ERROR.SERVICIO_FIRMA_NO_DISPONIBLE);
    this.name = 'FirmaRechazadaError';
  }
}

export const MOTIVO_SIN_SESION_AUTH =
  'Su sesión no trae la credencial de Auth central. Vuelva a entrar desde el portal institucional para poder firmar.';
export const MOTIVO_SIN_FIRMA =
  'Su cuenta no tiene firma electrónica habilitada en Auth central. Pídale al administrador que la active y cargue su archivo .p12.';
const MOTIVO_SIN_AUTH =
  'La firma electrónica no está configurada en este ambiente (falta la dirección de Auth central). Avise al administrador del sistema.';

/** El `userId` del token de Auth (`{ userId, iat, exp }`), sin verificarlo: lo verifica Auth. */
export function usuarioDelToken(tokenAuth: string): number | null {
  const partes = tokenAuth.replace(/^Bearer\s+/i, '').split('.');
  if (partes.length !== 3) return null;
  try {
    const carga = JSON.parse(
      Buffer.from(partes[1], 'base64url').toString('utf8'),
    ) as { userId?: unknown };
    return typeof carga.userId === 'number' && Number.isInteger(carga.userId)
      ? carga.userId
      : null;
  } catch {
    return null;
  }
}

/**
 * El nombre del firmante que Auth puso en la firma del PDF (`/Name` del diccionario `/Sig`, que es
 * el CN del certificado). `null` si no se encuentra.
 */
export async function nombreDelFirmante(pdf: Buffer): Promise<string | null> {
  try {
    const documento = await PDFDocument.load(pdf, { updateMetadata: false });
    for (const [, objeto] of documento.context.enumerateIndirectObjects()) {
      if (!(objeto instanceof PDFDict)) continue;
      if (objeto.get(PDFName.of('Type')) !== PDFName.of('Sig')) continue;
      const nombre = objeto.get(PDFName.of('Name'));
      if (nombre instanceof PDFString || nombre instanceof PDFHexString) {
        const texto = nombre.decodeText().trim();
        if (texto) return texto;
      }
    }
  } catch {
    // Un PDF que pdf-lib no lee: el nombre queda sin saberse, la firma sigue siendo válida.
  }
  return null;
}

@Injectable()
export class FirmaDigitalClient {
  private readonly logger = new Logger(FirmaDigitalClient.name);

  private get urlAuth(): string {
    return appConfig.sesion.urlApiAuth;
  }

  /** ¿El usuario de este token tiene firma electrónica activa en Auth? */
  async estado(tokenAuth: string | null): Promise<EstadoFirma> {
    if (!this.urlAuth) return { habilitada: false, motivo: MOTIVO_SIN_AUTH };
    if (!tokenAuth)
      return { habilitada: false, motivo: MOTIVO_SIN_SESION_AUTH };
    const id = usuarioDelToken(tokenAuth);
    if (id === null) {
      return { habilitada: false, motivo: MOTIVO_SIN_SESION_AUTH };
    }
    const respuesta = await this.pedir(`/users`, tokenAuth, ESPERA_CONSULTA_MS);
    const usuarios: unknown = await respuesta.json().catch(() => null);
    if (!Array.isArray(usuarios)) {
      throw new FirmaRechazadaError(
        'Auth central devolvió los usuarios en un formato inesperado. Avise al administrador del sistema.',
        502,
      );
    }
    const suyo = usuarios.find(
      (u: unknown) =>
        typeof u === 'object' &&
        u !== null &&
        (u as { id?: unknown }).id === id,
    ) as { signature?: { enabled?: unknown } } | undefined;
    return suyo?.signature?.enabled === true
      ? { habilitada: true, motivo: null }
      : { habilitada: false, motivo: MOTIVO_SIN_FIRMA };
  }

  /** Comprueba la firma y trae el `.p12` del Director para todo el lote. */
  async abrirSesionDeFirma(tokenAuth: string | null): Promise<SesionDeFirma> {
    const estado = await this.estado(tokenAuth);
    if (!estado.habilitada || !tokenAuth) {
      throw new FirmaRechazadaError(estado.motivo ?? MOTIVO_SIN_FIRMA, 409);
    }
    const id = usuarioDelToken(tokenAuth) as number;
    const respuesta = await this.pedir(
      `/users/${id}/signature/file`,
      tokenAuth,
      ESPERA_CONSULTA_MS,
    );
    const certificado = Buffer.from(await respuesta.arrayBuffer());
    if (certificado.length === 0) {
      throw new FirmaRechazadaError(MOTIVO_SIN_FIRMA, 409);
    }
    const disposicion = respuesta.headers.get('content-disposition') ?? '';
    const nombreArchivo =
      /filename="?([^";]+)"?/i.exec(disposicion)?.[1] ?? 'firma.p12';
    return { tokenAuth, certificado, nombreArchivo };
  }

  /** Firma un PDF con el `.p12` de la sesión y la clave. Devuelve el PDF firmado. */
  async firmar(
    sesion: SesionDeFirma,
    clave: string,
    pdf: Buffer,
    ubicacion: UbicacionFirma,
  ): Promise<Buffer> {
    const formulario = new FormData();
    formulario.append(
      'pdf',
      new Blob([new Uint8Array(pdf)], { type: 'application/pdf' }),
      'orden.pdf',
    );
    formulario.append(
      'signature',
      new Blob([new Uint8Array(sesion.certificado)], {
        type: 'application/x-pkcs12',
      }),
      /\.(p12|pfx)$/i.test(sesion.nombreArchivo)
        ? sesion.nombreArchivo
        : 'firma.p12',
    );
    formulario.append('password', clave);
    formulario.append('page', String(ubicacion.pagina));
    formulario.append('offsetX', String(ubicacion.x));
    formulario.append('offsetY', String(ubicacion.y));

    const respuesta = await this.pedir(
      '/firmas/sign-pdf/upload',
      sesion.tokenAuth,
      ESPERA_FIRMA_MS,
      { method: 'POST', body: formulario },
    );
    const firmado = Buffer.from(await respuesta.arrayBuffer());
    if (firmado.subarray(0, 5).toString() !== '%PDF-') {
      throw new FirmaRechazadaError(
        'El servicio de firma no devolvió un PDF. Inténtelo de nuevo en unos minutos.',
        502,
      );
    }
    return firmado;
  }

  /**
   * Una petición a Auth. Un fallo de red es 502; un rechazo trae el `message` de Auth tal cual
   * (Auth rechaza con 500 y el motivo en el cuerpo, no con 401/400).
   */
  private async pedir(
    ruta: string,
    tokenAuth: string,
    espera: number,
    opciones: { method?: string; body?: FormData } = {},
  ): Promise<Response> {
    if (!this.urlAuth) throw new FirmaRechazadaError(MOTIVO_SIN_AUTH, 503);
    let respuesta: Response;
    try {
      respuesta = await fetch(`${this.urlAuth}${ruta}`, {
        method: opciones.method ?? 'GET',
        body: opciones.body,
        headers: { Authorization: conBearer(tokenAuth) },
        signal: AbortSignal.timeout(espera),
      });
    } catch (causa) {
      this.logger.error(
        `Auth central no respondió (${ruta.split('/').slice(0, 3).join('/')}): ${
          causa instanceof Error ? causa.name : 'error'
        }`,
      );
      throw new FirmaRechazadaError(
        'No se pudo firmar: Auth central no respondió. Inténtelo de nuevo en unos minutos.',
        502,
      );
    }
    if (respuesta.ok) return respuesta;

    const motivo = await this.motivoDeAuth(respuesta);
    this.logger.warn(
      `Auth central rechazó ${opciones.method ?? 'GET'} ${ruta.split('/').slice(0, 3).join('/')} con ${respuesta.status}.`,
    );
    if (/firma no encontrada|firma electrónica no encontrada/i.test(motivo)) {
      throw new FirmaRechazadaError(MOTIVO_SIN_FIRMA, 409);
    }
    if (/token/i.test(motivo)) {
      throw new FirmaRechazadaError(
        `Auth central rechazó su sesión («${motivo}»). Vuelva a entrar desde el portal institucional para poder firmar.`,
        // 409 y no 401: un 401 de este servidor cerraría la sesión del Director en la pantalla.
        409,
      );
    }
    // «Contraseña incorrecta», «La firma electrónica ha caducado»…: del funcionario, tal cual.
    throw new FirmaRechazadaError(
      motivo || `El servicio de firma respondió ${respuesta.status}.`,
      motivo ? 400 : 502,
    );
  }

  private async motivoDeAuth(respuesta: Response): Promise<string> {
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
