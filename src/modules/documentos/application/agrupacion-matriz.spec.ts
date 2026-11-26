/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Matriz consolidada
 * Archivo: agrupacion-matriz.spec.ts
 * Responsabilidad: Fijar qué filas forman un operativo: patrulla, registro por zonas y copias del 8.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-12
 *
 * Es la regla que la pantalla aplicaba en `TablaMatriz.tsx` hasta el 2026-11-12; estos casos son
 * los de su prueba (`matriz.spec.tsx`), traídos al servidor junto con la regla.
 */

import {
  bloquesDeFilas,
  compactarIdentificadores,
  filasEnOrden,
  tieneAlertaLogistica,
} from './agrupacion-matriz';
import type { FilaMatriz } from './filas-matriz';

const persona = (funcionarioId: number) => ({
  funcionarioId,
  nombre: `PERSONA ${funcionarioId}`,
  telefono: null,
  cargo: null,
  esResponsable: false,
  horaInicio: '08:00',
  horaFin: '16:00',
});

const fila = (id: number, parcial: Partial<FilaMatriz> = {}): FilaMatriz =>
  ({
    id,
    identificador: `IG-00${id}-13-NOV-2026`,
    grupoRegistro: `registro-${id}`,
    esLote: false,
    esZonaPrincipal: null,
    esAdicional: false,
    origen: null,
    horario: '08H00 A 16H00',
    personal: [persona(id)],
    zonales: ['DMQ'],
    puntoEncuentro: 'AMC Matriz',
    tipoControl: 'ALERTAS ECU 911',
    instituciones: ['AMC'],
    conductor: null,
    placa: null,
    observaciones: [],
    notas: [],
    estadoTransporte: 'PENDIENTE',
    estadoVisible: 'PENDIENTE',
    tipoTransporte: 'COMPLETO',
    esNocturno: false,
    alertas: [],
    ...parcial,
  }) as FilaMatriz;

describe('bloquesDeFilas', () => {
  it('la patrulla (mismo registro) es un bloque aunque lleguen intercaladas', () => {
    const bloques = bloquesDeFilas(
      [
        fila(1, { esLote: true, grupoRegistro: 'p1' }),
        fila(9),
        fila(2, { esLote: true, grupoRegistro: 'p1' }),
      ],
      5,
    );

    expect(bloques.map((b) => b.filas.map((f) => f.id))).toEqual([[1, 2], [9]]);
    expect(bloques[0]).toMatchObject({
      clave: '5-1',
      operativo: 'IG-001 a IG-002',
    });
    expect(bloques[1]).toMatchObject({ clave: '5-2', operativo: 'IG-009' });
  });

  it('dos patrullas con otro conductor quedan aparte, aunque compartan registro', () => {
    const bloques = bloquesDeFilas(
      [
        fila(1, { esLote: true, grupoRegistro: 'p1', conductor: 'A' }),
        fila(2, { esLote: true, grupoRegistro: 'p1', conductor: 'B' }),
      ],
      5,
    );
    expect(bloques).toHaveLength(2);
  });

  it('el registro por zonas es UN bloque aunque cambien zonal y punto', () => {
    const bloques = bloquesDeFilas(
      [
        fila(1, { esLote: true, grupoRegistro: 'z', esZonaPrincipal: true }),
        fila(2, {
          esLote: true,
          grupoRegistro: 'z',
          esZonaPrincipal: false,
          zonales: ['Calderón'],
          puntoEncuentro: 'Otro',
        }),
      ],
      8,
    );
    expect(bloques).toHaveLength(1);
  });

  it('las copias del 8 (una persona, todo igual) se juntan; con dos personas, no', () => {
    const copias = bloquesDeFilas(
      [
        fila(1, { personal: [persona(7)] }),
        fila(2, { personal: [persona(7)] }),
      ],
      8,
    );
    expect(copias).toHaveLength(1);

    const dos = bloquesDeFilas(
      [
        fila(1, { personal: [persona(7), persona(8)] }),
        fila(2, { personal: [persona(7), persona(8)] }),
      ],
      1,
    );
    expect(dos).toHaveLength(2);
  });

  it('dos bloques que compactan igual se desambiguan, para contarse como dos', () => {
    const bloques = bloquesDeFilas(
      [
        fila(1, {
          identificador: 'SIN-PATRON',
          personal: [persona(1), persona(2)],
        }),
        fila(2, {
          identificador: 'SIN-PATRON',
          personal: [persona(1), persona(2)],
        }),
      ],
      1,
    );
    expect(bloques.map((b) => b.operativo)).toEqual([
      'SIN-PATRON',
      'SIN-PATRON (2)',
    ]);
  });
});

describe('compactarIdentificadores', () => {
  it('rangos por prefijo, sueltos y prefijos distintos', () => {
    expect(
      compactarIdentificadores([
        'IG-003-X',
        'IG-001-X',
        'IG-002-X',
        'IG-007-X',
        'IT-001-X',
      ]),
    ).toBe('IG-001 a IG-003, IG-007 · IT-001');
  });
});

describe('tieneAlertaLogistica', () => {
  it('solo conductor o placa cuentan; personal no', () => {
    const conAlerta = (campo: string) =>
      bloquesDeFilas(
        [
          fila(1, {
            alertas: [
              { codigo: 'X', campo, mensaje: '', critica: false },
            ] as never,
          }),
        ],
        1,
      )[0];

    expect(tieneAlertaLogistica(conAlerta('conductor'))).toBe(true);
    expect(tieneAlertaLogistica(conAlerta('placa'))).toBe(true);
    expect(tieneAlertaLogistica(conAlerta('personal'))).toBe(false);
  });
});

describe('filasEnOrden', () => {
  it('en la patrulla, los códigos de cada persona seguidos y en orden natural', () => {
    const [bloque] = bloquesDeFilas(
      [
        fila(10, { esLote: true, grupoRegistro: 'p', personal: [persona(1)] }),
        fila(2, { esLote: true, grupoRegistro: 'p', personal: [persona(2)] }),
        fila(3, { esLote: true, grupoRegistro: 'p', personal: [persona(1)] }),
      ],
      5,
    );

    expect(filasEnOrden(bloque).map((f) => f.id)).toEqual([3, 10, 2]);
  });
});
