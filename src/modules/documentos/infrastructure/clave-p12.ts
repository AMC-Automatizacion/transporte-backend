/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Órdenes de servicio · firma en lote
 * Archivo: clave-p12.ts
 * Responsabilidad: Saber, antes de firmar la primera orden, si la clave corresponde al `.p12` del
 *   Director.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-23
 *
 * PLAN `docs/PLAN-firmar-ordenes-modal.md` B1 y D2. El `.p12` ya está en memoria (lo trae
 * `abrirSesionDeFirma` de Auth). `tls.createSecureContext` de Node lo abre con la clave sin
 * dependencias nuevas:
 *   · abre → la clave es correcta;
 *   · «mac verify failure» → la clave NO corresponde (OpenSSL comprueba el MAC antes de descifrar,
 *     así que vale también para los `.p12` antiguos);
 *   · cualquier otro error («Unsupported PKCS12 PFX data»: un `.p12` con RC2/3DES que OpenSSL 3 no
 *     abre sin el proveedor heredado) → no se puede verificar aquí y NO se bloquea: la primera firma
 *     contra Auth lo dirá, como antes.
 * Ni la clave ni el `.p12` salen de memoria ni van a la bitácora.
 */

import { createSecureContext } from 'node:tls';

export type ResultadoClaveP12 = 'CORRECTA' | 'INCORRECTA' | 'NO_VERIFICABLE';

/** Lo que dice OpenSSL cuando la clave no corresponde al `.p12`. */
const CLAVE_INCORRECTA = /mac verify (failure|error)/i;

export function verificarClaveP12(
  certificado: Buffer,
  clave: string,
): ResultadoClaveP12 {
  try {
    createSecureContext({ pfx: certificado, passphrase: clave });
    return 'CORRECTA';
  } catch (error) {
    // Sin `instanceof Error`: el error nativo de OpenSSL puede venir de otro contexto (Jest).
    const texto = (error as { message?: unknown } | null)?.message;
    const mensaje = typeof texto === 'string' ? texto : '';
    return CLAVE_INCORRECTA.test(mensaje) ? 'INCORRECTA' : 'NO_VERIFICABLE';
  }
}
