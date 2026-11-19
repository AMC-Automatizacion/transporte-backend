/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Roles de Auth central
 * Archivo: roles-auth-central.client.ts
 * Responsabilidad: Leer los roles de Auth central desde su API, con el token del administrador.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-12 (API en lugar de base: 2026-11-13)
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 * LA RUTA: `GET {AUTH_API_URL}/roles/bySubsystem`, la misma con que el portal de Auth arma su
 * pantalla de roles. Devuelve TODOS los subsistemas, cada uno con sus roles `{ id, name }`, ya sin
 * los borrados. No trae `can_be_selected` ni `created_at`: por eso aquí no hay fecha y el orden
 * lo da el id (autoincremental). Revisado en el código de Auth y en el servidor el 2026-11-13.
 *
 * CON EL TOKEN DE QUIEN PREGUNTA, como `GET /users` del directorio: Auth no tiene token de
 * servicio ni API key. Sin token (sesión anterior al canje) cuenta como un fallo de lectura.
 *
 * CACHÉ DE 60 s, compartida: la lista es la misma para todos los administradores. `actualizar`
 * la salta (el botón «Actualizar» del combo). Un fallo no se guarda en caché.
 *
 * UN FALLO NUNCA TUMBA LA ADMINISTRACIÓN: `disponible: false` con el mensaje para el usuario; el
 * detalle técnico (estado HTTP, motivo de Auth) va solo al registro, y nunca el token.
 * ═══════════════════════════════════════════════════════════════════════════════
 */

import { Injectable, Logger } from '@nestjs/common';

import { appConfig } from '../../../config/app.config';

/** Un rol de Auth central, ya normalizado. */
export interface RolDeAuth {
  id: number;
  nombre: string;
  subsistemaId: number;
}

export type LecturaAuth<T> =
  | { disponible: true; datos: T }
  | { disponible: false; motivo: string };

/** El único texto que ve el usuario cuando Auth no se pudo leer. */
export const MOTIVO_SIN_AUTH =
  'No se pudo leer la lista de roles de Auth central. Ingrese el id manualmente o pida a soporte que revise la conexión.';

/** Lo que dura la lista en memoria. */
export const VIGENCIA_CACHE_MS = 60_000;

/** Auth responde enseguida o no responde. */
const ESPERA_MAXIMA_MS = 8_000;

@Injectable()
export class RolesAuthCentralClient {
  private readonly logger = new Logger(RolesAuthCentralClient.name);
  private cache: { roles: RolDeAuth[]; hasta: number } | null = null;

  /** Todos los roles de Auth, de todos los subsistemas. */
  async listar(
    tokenAuth: string | null | undefined,
    actualizar = false,
  ): Promise<LecturaAuth<RolDeAuth[]>> {
    if (!actualizar && this.cache && this.cache.hasta > Date.now()) {
      return { disponible: true, datos: this.cache.roles };
    }
    const lectura = await this.pedir(tokenAuth);
    if (lectura.disponible) {
      this.cache = {
        roles: lectura.datos,
        hasta: Date.now() + VIGENCIA_CACHE_MS,
      };
    }
    return lectura;
  }

  /** Un rol por su id, de cualquier subsistema: para decir «es de otro módulo». */
  async buscar(
    tokenAuth: string | null | undefined,
    id: number,
  ): Promise<LecturaAuth<RolDeAuth | null>> {
    const lectura = await this.listar(tokenAuth);
    if (!lectura.disponible) return lectura;
    return {
      disponible: true,
      datos: lectura.datos.find((rol) => rol.id === id) ?? null,
    };
  }

  private async pedir(
    tokenAuth: string | null | undefined,
  ): Promise<LecturaAuth<RolDeAuth[]>> {
    const base = appConfig.sesion.urlApiAuth;
    if (!base) return this.fallo('AUTH_API_URL no está configurada.');
    if (!tokenAuth) {
      return this.fallo(
        'la sesión no lleva token de Auth (se abrió antes del canje).',
      );
    }

    let respuesta: Response;
    try {
      respuesta = await fetch(`${base}/roles/bySubsystem`, {
        method: 'GET',
        headers: {
          Accept: 'application/json',
          Authorization: tokenAuth.startsWith('Bearer ')
            ? tokenAuth
            : `Bearer ${tokenAuth}`,
        },
        signal: AbortSignal.timeout(ESPERA_MAXIMA_MS),
      });
    } catch (error: unknown) {
      return this.fallo(
        `no respondió: ${error instanceof Error ? error.message : String(error)}`,
      );
    }

    if (!respuesta.ok) {
      // Auth rechaza con 500 y el motivo en el cuerpo («Token incorrecto o expirado»).
      const cuerpo = await respuesta.text().catch(() => '');
      return this.fallo(
        `respondió ${respuesta.status}${cuerpo ? `: ${cuerpo.slice(0, 200)}` : '.'}`,
      );
    }

    let cuerpo: unknown;
    try {
      cuerpo = await respuesta.json();
    } catch {
      return this.fallo('la respuesta no es JSON.');
    }
    const roles = aRoles(cuerpo);
    if (!roles) return this.fallo('la respuesta no tiene la forma esperada.');
    return { disponible: true, datos: roles };
  }

  private fallo(detalle: string): LecturaAuth<never> {
    this.logger.warn(
      `No se pudieron leer los roles de Auth central: ${detalle}`,
    );
    return { disponible: false, motivo: MOTIVO_SIN_AUTH };
  }
}

/** `[{ subsystemId, roles: [{ id, name }] }]` → roles planos; `null` si la forma no es esa. */
function aRoles(cuerpo: unknown): RolDeAuth[] | null {
  if (!Array.isArray(cuerpo)) return null;
  const roles: RolDeAuth[] = [];
  for (const subsistema of cuerpo as unknown[]) {
    const { subsystemId, roles: suyos } = (subsistema ?? {}) as {
      subsystemId?: unknown;
      roles?: unknown;
    };
    if (typeof subsystemId !== 'number' || !Array.isArray(suyos)) return null;
    for (const rol of suyos as unknown[]) {
      const { id, name } = (rol ?? {}) as { id?: unknown; name?: unknown };
      if (typeof id !== 'number' || typeof name !== 'string') return null;
      roles.push({ id, nombre: name, subsistemaId: subsystemId });
    }
  }
  return roles;
}
