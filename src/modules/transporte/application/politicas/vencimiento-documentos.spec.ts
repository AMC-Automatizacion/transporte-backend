/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Transporte DAF · versión consolidada
 * Archivo: vencimiento-documentos.spec.ts
 * Responsabilidad: Verificar las alertas de SOAT y matrícula con el día local de Quito.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-10-07
 */

import { alertasDeVencimiento, hoyEnGuayaquil } from './vencimiento-documentos';

const dia = (texto: string) => new Date(`${texto}T00:00:00.000Z`);

describe('alertasDeVencimiento', () => {
  it('VENCIDO si ya pasó, POR_VENCER dentro del aviso, nada si falta más', () => {
    expect(
      alertasDeVencimiento(
        {
          soatVencimiento: dia('2026-10-01'),
          matriculaVencimiento: dia('2026-10-20'),
        },
        '2026-10-07',
        30,
      ),
    ).toEqual([
      { documento: 'SOAT', vence: '2026-10-01', dias: -6, estado: 'VENCIDO' },
      {
        documento: 'MATRICULA',
        vence: '2026-10-20',
        dias: 13,
        estado: 'POR_VENCER',
      },
    ]);
    expect(
      alertasDeVencimiento(
        { soatVencimiento: dia('2026-12-31'), matriculaVencimiento: null },
        '2026-10-07',
        30,
      ),
    ).toEqual([]);
  });

  it('vence HOY es POR_VENCER con 0 días; el límite del aviso entra, el siguiente no', () => {
    const r = (vence: string) =>
      alertasDeVencimiento(
        { soatVencimiento: dia(vence), matriculaVencimiento: null },
        '2026-10-07',
        30,
      );
    expect(r('2026-10-07')).toEqual([
      { documento: 'SOAT', vence: '2026-10-07', dias: 0, estado: 'POR_VENCER' },
    ]);
    expect(r('2026-11-06')[0]?.dias).toBe(30);
    expect(r('2026-11-07')).toEqual([]);
  });

  it('la anticipación es el parámetro: con 5 días, a 13 no avisa', () => {
    expect(
      alertasDeVencimiento(
        { soatVencimiento: null, matriculaVencimiento: dia('2026-10-20') },
        '2026-10-07',
        5,
      ),
    ).toEqual([]);
  });
});

describe('hoyEnGuayaquil', () => {
  it('a las 20H00 de Quito (01H00 UTC del día siguiente) sigue siendo el día de Quito', () => {
    expect(hoyEnGuayaquil(new Date('2026-10-08T01:00:00.000Z'))).toBe(
      '2026-10-07',
    );
    expect(hoyEnGuayaquil(new Date('2026-10-08T05:00:00.000Z'))).toBe(
      '2026-10-08',
    );
  });

  it('un SOAT que vence hoy en Quito no sale VENCIDO a las 20H00', () => {
    const hoy = hoyEnGuayaquil(new Date('2026-10-08T01:00:00.000Z'));
    expect(
      alertasDeVencimiento(
        { soatVencimiento: dia('2026-10-07'), matriculaVencimiento: null },
        hoy,
        30,
      )[0].estado,
    ).toBe('POR_VENCER');
  });
});
