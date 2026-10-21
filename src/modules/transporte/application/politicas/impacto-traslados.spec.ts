/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Transporte DAF · traslados entre zonales
 * Archivo: impacto-traslados.spec.ts
 * Responsabilidad: Verificar qué asignaciones dejan de llegar (o vuelven a llegar) con una matriz propuesta.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-10-20
 */

import {
  evaluarImpacto,
  tablaPropuesta,
  type TramoDeImpacto,
} from './impacto-traslados';
import { franjaDe } from './linea-de-tiempo';
import { claveTraslado, type Lugar } from './traslados';

const INICIO = '05:00';
const PARAMETROS = { mismaZona: 15, mismoSector: 30, otroSector: 60 };
const CALDERON: Lugar = { zonalId: 3, sector: 'NORTE' };
const DELICIA: Lugar = { zonalId: 2, sector: 'NORTE' };
const VACIA = new Map<string, number>();

let siguiente = 1;
const tramo = (
  inicio: string,
  fin: string,
  lugar: Lugar,
  cambios: Partial<TramoDeImpacto> = {},
): TramoDeImpacto => {
  const id = siguiente++;
  return {
    id,
    fecha: '2026-10-21',
    conductorId: 53,
    conductor: 'Jose Luis Sosa',
    placa: 'PMA-3370',
    franja: franjaDe(inicio, fin, INICIO),
    origen: lugar,
    destino: lugar,
    etiqueta: `OP-${id}`,
    compartidoConTramoId: null,
    bloque: `o${id}`,
    ...cambios,
  };
};

/** Calderón → La Delicia: hoy 30 (mismo sector), propuesto `minutos`. */
const subir = (minutos: number | null) =>
  tablaPropuesta(VACIA, [
    {
      zonalOrigenId: CALDERON.zonalId as number,
      zonalDestinoId: DELICIA.zonalId as number,
      minutos,
    },
  ]);

describe('impacto de un cambio en la matriz de traslados', () => {
  it('subir un par que una asignación usa la deja sin llegar: NUEVA, con lo que falta', () => {
    const tramos = [
      tramo('08:00', '10:00', CALDERON),
      tramo('10:40', '12:00', DELICIA),
    ];
    const r = evaluarImpacto(tramos, VACIA, subir(55), PARAMETROS);
    expect(r.nuevas).toHaveLength(1);
    expect(r.nuevas[0]).toMatchObject({
      conductor: 'Jose Luis Sosa',
      huecoMin: 40,
      antesMin: 30,
      despuesMin: 55,
      faltanMin: 15,
    });
    expect(r.nuevas[0].mensaje).toContain('(faltan 15)');
    expect(r.resueltas).toHaveLength(0);
  });

  it('un hueco IGUAL al traslado propuesto sigue llegando', () => {
    const tramos = [
      tramo('08:00', '10:00', CALDERON),
      tramo('10:40', '12:00', DELICIA),
    ];
    expect(evaluarImpacto(tramos, VACIA, subir(40), PARAMETROS).nuevas).toEqual(
      [],
    );
  });

  it('bajar un par que hoy no llega lo RESUELVE', () => {
    const vigente = new Map([
      [
        claveTraslado(CALDERON.zonalId as number, DELICIA.zonalId as number),
        90,
      ],
    ]);
    const tramos = [
      tramo('08:00', '10:00', CALDERON),
      tramo('10:40', '12:00', DELICIA),
    ];
    const r = evaluarImpacto(
      tramos,
      vigente,
      tablaPropuesta(vigente, [
        {
          zonalOrigenId: CALDERON.zonalId as number,
          zonalDestinoId: DELICIA.zonalId as number,
          minutos: null,
        },
      ]),
      PARAMETROS,
    );
    expect(r.nuevas).toHaveLength(0);
    expect(r.resueltas).toHaveLength(1);
    expect(r.resueltas[0].despuesMin).toBe(30);
  });

  it('la matriz es DIRIGIDA: cambiar A→B no toca el viaje B→A', () => {
    const tramos = [
      tramo('08:00', '10:00', DELICIA),
      tramo('10:40', '12:00', CALDERON),
    ];
    expect(evaluarImpacto(tramos, VACIA, subir(55), PARAMETROS).nuevas).toEqual(
      [],
    );
  });

  it('el dejar y el retirar de un mismo operativo no piden traslado entre sí', () => {
    const tramos = [
      tramo('08:00', '10:00', CALDERON, { bloque: 'o9' }),
      tramo('10:40', '12:00', DELICIA, { bloque: 'o9' }),
    ];
    expect(evaluarImpacto(tramos, VACIA, subir(55), PARAMETROS).nuevas).toEqual(
      [],
    );
  });

  it('una unidad compartida es UN intervalo: no hay traslado dentro del grupo', () => {
    const anfitrion = tramo('08:00', '10:00', CALDERON);
    const invitado = tramo('10:40', '12:00', DELICIA, {
      compartidoConTramoId: anfitrion.id,
    });
    expect(
      evaluarImpacto([anfitrion, invitado], VACIA, subir(55), PARAMETROS)
        .nuevas,
    ).toEqual([]);
  });

  it('cada conductor y cada día por separado', () => {
    const tramos = [
      tramo('08:00', '10:00', CALDERON),
      tramo('10:40', '12:00', DELICIA, { conductorId: 52, conductor: 'Otro' }),
      tramo('10:40', '12:00', DELICIA, { fecha: '2026-10-22' }),
    ];
    expect(evaluarImpacto(tramos, VACIA, subir(55), PARAMETROS).nuevas).toEqual(
      [],
    );
  });

  it('sin cambios en la matriz no hay impacto', () => {
    const tramos = [
      tramo('08:00', '10:00', CALDERON),
      tramo('10:40', '12:00', DELICIA),
    ];
    const r = evaluarImpacto(tramos, VACIA, VACIA, PARAMETROS);
    expect(r).toEqual({ nuevas: [], resueltas: [] });
  });
});
