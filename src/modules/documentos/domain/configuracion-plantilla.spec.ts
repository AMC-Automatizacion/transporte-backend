/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Órdenes de servicio · plantilla configurable
 * Archivo: configuracion-plantilla.spec.ts
 * Responsabilidad: Fijar los valores por omisión (el PDF de antes), la validación del guardado y los
 *                  anchos de las columnas del Apartado Cuarto.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-11
 */

import {
  COLUMNAS_APARTADO4,
  CONFIGURACION_POR_DEFECTO,
  aConfiguracion,
  anchosDeColumnas,
  conLetraDensa,
  errorDeConfiguracion,
} from './configuracion-plantilla';

const suma = (numeros: number[]): number =>
  Math.round(numeros.reduce((a, b) => a + b, 0) * 100) / 100;

describe('aConfiguracion', () => {
  it('sin configuración guardada reproduce el PDF de antes y se marca legada', () => {
    expect(aConfiguracion(null)).toEqual({
      ...CONFIGURACION_POR_DEFECTO,
      legada: true,
    });
    expect(CONFIGURACION_POR_DEFECTO).toEqual({
      mostrarEncabezado: true,
      mostrarTablaControl: true,
      columnasApartado4: [
        'fecha',
        'zonal',
        'funcionario',
        'telefono',
        'institucion',
      ],
      idsTablaInferior: true,
    });
  });

  it('pone las columnas en el orden fijo, sin repetir ni desconocidas', () => {
    expect(
      aConfiguracion({
        mostrarEncabezado: false,
        mostrarTablaControl: false,
        columnasApartado4: ['institucion', 'ids', 'zonal', 'ids', 'otra'],
        idsTablaInferior: false,
      }),
    ).toEqual({
      mostrarEncabezado: false,
      mostrarTablaControl: false,
      columnasApartado4: ['ids', 'zonal', 'institucion'],
      idsTablaInferior: false,
    });
  });

  it('sin columnas válidas vuelve a las de omisión (nunca una tabla vacía)', () => {
    expect(aConfiguracion({ columnasApartado4: [] }).columnasApartado4).toEqual(
      CONFIGURACION_POR_DEFECTO.columnasApartado4,
    );
  });
});

describe('errorDeConfiguracion', () => {
  const valida = {
    mostrarEncabezado: true,
    mostrarTablaControl: false,
    columnasApartado4: ['fecha'],
    idsTablaInferior: true,
  };

  it('una columna basta', () => {
    expect(errorDeConfiguracion(valida)).toBeNull();
  });

  it.each<[string, Record<string, unknown>, string]>([
    ['ninguna columna', { columnasApartado4: [] }, 'al menos una columna'],
    [
      'una columna inexistente',
      { columnasApartado4: ['fecha', 'clima'] },
      '"clima" no existe',
    ],
    ['una repetida', { columnasApartado4: ['fecha', 'fecha'] }, 'repetida'],
    [
      'un interruptor que no es booleano',
      { mostrarEncabezado: 'sí' },
      'no es válida',
    ],
  ])('rechaza %s', (_, cambio, mensaje) => {
    expect(errorDeConfiguracion({ ...valida, ...cambio })).toContain(mensaje);
  });
});

describe('anchosDeColumnas', () => {
  it('normaliza los anchos relativos al 100 % de las marcadas', () => {
    expect(anchosDeColumnas(['fecha', 'zonal', 'institucion'])).toEqual([
      22.58, 35.48, 41.94,
    ]);
    expect(anchosDeColumnas(['placa'])).toEqual([100]);
  });

  it('suma exactamente 100 en cualquier combinación', () => {
    const todas = [...COLUMNAS_APARTADO4];
    for (let mascara = 1; mascara < 1 << todas.length; mascara += 37) {
      const elegidas = todas.filter((_, i) => mascara & (1 << i));
      expect(suma(anchosDeColumnas(elegidas))).toBe(100);
    }
    expect(suma(anchosDeColumnas(todas))).toBe(100);
  });

  it('con más de 7 columnas la tabla lleva letra reducida', () => {
    const ocho = COLUMNAS_APARTADO4.slice(0, 8);
    expect(conLetraDensa(ocho)).toBe(true);
    expect(conLetraDensa(ocho.slice(0, 7))).toBe(false);
  });
});
