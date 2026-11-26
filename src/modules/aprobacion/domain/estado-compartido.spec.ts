/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Aprobación de jornada unificada
 * Archivo: estado-compartido.spec.ts
 * Responsabilidad: Probar el cálculo único del estado de un operativo: departamento sin Aprobador,
 *   parcial N de M, en revisión, aprobado, no compartido y el detalle en línea de Excel y PDF.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-19
 */

import type { EstadoAprobacion, RolDepartamental } from '@prisma/client';

import {
  aprobacionCompartida,
  aprobacionDeOperativo,
  aprobacionDePersonaEn,
  contextoDe,
  detalleEnLinea,
  estaCompleto,
  type AsignacionConParte,
} from './estado-compartido';

const OPS: RolDepartamental = 'DMIP_OPERATIVOS';
const ISP: RolDepartamental = 'DMIP_INSPECCIONES';
const DMIT: RolDepartamental = 'DMIT_INSTRUCTOR';
const APROBADA = (hora: string): AsignacionConParte['parte'] => ({
  estado: 'APROBADA',
  fecha: new Date(`2026-11-20T${hora}:00.000Z`),
});

/** Solo Operativos e Instrucción tienen Aprobador; Inspecciones no. */
const contexto = (
  estados: Partial<Record<RolDepartamental, EstadoAprobacion>> = {},
) =>
  contextoDe(
    [OPS, DMIT].map((departamento) => ({
      departamento,
      estado: estados[departamento] ?? 'BORRADOR',
    })),
  );

describe('estado del operativo · departamento sin Aprobador', () => {
  const inecu = (
    escobar: AsignacionConParte['parte'],
  ): AsignacionConParte[] => [
    { departamento: DMIT, parte: escobar },
    { departamento: ISP, parte: null },
    { departamento: ISP, parte: null },
  ];

  it('INECU con Escobar y dos de Inspecciones queda «Aprobado» cuando aprueba Instrucción', () => {
    const estado = aprobacionCompartida(inecu(APROBADA('14:21')), contexto());
    expect(estado).toMatchObject({
      compartido: true,
      aprobados: 1,
      total: 1,
      estado: 'APROBADO',
      texto: 'Aprobado',
      faltan: [],
      noRequieren: ['DMIP · Inspecciones Técnicas y Generales'],
    });
    expect(estado?.detalle.map((d) => d.estado)).toEqual([
      'APROBO',
      'NO_REQUIERE',
    ]);
    expect(estaCompleto(estado)).toBe(true);
  });

  it('sin aprobar, el que no tiene Aprobador no se lista como faltante', () => {
    const estado = aprobacionCompartida(inecu(null), contexto());
    expect(estado).toMatchObject({
      estado: 'PENDIENTE',
      texto: 'Pendiente de aprobación',
      faltan: ['DMIT · Instrucción'],
    });
  });

  it('la persona de Inspecciones «no requiere aprobación»', () => {
    expect(
      aprobacionDePersonaEn({ departamento: ISP, parte: null }, contexto()),
    ).toEqual({ estado: 'NO_REQUIERE', en: null });
    expect(
      aprobacionDePersonaEn({ departamento: DMIT, parte: null }, contexto()),
    ).toEqual({ estado: 'PENDIENTE', en: null });
  });

  it('el detalle en línea lo dice para Excel y PDF', () => {
    const estado = aprobacionCompartida(inecu(null), contexto());
    expect(detalleEnLinea(estado!)).toBe(
      'DMIT · Instrucción: falta · DMIP · Inspecciones Técnicas y Generales: no requiere aprobación',
    );
  });
});

describe('estado del operativo · compartido con dos Aprobadores', () => {
  const ocecu = (
    camila: AsignacionConParte['parte'],
    bolanos: AsignacionConParte['parte'],
  ): AsignacionConParte[] => [
    { departamento: DMIT, parte: camila },
    { departamento: OPS, parte: bolanos },
  ];

  it('parcial 1 de 2 con lo que falta, y aprobado por todos', () => {
    expect(
      aprobacionCompartida(ocecu(null, APROBADA('14:21')), contexto()),
    ).toMatchObject({
      estado: 'PARCIAL',
      texto: 'Aprobación parcial · 1 de 2',
      faltan: ['DMIT · Instrucción'],
    });
    expect(
      aprobacionCompartida(
        ocecu(APROBADA('15:00'), APROBADA('14:21')),
        contexto(),
      ),
    ).toMatchObject({ estado: 'TODOS', texto: 'Aprobado por todos' });
  });

  it('con los dos en revisión, «En revisión»; con uno solo, «Pendiente de aprobación»', () => {
    expect(
      aprobacionCompartida(
        ocecu(null, null),
        contexto({ OPS: 'EN_REVISION', DMIT: 'EN_REVISION' } as never),
      )?.estado,
    ).toBe('PENDIENTE');
    expect(
      aprobacionCompartida(
        ocecu(null, null),
        contexto({
          DMIP_OPERATIVOS: 'EN_REVISION',
          DMIT_INSTRUCTOR: 'EN_REVISION',
        }),
      )?.estado,
    ).toBe('EN_REVISION');
    const uno = aprobacionCompartida(
      ocecu(null, null),
      contexto({ DMIT_INSTRUCTOR: 'EN_REVISION' }),
    );
    expect(uno?.estado).toBe('PENDIENTE');
    expect(uno?.detalle.map((d) => d.estado)).toEqual(['EN_REVISION', 'FALTA']);
  });

  it('sin contexto, todos requieren aprobación (compatibilidad)', () => {
    expect(
      aprobacionCompartida([
        { departamento: DMIT, parte: null },
        { departamento: ISP, parte: APROBADA('10:00') },
      ])?.texto,
    ).toBe('Aprobación parcial · 1 de 2');
  });
});

describe('estado del operativo · de un solo departamento', () => {
  it('manda su parte: aprobado, en revisión o pendiente', () => {
    const solo = (parte: AsignacionConParte['parte']) => [
      { departamento: OPS, parte },
    ];
    expect(
      aprobacionDeOperativo(solo(APROBADA('09:00')), OPS, contexto()),
    ).toMatchObject({ compartido: false, estado: 'APROBADO', detalle: [] });
    expect(
      aprobacionDeOperativo(
        solo(null),
        OPS,
        contexto({ DMIP_OPERATIVOS: 'EN_REVISION' }),
      ).texto,
    ).toBe('En revisión');
    expect(aprobacionDeOperativo(solo(null), OPS, contexto()).texto).toBe(
      'Pendiente de aprobación',
    );
  });

  it('sin personal manda la jornada; sin Aprobador, «No requiere aprobación»', () => {
    expect(
      aprobacionDeOperativo([], OPS, contexto({ DMIP_OPERATIVOS: 'APROBADO' }))
        .estado,
    ).toBe('APROBADO');
    expect(aprobacionDeOperativo([], ISP, contexto())).toMatchObject({
      estado: 'NO_REQUIERE',
      texto: 'No requiere aprobación',
      total: 0,
    });
  });
});
