/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Políticas de descanso
 * Archivo: indice-fatiga.policy.spec.ts
 * Responsabilidad: Verificar el índice de fatiga y su semáforo (advisory, no bloquea).
 * Desarrollador: Jose Sosa
 * Fecha: 2026-09-24
 */

import {
  calcularFatiga,
  type FactoresCarga,
  type UmbralesFatiga,
} from './indice-fatiga.policy';

// Los mismos valores que siembra la migración 20260924140000: ámbar 6, rojo 10, y pesos 1/2/3.
const UMBRALES: UmbralesFatiga = {
  umbralAmbar: 6,
  umbralRojo: 10,
  pesoHorasDia: 1,
  pesoCargaPeriodo: 1,
  pesoSalidasPesadas: 2,
  pesoPatrullaReciente: 3,
};

const SIN_CARGA: FactoresCarga = {
  horasDia: 0,
  salidasPesadas: 0,
  patrullaReciente: false,
};

describe('calcularFatiga · índice y semáforo', () => {
  it('sin carga: índice 0, VERDE y sin factores', () => {
    const resultado = calcularFatiga(SIN_CARGA, UMBRALES);

    expect(resultado.indice).toBe(0);
    expect(resultado.nivel).toBe('VERDE');
    expect(resultado.factores).toEqual([]);
  });

  it('pondera cada factor por su peso y los suma', () => {
    // 5·1 + 1·2 + 1·3 = 10
    const resultado = calcularFatiga(
      { horasDia: 5, salidasPesadas: 1, patrullaReciente: true },
      UMBRALES,
    );

    expect(resultado.indice).toBe(10);
  });

  it('por debajo del corte ámbar es VERDE', () => {
    // 4·1 = 4 < 6
    expect(calcularFatiga({ ...SIN_CARGA, horasDia: 4 }, UMBRALES).nivel).toBe(
      'VERDE',
    );
  });

  it('en el corte ámbar exacto es ÁMBAR (>=)', () => {
    // 6·1 = 6
    expect(calcularFatiga({ ...SIN_CARGA, horasDia: 6 }, UMBRALES).nivel).toBe(
      'AMBAR',
    );
  });

  it('entre ámbar y rojo es ÁMBAR', () => {
    // 4 + 1·2 = 6 … subo a 8 para caer en medio: 4 + 2·2 = 8
    expect(
      calcularFatiga(
        { horasDia: 4, salidasPesadas: 2, patrullaReciente: false },
        UMBRALES,
      ).nivel,
    ).toBe('AMBAR');
  });

  it('en el corte rojo exacto es ROJO (>=)', () => {
    // 10 justo
    expect(
      calcularFatiga(
        { horasDia: 5, salidasPesadas: 1, patrullaReciente: true },
        UMBRALES,
      ).nivel,
    ).toBe('ROJO');
  });

  it('por encima del corte rojo es ROJO', () => {
    // 12·1 = 12 > 10
    expect(calcularFatiga({ ...SIN_CARGA, horasDia: 12 }, UMBRALES).nivel).toBe(
      'ROJO',
    );
  });

  it('suma las horas del PERÍODO (otros días) por su peso', () => {
    // 2 h hoy + 5 h de otros días de la semana = 7 (con pesos 1).
    const resultado = calcularFatiga(
      {
        horasDia: 2,
        horasPeriodo: 5,
        salidasPesadas: 0,
        patrullaReciente: false,
      },
      UMBRALES,
    );

    expect(resultado.indice).toBe(7);
    expect(resultado.nivel).toBe('AMBAR'); // ≥ 6
  });

  it('las horas del período arrastran aunque hoy no tenga ninguna', () => {
    // 0 h hoy pero 9 h en la semana → 9 → media (el caso de "arrastre" del 25 al 26).
    const resultado = calcularFatiga(
      {
        horasDia: 0,
        horasPeriodo: 9,
        salidasPesadas: 0,
        patrullaReciente: false,
      },
      UMBRALES,
    );

    expect(resultado.indice).toBe(9);
    expect(resultado.nivel).toBe('AMBAR');
    expect(resultado.factores).toContain('9 h más en el período (otros días)');
  });

  it('la patrulla reciente solo suma cuando es verdadera', () => {
    const sin = calcularFatiga(
      { horasDia: 2, salidasPesadas: 0, patrullaReciente: false },
      UMBRALES,
    );
    const con = calcularFatiga(
      { horasDia: 2, salidasPesadas: 0, patrullaReciente: true },
      UMBRALES,
    );

    expect(sin.indice).toBe(2);
    expect(con.indice).toBe(5); // 2 + 3
  });

  it('redondea el índice a un decimal', () => {
    // peso fraccionario para forzar decimales: 0.5·3 = 1.5
    const resultado = calcularFatiga(
      { ...SIN_CARGA, horasDia: 3 },
      { ...UMBRALES, pesoHorasDia: 0.5 },
    );

    expect(resultado.indice).toBe(1.5);
  });
});

describe('calcularFatiga · factores en palabras (regla 6)', () => {
  it('lista solo los factores que suman, redactados', () => {
    const resultado = calcularFatiga(
      { horasDia: 4, salidasPesadas: 2, patrullaReciente: true },
      UMBRALES,
    );

    expect(resultado.factores).toEqual([
      '4 h ya asignadas hoy',
      '2 salidas pesadas en el período',
      'salió en patrulla recientemente',
    ]);
  });

  it('usa el singular con una sola salida pesada', () => {
    const resultado = calcularFatiga(
      { horasDia: 0, salidasPesadas: 1, patrullaReciente: false },
      UMBRALES,
    );

    expect(resultado.factores).toEqual(['1 salida pesada en el período']);
  });

  it('muestra las horas con decimal cuando lo tienen', () => {
    const resultado = calcularFatiga({ ...SIN_CARGA, horasDia: 6.5 }, UMBRALES);

    expect(resultado.factores[0]).toBe('6.5 h ya asignadas hoy');
  });
});
