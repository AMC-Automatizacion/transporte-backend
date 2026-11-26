/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Transporte · traslados entre zonales
 * Archivo: traslados.spec.ts
 * Responsabilidad: Verificar la regla de traslado de los lugares SIN sector (garaje «Matriz», DMQ).
 * Desarrollador: Jose Sosa
 * Fecha: 2026-10-06
 */

import { describirZonal, esTodoElDistrito } from '../traslados.service';
import { garajeMasCercano, type Garaje } from './guarda-final';
import {
  claveTraslado,
  minutosTraslado,
  paresEstimadosDmq,
  paresSinTiempo,
  tablaConEstimadosDmq,
  zonalDeTraslado,
  type Lugar,
} from './traslados';

const REGLA = { mismaZona: 15, mismoSector: 30, otroSector: 60 };
const NORTE: Lugar = { zonalId: 1, sector: 'NORTE' };
const NORTE_OTRA: Lugar = { zonalId: 2, sector: 'NORTE' };
/** «DMQ»: todo el distrito, una zonal SIN sector. */
const DMQ: Lugar = { zonalId: 11, sector: null };
/** El garaje «Matriz»: lugar conocido sin zonal ni sector. */
const MATRIZ: Lugar = { zonalId: null, sector: null, sinSector: true };

describe('minutosTraslado · lugares sin sector (2026-10-06)', () => {
  it('una zonal sin sector (DMQ) usa la regla de OTRO sector', () => {
    expect(minutosTraslado(NORTE, DMQ, new Map(), REGLA)).toBe(60);
    expect(minutosTraslado(DMQ, NORTE, new Map(), REGLA)).toBe(60);
  });

  it('un garaje sin zonal (Matriz) usa la regla de OTRO sector, no 0', () => {
    expect(minutosTraslado(NORTE, MATRIZ, new Map(), REGLA)).toBe(60);
    expect(minutosTraslado(MATRIZ, NORTE, new Map(), REGLA)).toBe(60);
  });

  it('un lugar DESCONOCIDO (sin marca) sigue sin inventar traslado', () => {
    expect(
      minutosTraslado(NORTE, { zonalId: null, sector: null }, new Map(), REGLA),
    ).toBe(0);
  });

  it('las reglas de siempre no cambian', () => {
    expect(minutosTraslado(NORTE, NORTE, new Map(), REGLA)).toBe(15);
    expect(minutosTraslado(NORTE, NORTE_OTRA, new Map(), REGLA)).toBe(30);
  });

  it('la guarda prefiere el garaje del mismo sector antes que Matriz (sin zonal)', () => {
    const garajes: Garaje[] = [
      { ubicacionId: 1, nombre: 'Matriz', lugar: MATRIZ },
      { ubicacionId: 2, nombre: 'Calderón', lugar: NORTE_OTRA },
    ];
    expect(
      garajeMasCercano(NORTE, garajes, {
        horaTarde: 0,
        tabla: new Map(),
        traslado: REGLA,
      })?.nombre,
    ).toBe('Calderón');
  });
});

describe('describirZonal', () => {
  it('DMQ es todo el distrito y usa la regla de otro sector', () => {
    expect(describirZonal('DMQ', null)).toBe(
      'Todo el distrito de Quito (sin sector: los traslados usan la regla de otro sector)',
    );
  });
  it('otra zonal sin sector lo dice; con sector, nada', () => {
    expect(describirZonal('CAJA DEL SEGURO', null)).toBe('Sin sector asignado');
    expect(describirZonal('Zonal Calderón', 'NORTE')).toBeNull();
  });
});

describe('esTodoElDistrito (2026-10-06)', () => {
  it('solo DMQ sin sector representa todo el distrito', () => {
    expect(esTodoElDistrito('DMQ', null)).toBe(true);
    expect(esTodoElDistrito(' dmq ', null)).toBe(true);
    expect(esTodoElDistrito('DMQ', 'NORTE')).toBe(false);
    expect(esTodoElDistrito('CAJA DEL SEGURO', null)).toBe(false);
  });

  it('la marca esDmq basta aunque se haya renombrado (2026-10-13)', () => {
    expect(esTodoElDistrito('Distrito Metropolitano', null, true)).toBe(true);
    expect(describirZonal('Distrito Metropolitano', null, true)).toBe(
      'Todo el distrito de Quito (sin sector: los traslados usan la regla de otro sector)',
    );
  });
});

describe('paresSinTiempo (G7, 2026-10-15)', () => {
  it('cuenta los pares dirigidos sin fila; ignora el mismo par, repetidos y zonales ajenas', () => {
    expect(
      paresSinTiempo(
        [1, 2, 3],
        [
          { zonalOrigenId: 1, zonalDestinoId: 2 },
          { zonalOrigenId: 1, zonalDestinoId: 2 },
          { zonalOrigenId: 2, zonalDestinoId: 1 },
          { zonalOrigenId: 1, zonalDestinoId: 1 },
          { zonalOrigenId: 1, zonalDestinoId: 9 },
        ],
      ),
    ).toEqual({ posibles: 6, sinTiempo: 4 });
  });

  it('con una sola zonal, o ninguna, no hay pares', () => {
    expect(paresSinTiempo([1], [])).toEqual({ posibles: 0, sinTiempo: 0 });
    expect(paresSinTiempo([], [])).toEqual({ posibles: 0, sinTiempo: 0 });
  });
});

describe('DMQ sin tiempos propios (2026-11-24, plan de Traslados D3)', () => {
  const ZONALES = [
    { id: 1, esDmq: false, codigo: 'EUGENIO_ESPEJO' },
    { id: 2, esDmq: false, codigo: 'LA_DELICIA' },
    { id: 3, esDmq: false, codigo: 'QUITUMBE' },
    { id: 10, esDmq: false, codigo: 'CHOCO_ANDINO' },
    { id: 11, esDmq: true, codigo: 'DMQ' },
  ];
  const tabla = new Map([
    [claveTraslado(1, 2), 30],
    [claveTraslado(1, 3), 45],
    [claveTraslado(1, 10), 90],
    [claveTraslado(2, 1), 30],
  ]);
  const regla = { mismaZona: 15, mismoSector: 30, otroSector: 60 };

  it('con punto de encuentro con zonal, el operativo DMQ usa esa zonal; sin otra, se queda DMQ', () => {
    expect(
      zonalDeTraslado({ id: 11, esDmq: true }, { id: 3, esDmq: false }),
    ).toBe(3);
    expect(
      zonalDeTraslado({ id: 11, esDmq: true }, { id: 11, esDmq: true }),
    ).toBe(11);
    expect(
      zonalDeTraslado({ id: 2, esDmq: false }, { id: 3, esDmq: false }),
    ).toBe(2);
    expect(zonalDeTraslado(null, null)).toBeNull();
  });

  it('sin zonal propia, DMQ usa el MAYOR tiempo desde el origen, sin Chocó Andino (estimado)', () => {
    const conEstimados = tablaConEstimadosDmq(tabla, ZONALES);
    const dmq: Lugar = { zonalId: 11, sector: null, sinSector: true };
    // Desde Eugenio Espejo el mayor sin Chocó Andino es 45 (a Quitumbe), no 90.
    expect(
      minutosTraslado(
        { zonalId: 1, sector: 'NORTE' },
        dmq,
        conEstimados,
        regla,
      ),
    ).toBe(45);
    expect(
      minutosTraslado(
        dmq,
        { zonalId: 1, sector: 'NORTE' },
        conEstimados,
        regla,
      ),
    ).toBe(45);
    // Una zonal sin tiempos propios no estima: sigue la regla general.
    expect(
      minutosTraslado({ zonalId: 3, sector: 'SUR' }, dmq, conEstimados, regla),
    ).toBe(60);
  });

  it('paresEstimadosDmq lista SOLO los pares estimados, con los mismos valores (2026-11-25, B4)', () => {
    const estimados = paresEstimadosDmq(tabla, ZONALES);
    // Eugenio Espejo (1) y La Delicia (2) tienen tiempos propios; Quitumbe (3) no.
    expect([...estimados.entries()].sort()).toEqual(
      [
        [claveTraslado(1, 11), 45],
        [claveTraslado(11, 1), 45],
        [claveTraslado(2, 11), 30],
        [claveTraslado(11, 2), 30],
      ].sort(),
    );
    // Ningún par configurado se marca como estimado.
    for (const clave of tabla.keys()) expect(estimados.has(clave)).toBe(false);
    // La tabla completa es la configurada más los estimados, sin cambiar un valor.
    expect(tablaConEstimadosDmq(tabla, ZONALES)).toEqual(
      new Map([...tabla, ...estimados]),
    );
  });
});
