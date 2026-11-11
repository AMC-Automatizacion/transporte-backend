/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Reportes
 * Archivo: reporte-personal.spec.ts
 * Responsabilidad: Fijar la carga del reporte de personal: promedio semanal, un registro cuenta 1 y
 *                  las horas son la unión de las ventanas.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-09
 */

import type { RegistroDelReporte } from './reporte-operativos';
import {
  componerReportePersonal,
  minutosDeLaUnion,
  semanasDelPeriodo,
  type FichaDelReporte,
} from './reporte-personal';

const registro = (
  personas: number[],
  operativoIds: number[],
): RegistroDelReporte => ({
  fecha: '2026-11-10',
  formularioId: 1,
  departamento: 'DMIP_INSPECCIONES',
  codigos: operativoIds.length,
  adicional: false,
  pideVehiculo: true,
  propiosMedios: false,
  tipoTransporte: 'COMPLETO',
  asignado: false,
  personas: new Set(personas),
  operativoIds,
});

const ficha = (id: number, enMaestro = true): FichaDelReporte => ({
  id,
  nombre: `PERSONA ${id}`,
  cargo: 'Inspector',
  area: 'GENERAL',
  enMaestro,
});

const UMBRALES = { media: 2, alta: 3 };

describe('reporte de personal', () => {
  it('la unión de ventanas no cuenta dos veces la misma hora, y cruza la medianoche', () => {
    expect(
      minutosDeLaUnion([
        { horaInicio: '08:00', horaFin: '16:00' },
        { horaInicio: '08:00', horaFin: '16:00' },
        { horaInicio: '15:00', horaFin: '17:00' },
      ]),
    ).toBe(9 * 60);
    expect(minutosDeLaUnion([{ horaInicio: '22:00', horaFin: '02:00' }])).toBe(
      240,
    );
  });

  it('un periodo corto cuenta como una semana: «Hoy» no multiplica por siete', () => {
    expect(semanasDelPeriodo(1)).toBe(1);
    expect(semanasDelPeriodo(28)).toBe(4);
  });

  it('el registro por zonas suma 1 operativo y sus horas una vez', () => {
    const reporte = componerReportePersonal({
      registros: [registro([1], [10, 11, 12])],
      registrosAnteriores: [],
      ventanas: [10, 11, 12].map((operativoId) => ({
        operativoId,
        funcionarioId: 1,
        horaInicio: '08:00',
        horaFin: '16:00',
      })),
      fichas: [ficha(1)],
      dias: 7,
      umbrales: UMBRALES,
    });
    expect(reporte.porPersona[0]).toMatchObject({
      operativos: 1,
      horas: 8,
      nivelCarga: 'BAJA',
    });
  });

  it('la carga compara el promedio SEMANAL: 6 operativos en 2 semanas es Alta, en 4 es Baja', () => {
    const seis = Array.from({ length: 6 }, (_, i) => registro([1], [i + 1]));
    const base = {
      registros: seis,
      registrosAnteriores: [],
      ventanas: [],
      fichas: [ficha(1)],
      umbrales: UMBRALES,
    };
    expect(
      componerReportePersonal({ ...base, dias: 14 }).porPersona[0].nivelCarga,
    ).toBe('ALTA');
    expect(
      componerReportePersonal({ ...base, dias: 28 }).porPersona[0].nivelCarga,
    ).toBe('BAJA');
  });

  it('indicadores: con operativos / en el maestro, sin operativos, y quien ya no está en el maestro', () => {
    const reporte = componerReportePersonal({
      registros: [registro([1, 2], [1]), registro([1, 9], [2])],
      registrosAnteriores: [registro([1], [3])],
      ventanas: [],
      fichas: [ficha(1), ficha(2), ficha(3), ficha(9, false)],
      dias: 7,
      umbrales: UMBRALES,
    });
    expect(reporte.indicadores.conOperativos).toEqual({
      valor: 3,
      anterior: 1,
    });
    expect(reporte.indicadores.enMaestro.valor).toBe(3);
    expect(reporte.indicadores.sinOperativos.valor).toBe(1);
    expect(reporte.indicadores.promedioPorPersona.valor).toBe(1.3);
    // La 9 no está en el maestro, pero tuvo operativos: sale en la tabla.
    expect(reporte.porPersona.map((p) => p.id)).toEqual([1, 2, 9, 3]);
  });

  it('no expone cédula, teléfono ni correo', () => {
    const reporte = componerReportePersonal({
      registros: [registro([1], [1])],
      registrosAnteriores: [],
      ventanas: [],
      fichas: [ficha(1)],
      dias: 7,
      umbrales: UMBRALES,
    });
    expect(Object.keys(reporte.porPersona[0]).sort()).toEqual(
      [
        'area',
        'cargo',
        'horas',
        'id',
        'nivelCarga',
        'nombre',
        'operativos',
        'promedioSemanal',
      ].sort(),
    );
  });
});
