/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Transporte DAF · compartir unidad
 * Archivo: compartir-tramo.spec.ts
 * Responsabilidad: Fijar cuándo un traslado puede viajar en la misma unidad que otro.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-10-19
 */

import {
  agendaPorUnidad,
  clasificarTramo,
  claveDeUnidad,
  conSuUnidad,
  mismoLugar,
  palabraDeTramo,
  puedeCompartirOperativo,
  puedeCompartirTramo,
  seCruzan,
  type TramoCompartible,
} from './compartir-tramo';

const CALDERON = { zonalId: 7, sector: 'NORTE' };
const LA_DELICIA = { zonalId: 8, sector: 'NORTE' };
const QUITUMBE = { zonalId: 3, sector: 'SUR' };

const tramo = (
  tipo: string,
  inicio: number,
  extra: Partial<TramoCompartible> = {},
): TramoCompartible => ({
  tipo,
  inicio,
  origen: CALDERON,
  esMacrooperativo: false,
  ...extra,
});

const OCHO = 8 * 60;
const VENTANA = { ventanaMin: 30 };

describe('puedeCompartirTramo', () => {
  it('mismo tipo, misma hora y misma zonal: se comparte', () => {
    expect(
      puedeCompartirTramo(tramo('DEJAR', OCHO), tramo('DEJAR', OCHO), VENTANA),
    ).toEqual({ compatible: true });
  });

  it('un tipo distinto no se comparte (dejar con retirar)', () => {
    const r = puedeCompartirTramo(
      tramo('DEJAR', OCHO),
      tramo('RETIRAR', OCHO),
      VENTANA,
    );
    expect(r).toMatchObject({ compatible: false, codigo: 'TIPO_DISTINTO' });
  });

  it('fuera de la ventana de minutos no se comparte; en el borde sí', () => {
    expect(
      puedeCompartirTramo(
        tramo('DEJAR', OCHO),
        tramo('DEJAR', OCHO + 30),
        VENTANA,
      ).compatible,
    ).toBe(true);
    expect(
      puedeCompartirTramo(
        tramo('DEJAR', OCHO),
        tramo('DEJAR', OCHO + 31),
        VENTANA,
      ),
    ).toMatchObject({ compatible: false, codigo: 'FUERA_DE_VENTANA' });
  });

  it('otra zonal del mismo sector se comparte; de otro sector, no', () => {
    expect(
      puedeCompartirTramo(
        tramo('DEJAR', OCHO),
        tramo('DEJAR', OCHO, { origen: LA_DELICIA }),
        VENTANA,
      ).compatible,
    ).toBe(true);
    expect(
      puedeCompartirTramo(
        tramo('DEJAR', OCHO),
        tramo('DEJAR', OCHO, { origen: QUITUMBE }),
        VENTANA,
      ),
    ).toMatchObject({ compatible: false, codigo: 'OTRO_LUGAR' });
  });

  it('sin lugar conocido no se comparte', () => {
    expect(mismoLugar(null, CALDERON)).toBe(false);
  });

  it('el macrooperativo nunca comparte, sea anfitrión o invitado', () => {
    expect(
      puedeCompartirTramo(
        tramo('DEJAR', OCHO, { esMacrooperativo: true }),
        tramo('DEJAR', OCHO),
        VENTANA,
      ),
    ).toMatchObject({ compatible: false, codigo: 'EXCLUSIVO' });
    expect(
      puedeCompartirTramo(
        tramo('DEJAR', OCHO),
        tramo('DEJAR', OCHO, { esMacrooperativo: true }),
        VENTANA,
      ),
    ).toMatchObject({ compatible: false, codigo: 'EXCLUSIVO' });
  });

  it('con capacidad: sin asientos registrados no se comparte a ciegas', () => {
    expect(
      puedeCompartirTramo(tramo('DEJAR', OCHO), tramo('DEJAR', OCHO), {
        ...VENTANA,
        capacidad: { asientos: null, ocupados: 1, personasInvitado: 1 },
      }),
    ).toMatchObject({ compatible: false, codigo: 'SIN_ASIENTOS' });
  });

  it('con capacidad: cabe justo; una persona más, no', () => {
    expect(
      puedeCompartirTramo(tramo('DEJAR', OCHO), tramo('DEJAR', OCHO), {
        ...VENTANA,
        capacidad: { asientos: 4, ocupados: 3, personasInvitado: 1 },
      }).compatible,
    ).toBe(true);
    const r = puedeCompartirTramo(tramo('DEJAR', OCHO), tramo('DEJAR', OCHO), {
      ...VENTANA,
      capacidad: { asientos: 4, ocupados: 3, personasInvitado: 2 },
    });
    expect(r).toMatchObject({ compatible: false, codigo: 'SIN_CUPO' });
    expect(r.compatible === false && r.motivo).toContain('4 asientos');
  });
});

describe('puedeCompartirOperativo', () => {
  const op = (
    tramos: TramoCompartible[],
    extra: { esMacrooperativo?: boolean; esTareaTaller?: boolean } = {},
  ) => ({ esMacrooperativo: false, ...extra, tramos });

  it('dos «dejar y retirar» comparten los dos traslados', () => {
    const anfitrion = op([tramo('DEJAR', OCHO), tramo('RETIRAR', 16 * 60)]);
    const invitado = op([tramo('DEJAR', OCHO), tramo('RETIRAR', 16 * 60)]);
    const r = puedeCompartirOperativo(anfitrion, invitado, VENTANA);
    expect(r.compatible).toBe(true);
    expect(r.compatible && r.tramosCompartidos.map((t) => t.tipo)).toEqual([
      'DEJAR',
      'RETIRAR',
    ]);
    expect(r.compatible && r.tramosPropios).toEqual([]);
  });

  // Con los fines: desde el 2026-10-19 la regla necesita saber que el retiro de las 16:00 no se
  // cruza con el dejar de las 08:00 (sin fin, se supone que sí y sería un conflicto).
  it('«la misma unidad»: un «dejar y retirar» comparte el dejar con un «solo dejar» y el retiro queda PROPIO', () => {
    const soloDeja = op([tramo('DEJAR', OCHO, { fin: OCHO + 30 })]);
    const invitado = op([
      tramo('DEJAR', OCHO, { fin: OCHO + 30 }),
      tramo('RETIRAR', 16 * 60, { fin: 16 * 60 + 30 }),
    ]);
    const r = puedeCompartirOperativo(soloDeja, invitado, VENTANA);
    expect(r.compatible).toBe(true);
    expect(r.compatible && r.tramosCompartidos.map((t) => t.tipo)).toEqual([
      'DEJAR',
    ]);
    expect(r.compatible && r.tramosPropios.map((t) => t.tipo)).toEqual([
      'RETIRAR',
    ]);
  });

  it('ningún traslado en común: incompatible con el motivo', () => {
    const soloDeja = op([tramo('DEJAR', OCHO)]);
    expect(
      puedeCompartirOperativo(soloDeja, op([tramo('RETIRAR', OCHO)]), VENTANA),
    ).toMatchObject({ compatible: false, codigo: 'TIPO_DISTINTO' });
    expect(
      puedeCompartirOperativo(
        soloDeja,
        op([tramo('DEJAR', 10 * 60), tramo('RETIRAR', 16 * 60)]),
        VENTANA,
      ),
    ).toMatchObject({ compatible: false, codigo: 'FUERA_DE_VENTANA' });
  });

  it('palabraDeTramo nombra cada traslado en una palabra', () => {
    expect(palabraDeTramo('DEJAR')).toBe('dejar');
    expect(palabraDeTramo('RETIRAR')).toBe('retirar');
    expect(palabraDeTramo('COMPLETO')).toBe('todo el operativo');
  });

  it('un «solo dejar» comparte con el «dejar» de un «dejar y retirar»', () => {
    const anfitrion = op([tramo('DEJAR', OCHO), tramo('RETIRAR', 16 * 60)]);
    expect(
      puedeCompartirOperativo(anfitrion, op([tramo('DEJAR', OCHO)]), VENTANA)
        .compatible,
    ).toBe(true);
  });

  it('el motivo es el del tramo del mismo tipo, no el del primero que encuentre', () => {
    const anfitrion = op([tramo('RETIRAR', OCHO), tramo('DEJAR', 12 * 60)]);
    expect(
      puedeCompartirOperativo(anfitrion, op([tramo('DEJAR', OCHO)]), VENTANA),
    ).toMatchObject({ compatible: false, codigo: 'FUERA_DE_VENTANA' });
  });

  describe('tres clases de traslado: compartido, secuencial y conflicto (2026-10-19)', () => {
    /** Con fin: ahora la regla sabe si dos traslados se cruzan. Tramos de 30 minutos. */
    const t = (
      tipo: string,
      inicio: number,
      extra: Partial<TramoCompartible> = {},
    ) => tramo(tipo, inicio, { fin: inicio + 30, ...extra });
    const soloDejaOcho = op([t('DEJAR', OCHO)]);

    it('el caso del 20-oct: un «solo retirar» de las 16:00 usa la misma unidad después del «dejar» de las 08:00', () => {
      const r = puedeCompartirOperativo(
        soloDejaOcho,
        op([t('RETIRAR', 16 * 60)]),
        VENTANA,
      );
      expect(r).toEqual({
        compatible: true,
        tramosCompartidos: [],
        tramosPropios: [expect.objectContaining({ tipo: 'RETIRAR' })],
      });
    });

    it('un «completo» que se cruza con el «dejar» de la unidad es un conflicto', () => {
      expect(
        puedeCompartirOperativo(
          soloDejaOcho,
          op([tramo('COMPLETO', OCHO, { fin: 16 * 60 + 30 })]),
          VENTANA,
        ),
      ).toMatchObject({ compatible: false, codigo: 'TIPO_DISTINTO' });
    });

    it('un «dejar y retirar» comparte el dejar y hace el retiro después', () => {
      const r = puedeCompartirOperativo(
        soloDejaOcho,
        op([t('DEJAR', OCHO), t('RETIRAR', 16 * 60)]),
        VENTANA,
      );
      expect(r.compatible && r.tramosCompartidos.map((x) => x.tipo)).toEqual([
        'DEJAR',
      ]);
      expect(r.compatible && r.tramosPropios.map((x) => x.tipo)).toEqual([
        'RETIRAR',
      ]);
    });

    it('un «dejar» de las 09:00 no se cruza con el de 08:00–08:30: la misma unidad lo hace después', () => {
      const r = puedeCompartirOperativo(
        soloDejaOcho,
        op([t('DEJAR', 9 * 60)]),
        VENTANA,
      );
      expect(r).toMatchObject({ compatible: true, tramosCompartidos: [] });
      expect(r.compatible && r.tramosPropios.map((x) => x.tipo)).toEqual([
        'DEJAR',
      ]);
    });

    it('un «dejar» a las 08:15 de otra zonal se cruza y no puede ir: conflicto con su motivo', () => {
      expect(
        puedeCompartirOperativo(
          soloDejaOcho,
          op([t('DEJAR', OCHO + 15, { origen: QUITUMBE })]),
          VENTANA,
        ),
      ).toMatchObject({ compatible: false, codigo: 'OTRO_LUGAR' });
    });

    it('el exclusivo sigue sin compartir, aunque no se crucen', () => {
      expect(
        puedeCompartirOperativo(
          op([t('DEJAR', OCHO)], { esMacrooperativo: true }),
          op([t('RETIRAR', 16 * 60)]),
          VENTANA,
        ),
      ).toMatchObject({ compatible: false, codigo: 'EXCLUSIVO' });
    });

    it('clasificarTramo: compartido, secuencial o conflicto', () => {
      const unidad = [t('DEJAR', OCHO)];
      expect(clasificarTramo(t('DEJAR', OCHO), unidad, VENTANA).clase).toBe(
        'COMPARTIDO',
      );
      expect(
        clasificarTramo(t('RETIRAR', 16 * 60), unidad, VENTANA).clase,
      ).toBe('SECUENCIAL');
      expect(clasificarTramo(t('RETIRAR', OCHO), unidad, VENTANA).clase).toBe(
        'CONFLICTO',
      );
    });

    it('seCruzan: sin el fin de alguno se supone que sí', () => {
      expect(seCruzan(tramo('DEJAR', OCHO), t('DEJAR', 16 * 60))).toBe(true);
      expect(seCruzan(t('DEJAR', OCHO), t('DEJAR', OCHO + 30))).toBe(false);
    });
  });

  it('macrooperativo, tarea de taller o sin transporte: no comparte', () => {
    const normal = op([tramo('DEJAR', OCHO)]);
    expect(
      puedeCompartirOperativo(
        op([tramo('DEJAR', OCHO)], { esMacrooperativo: true }),
        normal,
        VENTANA,
      ),
    ).toMatchObject({ codigo: 'EXCLUSIVO' });
    expect(
      puedeCompartirOperativo(
        op([tramo('TAREA', OCHO)], { esTareaTaller: true }),
        normal,
        VENTANA,
      ),
    ).toMatchObject({ codigo: 'TAREA_TALLER' });
    expect(puedeCompartirOperativo(normal, op([]), VENTANA)).toMatchObject({
      codigo: 'SIN_TRAMOS',
    });
  });
});

describe('la unidad compartida como UN intervalo (2026-10-19)', () => {
  const franja = (inicio: number, fin: number) => ({ inicio, fin });

  it('claveDeUnidad: el anfitrión, o el propio tramo si no comparte', () => {
    expect(claveDeUnidad({ id: 5, compartidoConTramoId: 2 })).toBe(2);
    expect(claveDeUnidad({ id: 5, compartidoConTramoId: null })).toBe(5);
    expect(claveDeUnidad({ id: 5 })).toBe(5);
  });

  it('conSuUnidad suma a quienes viajan en la misma unidad que un excluido', () => {
    const tramos = [
      { id: 1, compartidoConTramoId: null },
      { id: 2, compartidoConTramoId: 1 },
      { id: 3, compartidoConTramoId: null },
    ];
    expect([...conSuUnidad(new Set([2]), tramos)].sort()).toEqual([1, 2]);
    expect([...conSuUnidad(new Set([3]), tramos)]).toEqual([3]);
  });

  it('agendaPorUnidad funde anfitrión e invitado en un intervalo y deja el resto igual', () => {
    const agenda = agendaPorUnidad([
      { clave: 1, tramo: { franja: franja(180, 210), etiqueta: 'A' } },
      { clave: 1, tramo: { franja: franja(190, 220), etiqueta: 'B' } },
      { clave: 9, tramo: { franja: franja(300, 330), etiqueta: 'C' } },
    ]);
    expect(agenda).toEqual([
      { franja: franja(180, 220), etiqueta: 'A', destino: undefined },
      { franja: franja(300, 330), etiqueta: 'C' },
    ]);
  });
});
