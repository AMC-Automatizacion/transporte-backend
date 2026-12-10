/**
 * App: Cuadro de Colores
 * Módulo: Documentos
 * Feature: Jornada del Día y Matriz Consolidada
 * Archivo: alertas-daf.spec.ts
 * Responsabilidad: Fijar que las alertas de la DAF se ocultan mientras la jornada no está aprobada.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-12-09
 */
import { CODIGOS_DAF, sinAlertasDaf } from './alertas-daf';

const operativo = (id: number, codigos: string[]) => ({
  id,
  alertas: codigos.map((codigo) => ({ codigo, campo: 'conductor' })),
});

describe('sinAlertasDaf', () => {
  it('las alertas de la DAF son ALV-02, ALV-03, ALV-04 y ALV-07', () => {
    expect(CODIGOS_DAF).toEqual(['ALV-02', 'ALV-03', 'ALV-04', 'ALV-07']);
  });

  it('sin aprobar: quita las de la DAF, conserva las demás y marca la espera', () => {
    const [con, sin] = sinAlertasDaf(
      [
        operativo(1, ['ALV-01', 'ALV-02', 'ALV-03', 'ALV-04', 'ALV-07']),
        operativo(2, ['ALV-01']),
      ],
      false,
    );

    expect(con.alertas).toEqual([{ codigo: 'ALV-01', campo: 'conductor' }]);
    expect(con.esperaDaf).toBe(true);
    expect(sin.esperaDaf).toBeUndefined();
    expect(sin.alertas).toHaveLength(1);
  });

  it('aprobada: no toca nada', () => {
    const lista = [operativo(1, ['ALV-02'])];
    const [igual] = sinAlertasDaf(lista, true);

    expect(igual).toBe(lista[0]);
    expect(igual.esperaDaf).toBeUndefined();
  });

  it('sin alertas guardadas (null) no falla', () => {
    expect(sinAlertasDaf([{ id: 1, alertas: null }], false)).toEqual([
      { id: 1, alertas: null },
    ]);
  });
});
