/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Asignación de personal y alertas
 * Archivo: composicion-personal.spec.ts
 * Responsabilidad: Verificar VAL-10, VAL-18, INV-09, INV-10 y PER-06.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-08-06
 */

import { AreaPersonal, RolDepartamental } from '@prisma/client';

import {
  areasPorInformar,
  claveDeRegistro,
  estadoDeComposicion,
  motivoAreasMezcladas,
  motivoTopeDePersonas,
  personalPorRegistro,
  rolQueFirmaALaPersona,
  verificarComposicion,
  type AsignacionExistente,
  type FormularioParaComposicion,
  type PersonaParaAsignar,
} from './composicion-personal';

const DUENO = RolDepartamental.DMIP_INSPECCIONES;
const COMPARTIDO = RolDepartamental.DMIT_INSTRUCTOR;

/** El formulario 6: dueño Inspecciones, DMIT con cupo de una persona (PV-09). */
const FORMULARIO: FormularioParaComposicion = {
  nombre: 'PATRULLA NOCTURNA',
  rolDueno: DUENO,
  // Desde el 2026-08-25 la participación son filas. El cupo cuelga de la del que aporta,
  // no del formulario: dos departamentos que aportan pueden tener topes distintos.
  roles: [
    { rol: DUENO, acceso: 'ESCRITURA', cupo: null },
    { rol: COMPARTIDO, acceso: 'APORTA', cupo: 1 },
  ],
  esPatrulla: true,
  areas: [
    { area: AreaPersonal.GENERAL, esCompartida: false },
    { area: AreaPersonal.TECNICO, esCompartida: false },
    { area: AreaPersonal.INSTRUCCION, esCompartida: true },
  ],
};

const persona = (
  parcial: Partial<PersonaParaAsignar> = {},
): PersonaParaAsignar => ({
  funcionarioId: 100,
  nombre: 'BENAVIDES FERNANDO',
  area: AreaPersonal.GENERAL,
  activo: true,
  ...parcial,
});

const asignada = (
  funcionarioId: number,
  area: AreaPersonal,
  asignadoPorRol: RolDepartamental = DUENO,
): AsignacionExistente => ({ funcionarioId, area, asignadoPorRol });

describe('verificarComposicion · el caso admitido', () => {
  it('el dueño asigna a alguien de un área admitida', () => {
    const veredicto = verificarComposicion(persona(), FORMULARIO, [], DUENO);

    expect(veredicto.admitida).toBe(true);
    expect(veredicto.codigo).toBeUndefined();
  });
});

describe('la persona dada de baja', () => {
  it('no recibe asignaciones, y el mensaje la nombra', () => {
    const veredicto = verificarComposicion(
      persona({ activo: false }),
      FORMULARIO,
      [],
      DUENO,
    );

    expect(veredicto.admitida).toBe(false);
    expect(veredicto.codigo).toBe('PERSONA_NO_DISPONIBLE');
    expect(veredicto.motivo).toContain('BENAVIDES FERNANDO');
  });
});

describe('INV-10 · nadie figura dos veces', () => {
  it('caso 2 del plan · la misma persona se rechaza', () => {
    const veredicto = verificarComposicion(
      persona(),
      FORMULARIO,
      [asignada(100, AreaPersonal.GENERAL)],
      DUENO,
    );

    expect(veredicto.admitida).toBe(false);
    expect(veredicto.codigo).toBe('SOLAPAMIENTO_HORARIO');
    expect(veredicto.motivo).toContain('ya figura en este operativo');
  });

  it('otra persona de la misma área sí se admite', () => {
    const veredicto = verificarComposicion(
      persona({ funcionarioId: 101 }),
      FORMULARIO,
      [asignada(100, AreaPersonal.GENERAL)],
      DUENO,
    );

    expect(veredicto.admitida).toBe(true);
  });

  it('se comprueba antes que el área: el mensaje útil es el de la repetición', () => {
    const veredicto = verificarComposicion(
      persona({ area: AreaPersonal.OPERATIVOS }),
      FORMULARIO,
      [asignada(100, AreaPersonal.OPERATIVOS)],
      DUENO,
    );

    expect(veredicto.codigo).toBe('SOLAPAMIENTO_HORARIO');
  });
});

describe('VAL-10 e INV-09 · área admitida por el formulario', () => {
  it('caso 3 del plan · un área ajena se rechaza ENUMERANDO las admitidas', () => {
    const veredicto = verificarComposicion(
      persona({ area: AreaPersonal.OPERATIVOS }),
      FORMULARIO,
      [],
      DUENO,
    );

    expect(veredicto.admitida).toBe(false);
    expect(veredicto.codigo).toBe('AREA_NO_ADMITIDA');
    expect(veredicto.motivo).toContain('GENERAL');
    expect(veredicto.motivo).toContain('TECNICO');
    expect(veredicto.motivo).toContain('INSTRUCCION');
  });

  it('el dueño puede asignar también el área compartida', () => {
    const veredicto = verificarComposicion(
      persona({ area: AreaPersonal.INSTRUCCION }),
      FORMULARIO,
      [],
      DUENO,
    );

    expect(veredicto.admitida).toBe(true);
  });

  it('un formulario sin áreas configuradas no admite a nadie', () => {
    const veredicto = verificarComposicion(
      persona(),
      { ...FORMULARIO, areas: [] },
      [],
      DUENO,
    );

    expect(veredicto.admitida).toBe(false);
    expect(veredicto.motivo).toContain('ninguna área configurada');
  });
});

describe('PER-06 y VAL-18 · el cupo del rol compartido', () => {
  it('caso 4 del plan · dentro del cupo, se admite', () => {
    const veredicto = verificarComposicion(
      persona({ area: AreaPersonal.INSTRUCCION }),
      FORMULARIO,
      [asignada(1, AreaPersonal.GENERAL), asignada(2, AreaPersonal.TECNICO)],
      COMPARTIDO,
    );

    expect(veredicto.admitida).toBe(true);
  });

  it('caso 5 del plan · excedido el cupo, se rechaza', () => {
    const veredicto = verificarComposicion(
      persona({ funcionarioId: 200, area: AreaPersonal.INSTRUCCION }),
      FORMULARIO,
      [asignada(1, AreaPersonal.INSTRUCCION, COMPARTIDO)],
      COMPARTIDO,
    );

    expect(veredicto.admitida).toBe(false);
    expect(veredicto.codigo).toBe('CUPO_COMPARTIDO_SUPERADO');
    expect(veredicto.motivo).toContain('1 de 1');
  });

  it('caso 6 del plan · con personal que no es del área compartida, se rechaza', () => {
    const veredicto = verificarComposicion(
      persona({ area: AreaPersonal.GENERAL }),
      FORMULARIO,
      [],
      COMPARTIDO,
    );

    expect(veredicto.admitida).toBe(false);
    expect(veredicto.codigo).toBe('CUPO_COMPARTIDO_SUPERADO');
    expect(veredicto.motivo).toContain('INSTRUCCION');
  });

  it('el cupo cuenta SOLO lo que asignó el rol compartido', () => {
    // Tres personas ya asignadas por el dueño, incluida una de Instrucción: el cupo del
    // DMIT sigue intacto. Contarlas todas dejaría al rol compartido sin poder asignar.
    const veredicto = verificarComposicion(
      persona({ funcionarioId: 200, area: AreaPersonal.INSTRUCCION }),
      FORMULARIO,
      [
        asignada(1, AreaPersonal.GENERAL),
        asignada(2, AreaPersonal.TECNICO),
        asignada(3, AreaPersonal.INSTRUCCION),
      ],
      COMPARTIDO,
    );

    expect(veredicto.admitida).toBe(true);
  });

  it('sin cupo declarado, el rol compartido no asigna', () => {
    const veredicto = verificarComposicion(
      persona({ area: AreaPersonal.INSTRUCCION }),
      {
        ...FORMULARIO,
        roles: [
          { rol: DUENO, acceso: 'ESCRITURA', cupo: null },
          { rol: COMPARTIDO, acceso: 'APORTA', cupo: null },
        ],
      },
      [],
      COMPARTIDO,
    );

    expect(veredicto.admitida).toBe(false);
    expect(veredicto.motivo).toContain('no tiene cupo configurado');
  });

  it('el dueño NO tiene cupo: asigna cuantas personas admita el formulario', () => {
    const veredicto = verificarComposicion(
      persona({ funcionarioId: 200 }),
      FORMULARIO,
      [
        asignada(1, AreaPersonal.GENERAL),
        asignada(2, AreaPersonal.GENERAL),
        asignada(3, AreaPersonal.TECNICO),
      ],
      DUENO,
    );

    expect(veredicto.admitida).toBe(true);
  });

  it('un formulario sin rol compartido no aplica la regla a nadie', () => {
    const veredicto = verificarComposicion(
      persona(),
      {
        ...FORMULARIO,
        roles: [{ rol: DUENO, acceso: 'ESCRITURA', cupo: null }],
      },
      [],
      DUENO,
    );

    expect(veredicto.admitida).toBe(true);
  });
});

describe('RN-31 y RN-32 · la composición se informa, no bloquea', () => {
  it('un operativo vacío tiene todas las áreas pendientes', () => {
    const estado = estadoDeComposicion(FORMULARIO, []);

    expect(estado.completa).toBe(false);
    expect(estado.areasPendientes).toEqual([
      AreaPersonal.GENERAL,
      AreaPersonal.TECNICO,
      AreaPersonal.INSTRUCCION,
    ]);
  });

  it('RN-31 · con el inspector general y el técnico, falta Instrucción', () => {
    const estado = estadoDeComposicion(FORMULARIO, [
      asignada(1, AreaPersonal.GENERAL),
      asignada(2, AreaPersonal.TECNICO),
    ]);

    expect(estado.areasPendientes).toEqual([AreaPersonal.INSTRUCCION]);
    expect(estado.completa).toBe(false);
  });

  it('RN-32 · sumada la persona de Instrucción, la composición se completa', () => {
    const estado = estadoDeComposicion(FORMULARIO, [
      asignada(1, AreaPersonal.GENERAL),
      asignada(2, AreaPersonal.TECNICO),
      asignada(3, AreaPersonal.INSTRUCCION, COMPARTIDO),
    ]);

    expect(estado.completa).toBe(true);
    expect(estado.areasPendientes).toHaveLength(0);
  });

  it('la primera asignación NO se rechaza por dejar la composición incompleta', () => {
    // Es la razón de que RN-31 y RN-32 se informen en vez de bloquear: aplicarlas al
    // asignar rechazaría siempre a la primera persona.
    const veredicto = verificarComposicion(persona(), FORMULARIO, [], DUENO);

    expect(veredicto.admitida).toBe(true);
    expect(estadoDeComposicion(FORMULARIO, []).completa).toBe(false);
  });
});

/**
 * LA COMPOSICIÓN SE MIDE POR REGISTRO (2026-10-22). Los formularios de «un operativo por
 * persona» parten un registro en varios operativos de una persona: medidos uno por uno, cada
 * código reclamaba las áreas de sus compañeros.
 */
describe('RN-31 y RN-32 · por registro', () => {
  const INSPECCIONES: FormularioParaComposicion = {
    ...FORMULARIO,
    nombre: 'INSPECCIONES TÉCNICAS Y GENERALES',
    esPatrulla: false,
    areas: [
      { area: AreaPersonal.GENERAL, esCompartida: false },
      { area: AreaPersonal.TECNICO, esCompartida: false },
    ],
  };

  const FIJOS: FormularioParaComposicion = {
    ...FORMULARIO,
    nombre: 'OPERATIVOS DE CONTROL FIJOS',
    esPatrulla: false,
    areas: [{ area: AreaPersonal.OPERATIVOS, esCompartida: false }],
  };

  it('junta el personal de los operativos del mismo registro', () => {
    const porRegistro = personalPorRegistro([
      {
        id: 1,
        grupoRegistro: 'P1',
        personal: [asignada(1, AreaPersonal.GENERAL)],
      },
      {
        id: 2,
        grupoRegistro: 'P1',
        personal: [asignada(2, AreaPersonal.TECNICO)],
      },
      {
        id: 3,
        grupoRegistro: null,
        personal: [asignada(3, AreaPersonal.GENERAL)],
      },
    ]);

    expect(porRegistro.get('P1')?.map((fila) => fila.area)).toEqual([
      AreaPersonal.GENERAL,
      AreaPersonal.TECNICO,
    ]);
    // Sin registro, el operativo es su propio registro: no se mezcla con nadie.
    expect(
      porRegistro.get(claveDeRegistro({ id: 3, grupoRegistro: null })),
    ).toHaveLength(1);
  });

  it('informa solo lo que no tiene ningún operativo del registro', () => {
    expect(
      areasPorInformar(FORMULARIO, [
        asignada(1, AreaPersonal.GENERAL),
        asignada(2, AreaPersonal.INSTRUCCION, COMPARTIDO),
      ]),
    ).toEqual([AreaPersonal.TECNICO]);
  });

  it('la patrulla completa no informa nada', () => {
    expect(
      areasPorInformar(FORMULARIO, [
        asignada(1, AreaPersonal.GENERAL),
        asignada(2, AreaPersonal.TECNICO),
        asignada(3, AreaPersonal.INSTRUCCION, COMPARTIDO),
      ]),
    ).toEqual([]);
  });

  it('un formulario de dos áreas que no es patrulla también informa la que falta', () => {
    expect(
      areasPorInformar(INSPECCIONES, [asignada(1, AreaPersonal.GENERAL)]),
    ).toEqual([AreaPersonal.TECNICO]);
  });

  it('un registro todavía vacío informa todas las áreas del formulario', () => {
    expect(areasPorInformar(INSPECCIONES, [])).toEqual([
      AreaPersonal.GENERAL,
      AreaPersonal.TECNICO,
    ]);
  });

  it('un formulario de una sola área nunca informa composición', () => {
    expect(areasPorInformar(FIJOS, [])).toEqual([]);
  });
});

describe('2026-10-28 · el 8: una persona y un solo tipo de personal', () => {
  /** El 8 tal como queda: tope 1 y un solo tipo (General o Técnico). */
  const FORM_8: FormularioParaComposicion = {
    ...FORMULARIO,
    nombre: 'INSPECCIONES TÉCNICAS Y GENERALES',
    numero: 8,
    esPatrulla: false,
    areas: [
      { area: AreaPersonal.GENERAL, esCompartida: false },
      { area: AreaPersonal.TECNICO, esCompartida: false },
    ],
    maxPersonas: 1,
    elegirUnaArea: true,
  };

  it('una persona cabe; dos se rechazan con el número del formulario', () => {
    expect(motivoTopeDePersonas(1, FORM_8)).toBeUndefined();
    expect(motivoTopeDePersonas(2, FORM_8)).toBe(
      'El formulario 8 admite una sola persona por operativo.',
    );
  });

  it('un tope mayor que 1 se redacta con el número de personas', () => {
    expect(motivoTopeDePersonas(4, { ...FORM_8, maxPersonas: 3 })).toBe(
      'El formulario 8 admite hasta 3 personas por operativo.',
    );
  });

  it('las áreas mezcladas se rechazan; una sola, no', () => {
    expect(
      motivoAreasMezcladas(
        [AreaPersonal.TECNICO, AreaPersonal.TECNICO],
        FORM_8,
      ),
    ).toBeUndefined();
    expect(
      motivoAreasMezcladas(
        [AreaPersonal.GENERAL, AreaPersonal.TECNICO],
        FORM_8,
      ),
    ).toBe('El formulario 8 admite un solo tipo de personal por operativo.');
  });

  it('los demás formularios no tienen tope ni piden una sola área', () => {
    expect(motivoTopeDePersonas(40, FORMULARIO)).toBeUndefined();
    expect(
      motivoAreasMezcladas(
        [AreaPersonal.GENERAL, AreaPersonal.TECNICO, AreaPersonal.INSTRUCCION],
        FORMULARIO,
      ),
    ).toBeUndefined();
  });

  it('con un solo tipo ya está completo: no reclama el otro (ni al cerrar el cuadro)', () => {
    expect(
      areasPorInformar(FORM_8, [asignada(1, AreaPersonal.TECNICO)]),
    ).toEqual([]);
    expect(
      estadoDeComposicion(FORM_8, [asignada(1, AreaPersonal.GENERAL)]).completa,
    ).toBe(true);
  });
});

describe('2026-11-16 · multirol: con qué rol se firma a la persona', () => {
  const TODOS = [RolDepartamental.DMIP_OPERATIVOS, DUENO, COMPARTIDO];

  it('caso IGNECU-001-17-NOV-2026: Instrucción la firma el DMIT aunque se actúe como dueño', () => {
    expect(
      rolQueFirmaALaPersona(FORMULARIO, AreaPersonal.INSTRUCCION, DUENO, TODOS),
    ).toBe(COMPARTIDO);
  });

  it('un área que no es compartida sigue firmada por el rol con que se actúa', () => {
    expect(
      rolQueFirmaALaPersona(FORMULARIO, AreaPersonal.GENERAL, DUENO, TODOS),
    ).toBe(DUENO);
    expect(
      rolQueFirmaALaPersona(FORMULARIO, AreaPersonal.TECNICO, DUENO, TODOS),
    ).toBe(DUENO);
  });

  it('sin el rol que aporta, el dueño firma también a Instrucción (como antes)', () => {
    expect(
      rolQueFirmaALaPersona(FORMULARIO, AreaPersonal.INSTRUCCION, DUENO, [
        DUENO,
      ]),
    ).toBe(DUENO);
  });

  it('con un solo rol devuelve ese rol', () => {
    expect(
      rolQueFirmaALaPersona(FORMULARIO, AreaPersonal.INSTRUCCION, COMPARTIDO, [
        COMPARTIDO,
      ]),
    ).toBe(COMPARTIDO);
  });

  it('un formulario sin rol que aporta no cambia la firma', () => {
    const soloDueno = {
      ...FORMULARIO,
      roles: [{ rol: DUENO, acceso: 'ESCRITURA' as const, cupo: null }],
    };
    expect(
      rolQueFirmaALaPersona(soloDueno, AreaPersonal.INSTRUCCION, DUENO, TODOS),
    ).toBe(DUENO);
  });
});
