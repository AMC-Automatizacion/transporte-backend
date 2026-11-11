/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Compartido · cifrado de archivos
 * Archivo: cifrado-archivos.spec.ts
 * Responsabilidad: Fijar que un archivo cifrado vuelve igual, que no se lee en claro y que uno
 *                  alterado o sin clave no se entrega.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-10
 */

import { appConfig } from '../../config/app.config';
import {
  ArchivosSinCifradoError,
  cifrarArchivo,
  descifrarArchivo,
} from './cifrado-archivos';

describe('cifrado de archivos', () => {
  const claveOriginal = appConfig.reportes.claveCifrado;
  const PDF = Buffer.from('%PDF-1.7 orden firmada de JOSE PRUEBA');

  beforeEach(() => {
    appConfig.reportes.claveCifrado = 'ab'.repeat(32);
  });

  afterEach(() => {
    appConfig.reportes.claveCifrado = claveOriginal;
  });

  it('cifra y descifra el mismo contenido, sin dejarlo legible', () => {
    const cifrado = cifrarArchivo(PDF);
    expect(cifrado.subarray(0, 4).toString()).toBe('SGR1');
    expect(cifrado.includes(Buffer.from('JOSE PRUEBA'))).toBe(false);
    expect(descifrarArchivo(cifrado).equals(PDF)).toBe(true);
  });

  it('dos cifrados del mismo archivo son distintos (vector inicial aleatorio)', () => {
    expect(cifrarArchivo(PDF).equals(cifrarArchivo(PDF))).toBe(false);
  });

  it('un archivo alterado no se descifra', () => {
    const cifrado = cifrarArchivo(PDF);
    cifrado[cifrado.length - 20] ^= 0xff;
    expect(() => descifrarArchivo(cifrado)).toThrow();
  });

  it('sin clave válida responde 503 en lugar de guardar en claro', () => {
    appConfig.reportes.claveCifrado = '';
    expect(() => cifrarArchivo(PDF)).toThrow(ArchivosSinCifradoError);
  });
});
