/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Transporte DAF · insumo de la orden de movilización
 * Archivo: hoja-ruta.spec.ts
 * Responsabilidad: Fijar que un registro agrupado va en UNA fila de la hoja de ruta, con su personal.
 * Fecha: 2026-11-04
 */

import type { TableCell } from 'pdfmake/interfaces';

import { definicionHojaRuta } from '../optimizacion-transporte.service';
import { ordenarHojaRuta, type TramoDeRuta } from './hoja-ruta';

const tramo = (datos: Partial<TramoDeRuta> & { id: number }): TramoDeRuta => ({
  tipo: 'COMPLETO',
  horaInicio: '08:00',
  horaFin: '16:30',
  identificador: null,
  descripcion: null,
  conductor: 'ESCALERAS KEVIN',
  origen: 'Eugenio Espejo',
  destino: 'Eugenio Espejo',
  personal: 2,
  ...datos,
});

describe('hoja de ruta · registro agrupado (2026-11-04)', () => {
  it('el registro va UNA vez por tipo y hora aunque queden tramos heredados', () => {
    const filas = ordenarHojaRuta(
      [
        tramo({
          id: 1,
          identificador: 'IGECU-001 · ITECU-001',
          grupoRegistro: 'g',
        }),
        tramo({
          id: 2,
          identificador: 'IGECU-001 · ITECU-001',
          grupoRegistro: 'g',
        }),
        tramo({
          id: 3,
          identificador: 'OCECU-001',
          horaInicio: '17:00',
          horaFin: '18:00',
        }),
      ],
      '05:00',
    );
    expect(filas.map((f) => [f.orden, f.identificador, f.personal])).toEqual([
      [1, 'IGECU-001 · ITECU-001', 2],
      [2, 'OCECU-001', 2],
    ]);
  });

  it('el PDF lleva «Personal» entre Tipo y Operativo; las tareas, «—»', () => {
    const filas = ordenarHojaRuta(
      [
        tramo({
          id: 1,
          identificador: 'IGECU-001 · ITECU-001',
          grupoRegistro: 'g',
          personal: 3,
        }),
        tramo({
          id: 2,
          tipo: 'TAREA',
          descripcion: 'Combustible',
          personal: 0,
          horaInicio: '17:00',
          horaFin: '17:30',
        }),
      ],
      '05:00',
    );
    const definicion = definicionHojaRuta({
      fecha: '2026-11-05',
      vehiculo: { id: 1, placa: 'PMA-7895', tipo: null },
      conductores: ['ESCALERAS KEVIN'],
      tramos: filas,
      guardaFinal: null,
      leyenda: '',
    });
    const tabla = (
      definicion.content as { table?: { body: TableCell[][] } }[]
    ).find((bloque) => bloque.table)?.table?.body as TableCell[][];
    expect((tabla[0][3] as { text: string }).text).toBe('Personal');
    expect(tabla[1].slice(2, 5)).toEqual([
      'Completo',
      '3',
      'IGECU-001 · ITECU-001',
    ]);
    expect(tabla[2][3]).toBe('—');
  });
});
