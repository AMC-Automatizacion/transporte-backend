/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Jornada laboral
 * Archivo: jornada-laboral.spec.ts
 * Responsabilidad: Fijar cuándo una jornada admite un día y un horario, y cómo se nombra.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-10-23
 */

import {
  admiteJornada,
  diaIsoDe,
  textoDias,
  textoJornada,
  type JornadaLaboralValor,
} from './jornada-laboral';

const L_V: JornadaLaboralValor = {
  nombre: 'Lunes a Viernes 8 horas',
  dias: [1, 2, 3, 4, 5],
  horaInicio: '08:00',
  horaFin: '16:00',
};
const VEINTICUATRO_SIETE: JornadaLaboralValor = {
  nombre: 'Lunes a Domingo 24/7',
  dias: [1, 2, 3, 4, 5, 6, 7],
  horaInicio: null,
  horaFin: null,
};
const siempre = () => true;
const nunca = () => false;

describe('admiteJornada', () => {
  it('sin jornada no se convoca', () => {
    expect(admiteJornada(null, 3, siempre)).toBe('SIN_JORNADA');
  });

  it('fuera de sus días no se convoca', () => {
    expect(admiteJornada(L_V, 6, siempre)).toBe('DIA_FUERA_DE_JORNADA');
  });

  it('con ventana, decide quien mide el horario', () => {
    expect(admiteJornada(L_V, 3, siempre)).toBeNull();
    expect(admiteJornada(L_V, 3, nunca)).toBe('FUERA_DE_HORARIO');
  });

  it('sin ventana (24/7) no pregunta por la hora', () => {
    expect(admiteJornada(VEINTICUATRO_SIETE, 7, nunca)).toBeNull();
  });
});

describe('textos de la jornada', () => {
  it('el día ISO: el lunes es 1 y el domingo 7', () => {
    expect(diaIsoDe(new Date('2026-10-19T00:00:00.000Z'))).toBe(1);
    expect(diaIsoDe(new Date('2026-10-25T00:00:00.000Z'))).toBe(7);
  });

  it('los días seguidos se dicen como rango; los sueltos, uno por uno', () => {
    expect(textoDias([1, 2, 3, 4, 5])).toBe('lunes a viernes');
    expect(textoDias([1, 3, 5])).toBe('lunes, miércoles y viernes');
    expect(textoDias([6, 7])).toBe('sábado y domingo');
  });

  it('la jornada en una frase, con o sin horario', () => {
    expect(textoJornada(L_V)).toBe('de lunes a viernes de 08H00 a 16H00');
    expect(textoJornada(L_V, '16:30')).toBe(
      'de lunes a viernes de 08H00 a 16H30',
    );
    expect(textoJornada(VEINTICUATRO_SIETE)).toBe(
      'de lunes a domingo, a cualquier hora',
    );
  });
});
