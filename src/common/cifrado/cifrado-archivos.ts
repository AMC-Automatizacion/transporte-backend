/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Compartido · cifrado de archivos
 * Archivo: cifrado-archivos.ts
 * Responsabilidad: Cifrar y descifrar en memoria un archivo pequeño (una orden firmada) con la clave
 *                  de archivos del servidor.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-10
 *
 * MISMO FORMATO Y MISMA CLAVE QUE LOS REPORTES (`almacen-reportes.ts`): «SGR1» (4 bytes) · vector
 * inicial (12) · texto cifrado · etiqueta GCM (16), AES-256-GCM con `REPORTES_CLAVE_CIFRADO`. Un
 * archivo alterado falla al descifrar en lugar de entregar basura. Los reportes van por stream (son
 * grandes); una orden firmada pesa unas decenas de KB y va entera en memoria.
 */

import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

import { appConfig } from '../../config/app.config';
import { ApplicationError } from '../errors/application.error';

const MAGIA = Buffer.from('SGR1');
const LARGO_IV = 12;
const LARGO_ETIQUETA = 16;

/** El servidor no tiene la clave de cifrado: no puede guardar ni entregar archivos firmados. */
export class ArchivosSinCifradoError extends ApplicationError {
  constructor() {
    super(
      'El servidor no tiene configurada la clave de cifrado de archivos. Avise al administrador del sistema.',
      503,
      'ARCHIVOS_SIN_CIFRADO',
    );
    this.name = 'ArchivosSinCifradoError';
  }
}

/** ¿Hay una clave válida (32 bytes en hexadecimal)? */
export const hayClaveDeArchivos = (): boolean =>
  /^[0-9a-f]{64}$/i.test(appConfig.reportes.claveCifrado);

const clave = (): Buffer => {
  if (!hayClaveDeArchivos()) throw new ArchivosSinCifradoError();
  return Buffer.from(appConfig.reportes.claveCifrado, 'hex');
};

export function cifrarArchivo(contenido: Buffer): Buffer {
  const iv = randomBytes(LARGO_IV);
  const cifra = createCipheriv('aes-256-gcm', clave(), iv);
  const cuerpo = Buffer.concat([cifra.update(contenido), cifra.final()]);
  return Buffer.concat([MAGIA, iv, cuerpo, cifra.getAuthTag()]);
}

export function descifrarArchivo(cifrado: Buffer): Buffer {
  if (
    cifrado.length < MAGIA.length + LARGO_IV + LARGO_ETIQUETA ||
    !cifrado.subarray(0, MAGIA.length).equals(MAGIA)
  ) {
    throw new Error('El archivo no tiene el formato cifrado esperado.');
  }
  const iv = cifrado.subarray(MAGIA.length, MAGIA.length + LARGO_IV);
  const etiqueta = cifrado.subarray(cifrado.length - LARGO_ETIQUETA);
  const cuerpo = cifrado.subarray(
    MAGIA.length + LARGO_IV,
    cifrado.length - LARGO_ETIQUETA,
  );
  const descifra = createDecipheriv('aes-256-gcm', clave(), iv);
  descifra.setAuthTag(etiqueta);
  return Buffer.concat([descifra.update(cuerpo), descifra.final()]);
}
