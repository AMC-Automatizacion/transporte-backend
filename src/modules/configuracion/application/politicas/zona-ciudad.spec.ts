/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Zonas de la ciudad
 * Archivo: zona-ciudad.spec.ts
 * Responsabilidad: Fijar el código derivado y cuándo una zona se desactiva o se elimina.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-05
 */

import {
  codigoDeZona,
  MOTIVO_DMQ,
  puedeDesactivarZona,
  puedeEliminarZona,
  type UsoDeZona,
} from './zona-ciudad';

const SIN_USO: UsoDeZona = {
  operativos: 0,
  formularios: 0,
  puntos: 0,
  personal: 0,
  flota: 0,
};

describe('codigoDeZona', () => {
  it('deriva el código sin tildes, en mayúsculas y con guion bajo', () => {
    expect(codigoDeZona('Zonal Calderón', new Set())).toBe('ZONAL_CALDERON');
    expect(codigoDeZona('Matriz', new Set())).toBe('MATRIZ');
  });

  it('agrega un sufijo si el código ya existe', () => {
    expect(codigoDeZona('Matriz', new Set(['MATRIZ']))).toBe('MATRIZ_2');
    expect(codigoDeZona('Matriz', new Set(['MATRIZ', 'MATRIZ_2']))).toBe(
      'MATRIZ_3',
    );
  });

  it('no pasa de 30 caracteres, ni con el sufijo', () => {
    const largo = 'Zona de nombre muy largo que no cabe en el código';
    const base = codigoDeZona(largo, new Set());
    expect(base).toHaveLength(30);
    expect(codigoDeZona(largo, new Set([base]))).toHaveLength(30);
  });

  it('sin letras ni números usa ZONA', () => {
    expect(codigoDeZona('···', new Set())).toBe('ZONA');
  });
});

describe('puedeDesactivarZona', () => {
  it('se desactiva si ningún formulario la ofrece', () => {
    expect(puedeDesactivarZona(false, [])).toEqual({
      permitido: true,
      motivo: null,
    });
  });

  it('se bloquea y nombra los formularios que la tienen activa', () => {
    expect(puedeDesactivarZona(false, ['1', '4']).motivo).toBe(
      'La usan los formularios 1, 4. Desactive primero su zonal en Catálogos del cuadro.',
    );
    expect(puedeDesactivarZona(false, ['8']).motivo).toContain(
      'el formulario 8',
    );
  });

  it('el DMQ no se desactiva', () => {
    expect(puedeDesactivarZona(true, [])).toEqual({
      permitido: false,
      motivo: MOTIVO_DMQ,
    });
  });
});

describe('puedeEliminarZona', () => {
  it('se elimina solo sin ningún uso', () => {
    expect(puedeEliminarZona(false, SIN_USO).permitido).toBe(true);
  });

  it.each([
    ['operativos', 'Ya se usó en operativos'],
    ['formularios', 'Tiene zonales en formularios'],
    ['puntos', 'Tiene puntos de encuentro'],
    ['personal', 'fichas de personal'],
    ['flota', 'garajes o talleres'],
  ] as const)('con uso en %s, no', (campo, motivo) => {
    const veredicto = puedeEliminarZona(false, { ...SIN_USO, [campo]: 1 });
    expect(veredicto.permitido).toBe(false);
    expect(veredicto.motivo).toContain(motivo);
  });

  it('los operativos pesan más que los demás usos', () => {
    expect(
      puedeEliminarZona(false, { ...SIN_USO, operativos: 2, puntos: 3 }).motivo,
    ).toContain('operativos');
  });

  it('el DMQ no se elimina', () => {
    expect(puedeEliminarZona(true, SIN_USO).motivo).toBe(MOTIVO_DMQ);
  });
});
