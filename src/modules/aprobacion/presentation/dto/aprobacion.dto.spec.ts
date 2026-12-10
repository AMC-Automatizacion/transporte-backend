/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Aprobación de la Jornada del Día
 * Archivo: aprobacion.dto.spec.ts
 * Responsabilidad: Verificar la validación de las alertas incluidas al devolver y el tope del motivo.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-12-09
 */

import 'reflect-metadata';

import { RolDepartamental } from '@prisma/client';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';

import { AccionAprobacionDto } from './aprobacion.dto';

const errores = (cuerpo: Record<string, unknown>): string[] =>
  validateSync(
    plainToInstance(AccionAprobacionDto, {
      departamento: RolDepartamental.DMIP_OPERATIVOS,
      ...cuerpo,
    }),
  ).flatMap((error) => [
    ...Object.values(error.constraints ?? {}),
    ...(error.children ?? []).flatMap((hijo) =>
      (hijo.children ?? []).flatMap((nieto) =>
        Object.values(nieto.constraints ?? {}),
      ),
    ),
  ]);

describe('AccionAprobacionDto · alertas de la devolución', () => {
  it('admite las alertas con tipo y operativos, y un motivo de hasta 2000 caracteres', () => {
    expect(
      errores({
        comentario: 'x'.repeat(2000),
        alertas: [{ tipo: 'sin-personal', operativos: ['OCF-001', 'OCL-001'] }],
      }),
    ).toEqual([]);
  });

  it('rechaza un motivo de más de 2000 caracteres', () => {
    expect(errores({ comentario: 'x'.repeat(2001) })).toContain(
      'El comentario admite hasta 2000 caracteres.',
    );
  });

  it('rechaza una alerta sin tipo, con operativos que no son texto o demasiadas alertas', () => {
    expect(errores({ alertas: [{ tipo: '', operativos: [] }] })).toContain(
      'El tipo de la alerta no puede ir vacío.',
    );
    expect(
      errores({ alertas: [{ tipo: 'sin-personal', operativos: [7] }] }),
    ).toContain('Los operativos de la alerta no son válidos.');
    expect(
      errores({
        alertas: Array.from({ length: 21 }, () => ({
          tipo: 't',
          operativos: [],
        })),
      }),
    ).toContain('Demasiadas alertas.');
  });
});
