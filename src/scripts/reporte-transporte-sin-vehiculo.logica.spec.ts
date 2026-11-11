/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Transporte requerido
 * Archivo: reporte-transporte-sin-vehiculo.logica.spec.ts
 * Responsabilidad: Fijar el texto del reporte previo a la migración del 2026-11-09.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-09
 */

import { formatearReporte } from './reporte-transporte-sin-vehiculo.logica';

describe('Reporte del transporte en formularios sin vehículo', () => {
  it('sin nada que corregir, dice que la migración puede aplicarse', () => {
    expect(formatearReporte({ formularios: [], operativos: [] })).toContain(
      'Nada que corregir',
    );
  });

  it('lista formularios y operativos, y avisa si alguno tiene conductor', () => {
    const texto = formatearReporte({
      formularios: [{ formulario: 9, codigo: 'CBQ', tipoDefecto: 'COMPLETO' }],
      operativos: [
        {
          identificador: 'OCL-001-10-NOV-2026',
          formulario: 3,
          tipoTransporte: 'INICIO_Y_FIN',
          conConductor: false,
        },
        {
          identificador: 'OCL-002-10-NOV-2026',
          formulario: 3,
          tipoTransporte: 'SOLO_INICIO',
          conConductor: true,
        },
      ],
    });

    expect(texto).toContain('Formulario 9 · CBQ (hoy COMPLETO)');
    expect(texto).toContain(
      'OCL-001-10-NOV-2026 (formulario 3, hoy INICIO_Y_FIN)',
    );
    expect(texto).toContain(
      'OCL-002-10-NOV-2026 (formulario 3, hoy SOLO_INICIO) · CON CONDUCTOR',
    );
    expect(texto).toContain('se detendrá: 1 operativo tiene conductor');
  });
});
