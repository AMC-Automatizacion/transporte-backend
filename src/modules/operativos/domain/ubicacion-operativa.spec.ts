/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Objetos de valor del dominio
 * Archivo: ubicacion-operativa.spec.ts
 * Responsabilidad: Verificar las zonales y la dualidad catálogo/captura libre.
 * Desarrollador: Steven Matute
 * Fecha: 2026-08-05
 */

import { ValidacionError } from '../../../common/errors/errores-dominio';
import { UbicacionOperativa } from './ubicacion-operativa';

describe('UbicacionOperativa · punto del catálogo', () => {
  it('se construye con una zonal y un punto', () => {
    const ubicacion = UbicacionOperativa.enPuntoDelCatalogo([7], 42);

    expect(ubicacion.puntoId).toBe(42);
    expect(ubicacion.puntoLibre).toBeNull();
    expect(ubicacion.origenDelPunto).toBe('CATALOGO');
  });

  it('RN-19 · admite varias zonales cuando la jornada se reparte', () => {
    const ubicacion = UbicacionOperativa.enPuntoDelCatalogo([7, 3], 42);

    expect(ubicacion.abarcaVariasZonales).toBe(true);
    expect(ubicacion.incluyeZonal(3)).toBe(true);
    expect(ubicacion.incluyeZonal(9)).toBe(false);
  });

  it('caso 13 del plan · sin ninguna zonal se rechaza', () => {
    expect(() => UbicacionOperativa.enPuntoDelCatalogo([], 42)).toThrow(
      ValidacionError,
    );
  });

  it('rechaza un identificador de zonal que no puede existir', () => {
    expect(() => UbicacionOperativa.enPuntoDelCatalogo([0], 42)).toThrow(
      ValidacionError,
    );
    expect(() => UbicacionOperativa.enPuntoDelCatalogo([-1], 42)).toThrow(
      ValidacionError,
    );
  });

  it('rechaza un punto que no puede existir', () => {
    expect(() => UbicacionOperativa.enPuntoDelCatalogo([7], 0)).toThrow(
      ValidacionError,
    );
  });
});

describe('UbicacionOperativa · captura libre (RN-20)', () => {
  it('se construye con el texto del punto adicional', () => {
    const ubicacion = UbicacionOperativa.enPuntoLibre(
      [7],
      '  Redondel del Ciclista  ',
    );

    expect(ubicacion.puntoId).toBeNull();
    expect(ubicacion.puntoLibre).toBe('Redondel del Ciclista');
    expect(ubicacion.origenDelPunto).toBe('CAPTURA_LIBRE');
  });

  it('rechaza el texto vacío: elegir ADICIONALES obliga a escribir cuál', () => {
    expect(() => UbicacionOperativa.enPuntoLibre([7], '   ')).toThrow(
      ValidacionError,
    );
  });
});

describe('UbicacionOperativa · construcción desde datos sueltos', () => {
  it('caso 12 del plan · con punto de catálogo y punto libre a la vez se rechaza', () => {
    expect(() =>
      UbicacionOperativa.de({
        zonalIds: [7],
        puntoId: 42,
        puntoLibre: 'Otro sitio',
      }),
    ).toThrow(ValidacionError);
  });

  it('sin ninguno de los dos también se rechaza: lo exige ck_operativo_punto', () => {
    expect(() => UbicacionOperativa.de({ zonalIds: [7] })).toThrow(
      ValidacionError,
    );
    expect(() =>
      UbicacionOperativa.de({ zonalIds: [7], puntoId: null, puntoLibre: '  ' }),
    ).toThrow(ValidacionError);
  });

  it('resuelve al catálogo cuando llega el identificador', () => {
    const ubicacion = UbicacionOperativa.de({ zonalIds: [7], puntoId: 42 });
    expect(ubicacion.origenDelPunto).toBe('CATALOGO');
  });

  it('resuelve a captura libre cuando llega el texto', () => {
    const ubicacion = UbicacionOperativa.de({
      zonalIds: [7],
      puntoLibre: 'Redondel del Ciclista',
    });
    expect(ubicacion.origenDelPunto).toBe('CAPTURA_LIBRE');
  });

  it('el mensaje del rechazo dice qué hacer', () => {
    try {
      UbicacionOperativa.de({ zonalIds: [7], puntoId: 42, puntoLibre: 'X' });
      fail('debió rechazarlo');
    } catch (error) {
      expect((error as ValidacionError).message).toContain('no las dos cosas');
    }
  });
});

describe('UbicacionOperativa · comportamiento de objeto de valor', () => {
  it('las zonales repetidas se colapsan y quedan ordenadas', () => {
    const ubicacion = UbicacionOperativa.enPuntoDelCatalogo([7, 3, 7], 42);
    expect(ubicacion.zonalIds).toEqual([3, 7]);
  });

  it('el orden en que se indicaron las zonales no cambia la identidad', () => {
    const uno = UbicacionOperativa.enPuntoDelCatalogo([3, 7], 42);
    const otro = UbicacionOperativa.enPuntoDelCatalogo([7, 3], 42);

    expect(uno.equivaleA(otro)).toBe(true);
  });

  it('distingue dos ubicaciones con puntos distintos', () => {
    const uno = UbicacionOperativa.enPuntoDelCatalogo([7], 42);
    const otro = UbicacionOperativa.enPuntoDelCatalogo([7], 43);

    expect(uno.equivaleA(otro)).toBe(false);
  });
});
