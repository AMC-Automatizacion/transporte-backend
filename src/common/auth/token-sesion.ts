/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Identidad y acceso
 * Archivo: token-sesion.ts
 * Responsabilidad: Firmar y verificar el token de sesión propio, y verificar el de Auth central.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-08-17
 *
 * FUNCIONES SUELTAS Y NO UN SERVICIO INYECTABLE, a propósito. Las consume el
 * `IdentidadGuard` —que vive en `common/auth`— y el servicio de sesión —que vive en
 * `modules/identidad`—. Un proveedor de Nest obligaría a que `common/auth` dependiera
 * del submódulo o al revés, y las dos direcciones son peores que ninguna. Aquí no hay
 * estado ni dependencias: solo dos claves leídas de la configuración.
 *
 * DOS CLAVES DISTINTAS, y la distinción es el fondo del patrón de cookie:
 *
 *   - `secretoAuth`   verifica lo que FIRMÓ Auth central. Se usa UNA sola vez, en el
 *                     canje del código, y nunca más.
 *   - `secretoPropio` firma y verifica lo que emite ESTE módulo. Es lo que viaja en la
 *                     cookie y lo que se comprueba en cada petición.
 *
 * El token de Auth no se guarda en ninguna parte: se verifica, se traduce a identidad
 * local y se descarta. Ver docs/PLAN_INTEGRACION_AUTH.md §6.1.
 */

import { Logger } from '@nestjs/common';
import jwt, { type JwtPayload } from 'jsonwebtoken';
import type { RolDepartamental } from '@prisma/client';

import { appConfig } from '../../config/app.config';

/** Algoritmo de firma. Auth central firma en HS256; comprobado contra el servidor real. */
const ALGORITMO = 'HS256';

/** Registro propio: estas funciones no son un proveedor y no reciben el del módulo. */
const registro = new Logger('TokenSesion');

/** Contenido del token que emite este módulo y viaja en la cookie de sesión. */
export interface ContenidoSesion {
  usuarioId: number;
  rol: RolDepartamental;
  nombre: string;
  /** Enlace con la ficha de personal. Nulo en los perfiles que no salen a operativos. */
  funcionarioId: number | null;
  /** Usuario de Auth central que originó la sesión. Solo para la traza. */
  usuarioAuth: string;
}

/**
 * Reclamaciones del token que emite Auth central.
 *
 * Copiadas del código, no supuestas: `auth.service.ts:65` firma
 * `{ userId, cedula, tokenType, sessionId, subsystemId, roleIds }`.
 * **`username` no está aquí**: llega en el cuerpo de la respuesta del canje.
 */
export interface ContenidoAuth {
  userId: number;
  tokenType: string;
  sessionId: string;
  subsystemId: number;
  roleIds: number[];
}

/** El token no es utilizable: firma inválida, vencido o con forma inesperada. */
export class TokenInvalidoError extends Error {
  constructor(motivo: string) {
    super(motivo);
    this.name = 'TokenInvalidoError';
  }
}

/**
 * Exige que la clave esté configurada.
 *
 * Se comprueba al usarla y no al arrancar porque la configuración se evalúa al importar
 * el módulo, y un `throw` ahí dejaría sin ejecutar hasta las pruebas que no tocan la
 * sesión. Aquí el fallo aparece donde se puede entender.
 */
function exigirClave(clave: string, nombreVariable: string): string {
  if (clave.trim() === '') {
    throw new Error(
      `${nombreVariable} no está configurada: la sesión con Auth central no puede operar sin ella.`,
    );
  }
  return clave;
}

/** Firma el token de sesión de este módulo. */
export function firmarSesion(contenido: ContenidoSesion): string {
  const clave = exigirClave(
    appConfig.sesion.secretoPropio,
    'SESSION_JWT_SECRET',
  );

  return jwt.sign({ ...contenido }, clave, {
    algorithm: ALGORITMO,
    expiresIn: appConfig.sesion.vigenciaSegundos,
    issuer: appConfig.sesion.emisor,
    audience: appConfig.sesion.destinatario,
  });
}

/**
 * Verifica el token de sesión de este módulo.
 *
 * `algorithms` se fija explícitamente. Sin esa lista, un token con la cabecera
 * `alg: none` o firmado con otro algoritmo podría aceptarse: es el fallo clásico de las
 * bibliotecas de JWT, y cerrarlo cuesta una línea.
 */
export function verificarSesion(token: string): ContenidoSesion {
  const clave = exigirClave(
    appConfig.sesion.secretoPropio,
    'SESSION_JWT_SECRET',
  );

  // Emisor y destinatario se exigen SOLO en el token propio. El de Auth central no los
  // declara, y pedírselos rechazaría todas sus sesiones.
  const contenido = verificar(token, clave, {
    issuer: appConfig.sesion.emisor,
    audience: appConfig.sesion.destinatario,
  });

  const usuarioId = numero(contenido.usuarioId);
  const rol = texto(contenido.rol);
  const nombre = texto(contenido.nombre);
  const usuarioAuth = texto(contenido.usuarioAuth);

  if (usuarioId === undefined || rol === undefined || nombre === undefined) {
    throw new TokenInvalidoError('El token de sesión no trae la identidad.');
  }

  return {
    usuarioId,
    rol: rol as RolDepartamental,
    nombre,
    funcionarioId: numero(contenido.funcionarioId) ?? null,
    usuarioAuth: usuarioAuth ?? '',
  };
}

/**
 * Verifica el token que devolvió Auth central en el canje.
 *
 * Comprueba, además de la firma y el vencimiento que hace `jwt.verify`:
 *
 *   1. `userId` presente y numérico. **Es lo único obligatorio.**
 *   2. `tokenType === 'session'`, SI el token lo declara. Auth emite también tokens de
 *      tipo `login`, que solo sirven para elegir subsistema y no acreditan una sesión.
 *   3. `subsystemId` coincide con el de este módulo, SI el token lo declara y el
 *      identificador está configurado. Sin esta comprobación, un `redirectCode` emitido
 *      para Timbre o IVs se canjearía contra el Cuadro de Colores.
 *
 * POR QUÉ LOS DOS ÚLTIMOS SON CONDICIONALES, Y NO ES UNA CONCESIÓN GRATUITA.
 *
 * El Auth desplegado en desarrollo —172.20.136.127:10004, comprobado el 2026-08-17—
 * firma tokens de sesión con **solo tres reclamaciones**: `{userId, iat, exp}`. No trae
 * `tokenType`, ni `subsystemId`, ni `sessionId`, ni `roleIds`. El código de
 * `project_auth/auth` 1.6.5 sí las firma, así que **lo desplegado va por detrás del
 * repositorio**.
 *
 * Exigirlas dejaría la integración inservible contra el único Auth que hay hoy. Se
 * aceptan ausentes y **se advierte en el registro cada vez**, para que la carencia sea
 * visible y no se convierta en el estado normal:
 *
 *   - Sin `tokenType`, un token de login es indistinguible de uno de sesión. El riesgo
 *     es acotado, porque para obtener cualquiera de los dos hay que autenticarse antes.
 *   - Sin `subsystemId`, **la comprobación de §4.3 del plan no se puede hacer**: no hay
 *     forma de saber si el código se emitió para este módulo. Eso sí es una carencia
 *     real, y se cierra actualizando el Auth desplegado.
 */
export function verificarTokenDeAuth(token: string): ContenidoAuth {
  const clave = exigirClave(appConfig.sesion.secretoAuth, 'AUTH_JWT_SECRET');
  const contenido = verificar(token, clave);

  const userId = numero(contenido.userId);
  if (userId === undefined) {
    throw new TokenInvalidoError(
      'El token de Auth central no identifica al usuario.',
    );
  }

  const tipo = texto(contenido.tokenType);
  if (tipo === undefined) {
    registro.warn(
      'El token de Auth central no declara `tokenType`: no se puede distinguir una sesión de un token de login.',
    );
  } else if (tipo !== 'session') {
    throw new TokenInvalidoError(
      `Auth central devolvió un token de tipo «${tipo}», no una sesión.`,
    );
  }

  const subsystemId = numero(contenido.subsystemId);
  const esperado = appConfig.sesion.subsistemaIdAuth;
  if (subsystemId === undefined) {
    if (esperado !== 0) {
      registro.warn(
        `El token de Auth central no declara \`subsystemId\`: no se puede comprobar que la sesión sea del subsistema ${esperado}.`,
      );
    }
  } else if (esperado !== 0 && subsystemId !== esperado) {
    throw new TokenInvalidoError(
      `La sesión pertenece al subsistema ${subsystemId} y no al Cuadro de Colores.`,
    );
  }

  return {
    userId,
    tokenType: tipo ?? '',
    sessionId: texto(contenido.sessionId) ?? '',
    subsystemId: subsystemId ?? 0,
    roleIds: enteros(contenido.roleIds),
  };
}

/** Verifica firma y vencimiento, y devuelve el cuerpo siempre como objeto. */
function verificar(
  token: string,
  clave: string,
  opciones: jwt.VerifyOptions = {},
): JwtPayload {
  let contenido: string | JwtPayload;

  try {
    contenido = jwt.verify(token, clave, {
      algorithms: [ALGORITMO],
      ...opciones,
    });
  } catch (error) {
    throw new TokenInvalidoError(
      error instanceof Error ? error.message : 'Token ilegible.',
    );
  }

  if (typeof contenido === 'string') {
    throw new TokenInvalidoError('El token no contiene un cuerpo con datos.');
  }

  return contenido;
}

function numero(valor: unknown): number | undefined {
  return typeof valor === 'number' && Number.isFinite(valor)
    ? valor
    : undefined;
}

function texto(valor: unknown): string | undefined {
  return typeof valor === 'string' && valor !== '' ? valor : undefined;
}

function enteros(valor: unknown): number[] {
  return Array.isArray(valor)
    ? valor.filter((item): item is number => typeof item === 'number')
    : [];
}
