/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Reportes
 * Archivo: reporte-operativos.spec.ts
 * Responsabilidad: Fijar cómo se cuentan los operativos: un registro agrupado es UNO.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-09
 */

import { RolDepartamental as R } from '@prisma/client';

import type { FormularioDelAlcance } from './alcance-reporte';
import {
  componerReporteOperativos,
  type FilaOperativo,
} from './reporte-operativos';

const FORMULARIOS: FormularioDelAlcance[] = [
  {
    id: 2,
    numero: 2,
    codigo: 'PMO',
    nombre: 'PMO',
    departamento: R.DMIP_OPERATIVOS,
  },
  {
    id: 4,
    numero: 4,
    codigo: 'ECU',
    nombre: 'ECU',
    departamento: R.DMIP_OPERATIVOS,
  },
  {
    id: 6,
    numero: 6,
    codigo: 'REACN',
    nombre: 'REACN',
    departamento: R.DMIP_INSPECCIONES,
  },
  {
    id: 8,
    numero: 8,
    codigo: 'INSP',
    nombre: 'INSP',
    departamento: R.DMIP_INSPECCIONES,
  },
];

let siguiente = 1;
const fila = (parcial: Partial<FilaOperativo>): FilaOperativo => ({
  id: siguiente++,
  fecha: '2026-11-10',
  formularioId: 2,
  variosPorPersona: false,
  origenId: null,
  grupoRegistro: `g-${siguiente}`,
  creadoPorRol: R.DMIP_OPERATIVOS,
  estadoTransporte: 'PENDIENTE',
  tipoTransporte: 'COMPLETO',
  personas: [],
  ...parcial,
});

const componer = (
  filas: FilaOperativo[],
  filasAnteriores: FilaOperativo[] = [],
) =>
  componerReporteOperativos({
    filas,
    filasAnteriores,
    fechas: ['2026-11-10', '2026-11-11'],
    formulariosConsultados: FORMULARIOS,
  });

describe('Reporte de operativos', () => {
  it('la patrulla 5/6 (3 códigos, uno aportado por el DMIT) cuenta 1 operativo y 3 códigos', () => {
    const patrulla = {
      formularioId: 6,
      variosPorPersona: true,
      grupoRegistro: 'patrulla',
    };
    const { indicadores, porDia } = componer([
      fila({ ...patrulla, creadoPorRol: R.DMIP_INSPECCIONES, personas: [1] }),
      fila({ ...patrulla, creadoPorRol: R.DMIP_INSPECCIONES, personas: [2] }),
      fila({ ...patrulla, creadoPorRol: R.DMIT_INSTRUCTOR, personas: [3] }),
    ]);

    expect(indicadores.operativos.valor).toBe(1);
    expect(indicadores.codigos.valor).toBe(3);
    expect(indicadores.personas.valor).toBe(3);
    // El dueño es quien registró el código más antiguo, no el DMIT que aportó.
    expect(porDia[0].porDepartamento).toEqual({
      DMIP_OPERATIVOS: 0,
      DMIP_INSPECCIONES: 1,
      DMIT_INSTRUCTOR: 0,
    });
  });

  it('el registro por zonas del 8 (varias zonas, varios códigos) cuenta 1', () => {
    const zonas = {
      formularioId: 8,
      variosPorPersona: true,
      grupoRegistro: 'zonas-8',
    };
    const { indicadores } = componer([
      fila({ ...zonas, personas: [9] }),
      fila({ ...zonas, personas: [9] }),
      fila({ ...zonas, personas: [9] }),
    ]);
    expect(indicadores.operativos.valor).toBe(1);
    expect(indicadores.personas.valor).toBe(1);
  });

  it('un adicional es su propio operativo aunque su formulario agrupe', () => {
    const { indicadores } = componer([
      fila({ formularioId: 8, variosPorPersona: true, grupoRegistro: 'x' }),
      fila({
        formularioId: 8,
        variosPorPersona: true,
        grupoRegistro: 'y',
        origenId: 1,
      }),
    ]);
    expect(indicadores.operativos.valor).toBe(2);
    expect(indicadores.adicionales.valor).toBe(1);
  });

  it('el departamento es el que registró: el 4 cuenta para quien lo cargó', () => {
    const { porDia, porFormulario } = componer([
      fila({ formularioId: 4, creadoPorRol: R.DMIP_OPERATIVOS }),
      fila({ formularioId: 4, creadoPorRol: R.DMIT_INSTRUCTOR }),
    ]);
    expect(porDia[0].porDepartamento.DMIT_INSTRUCTOR).toBe(1);
    expect(porDia[0].porDepartamento.DMIP_OPERATIVOS).toBe(1);
    expect(porFormulario.find((f) => f.numero === 4)?.operativos).toBe(2);
  });

  it('% con transporte: asignados sobre los que piden vehículo; propios medios no cuentan', () => {
    const { indicadores } = componer([
      fila({ estadoTransporte: 'ASIGNADO' }),
      fila({}),
      fila({ tipoTransporte: 'PROPIOS_MEDIOS' }),
      fila({ tipoTransporte: 'OTRA_INSTITUCION' }),
    ]);
    expect(indicadores.conTransportePct.valor).toBe(50);
    expect(
      componer([fila({ tipoTransporte: 'PROPIOS_MEDIOS' })]).indicadores
        .conTransportePct.valor,
    ).toBeNull();
  });

  it('cada indicador trae el valor del periodo anterior', () => {
    const { indicadores } = componer(
      [fila({}), fila({})],
      [fila({ fecha: '2026-11-08' })],
    );
    expect(indicadores.operativos).toEqual({ valor: 2, anterior: 1 });
  });

  it('por día lista también los días sin operativos, con su total', () => {
    const { porDia } = componer([fila({})]);
    expect(porDia.map((d) => [d.fecha, d.total])).toEqual([
      ['2026-11-10', 1],
      ['2026-11-11', 0],
    ]);
  });

  it('con filtro de departamento solo cuentan sus registros y sus formularios', () => {
    const reporte = componerReporteOperativos({
      filas: [
        fila({ formularioId: 2 }),
        fila({ formularioId: 6, creadoPorRol: R.DMIP_INSPECCIONES }),
      ],
      filasAnteriores: [],
      fechas: ['2026-11-10'],
      formulariosConsultados: FORMULARIOS,
      departamento: R.DMIP_INSPECCIONES,
    });
    expect(reporte.indicadores.operativos.valor).toBe(1);
    expect(reporte.porFormulario.map((f) => f.numero)).toEqual([6]);
  });
});
