/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Órdenes de servicio · firma en lote
 * Archivo: clave-p12.spec.ts
 * Responsabilidad: Fijar que la clave del `.p12` se verifica en memoria antes de firmar.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-23
 *
 * `fixtures/firma-prueba.p12` es un certificado AUTOFIRMADO de prueba («Firma de prueba SIGOC»,
 * clave «secreta»), sin valor fuera de esta prueba.
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { verificarClaveP12 } from './clave-p12';

const P12 = readFileSync(join(__dirname, 'fixtures', 'firma-prueba.p12'));

describe('verificarClaveP12', () => {
  it('la clave correcta abre el .p12', () => {
    expect(verificarClaveP12(P12, 'secreta')).toBe('CORRECTA');
  });

  it('una clave que no corresponde es INCORRECTA', () => {
    expect(verificarClaveP12(P12, 'mala')).toBe('INCORRECTA');
  });

  it('lo que no se puede abrir por otra causa no se da por incorrecto', () => {
    expect(verificarClaveP12(Buffer.from('no es un p12'), 'secreta')).toBe(
      'NO_VERIFICABLE',
    );
  });
});
