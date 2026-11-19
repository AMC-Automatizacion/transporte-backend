/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Aprobación por persona
 * Archivo: partes-vigentes.spec.ts
 * Responsabilidad: Fijar la atribución por persona, el estado compartido y la reapertura parcial
 *   con el caso OCECU-001-20-NOV-2026 (Camila de Instrucción, Bolaños de Operativos).
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-19
 */

import { RolDepartamental } from '@prisma/client';

import {
  departamentoDeLaAsignacion,
  departamentosDelOperativo,
  esDelDepartamento,
  esFormularioCompartido,
} from './atribucion';
import { aprobacionCompartida, detalleEnLinea } from './estado-compartido';
import { huellaDeParte, parteVigente } from './huella-parte';
import { partesDe, type OperativoParaPartes } from './partes-vigentes';

const OPS = RolDepartamental.DMIP_OPERATIVOS;
const INS = RolDepartamental.DMIP_INSPECCIONES;
const DMIT = RolDepartamental.DMIT_INSTRUCTOR;
const ECU = [{ rol: OPS }, { rol: DMIT }];
const REACN = [{ rol: INS }, { rol: DMIT }];
const FIJOS = [{ rol: OPS }];
const SIETE = [{ rol: DMIT }];

/** OCECU-001-20-NOV-2026: lo registró Operativos, con Camila (DMIT) y Bolaños (Operativos). */
const ocecu = (
  partes: Partial<
    Record<number, { estado: 'APROBADA' | 'DEVUELTA'; huella: string | null }>
  > = {},
  cambios: Partial<OperativoParaPartes> = {},
): OperativoParaPartes => ({
  id: 320,
  grupoRegistro: 'ocecu-001',
  creadoPorRol: OPS,
  horaInicio: '08:00',
  horaFin: '16:30',
  puntoEncuentroId: 7,
  puntoLibre: null,
  tipoControlId: 3,
  tipoLibre: null,
  tipoTransporte: 'COMPLETO',
  esMacrooperativo: false,
  zonales: [{ zonalId: 1 }],
  instituciones: [],
  tiposControl: [],
  personal: [
    {
      id: 338,
      funcionarioId: 154,
      horaInicio: null,
      horaFin: null,
      departamento: DMIT,
      aprobacionParte: partes[338]
        ? { ...partes[338], fecha: new Date('2026-11-19T15:05:00.000Z') }
        : null,
    },
    {
      id: 339,
      funcionarioId: 162,
      horaInicio: null,
      horaFin: null,
      departamento: OPS,
      aprobacionParte: partes[339]
        ? { ...partes[339], fecha: new Date('2026-11-19T14:21:00.000Z') }
        : null,
    },
  ],
  ...cambios,
});

/** La huella vigente de cada asignación del operativo, para simular «aprobó». */
const huellas = (operativo: OperativoParaPartes) => {
  const partes = partesDe([operativo], ECU);
  return {
    camila: (partes.get(338) as { huella: string }).huella,
    bolanos: (partes.get(339) as { huella: string }).huella,
  };
};

describe('atribución por persona (2026-11-19)', () => {
  it('el 4 y el 6 son compartidos; el 1 y el 7, no', () => {
    expect(esFormularioCompartido(ECU)).toBe(true);
    expect(esFormularioCompartido(REACN)).toBe(true);
    expect(esFormularioCompartido(FIJOS)).toBe(false);
    expect(esFormularioCompartido(SIETE)).toBe(false);
  });

  it('en un compartido la asignación es del área de la persona, no de quien registró', () => {
    const operativo = { creadoPorRol: OPS };
    expect(
      departamentoDeLaAsignacion({ departamento: DMIT }, operativo, ECU),
    ).toBe(DMIT);
    expect(
      departamentoDeLaAsignacion({ departamento: OPS }, operativo, ECU),
    ).toBe(OPS);
  });

  it('un área que no llena el formulario cae en quien registró el operativo', () => {
    expect(
      departamentoDeLaAsignacion(
        { departamento: INS },
        { creadoPorRol: OPS },
        ECU,
      ),
    ).toBe(OPS);
  });

  it('en un formulario no compartido todo es del único departamento (regresión)', () => {
    expect(
      departamentoDeLaAsignacion(
        { departamento: OPS },
        { creadoPorRol: DMIT },
        SIETE,
      ),
    ).toBe(DMIT);
    expect(
      esDelDepartamento({ creadoPorRol: OPS, personal: [] }, OPS, FIJOS),
    ).toBe(true);
    expect(
      esDelDepartamento({ creadoPorRol: OPS, personal: [] }, DMIT, FIJOS),
    ).toBe(false);
  });

  it('OCECU-001 entra en la jornada de Instrucción y en la de Operativos', () => {
    const operativo = ocecu();
    expect(departamentosDelOperativo(operativo, ECU)).toEqual([DMIT, OPS]);
    expect(esDelDepartamento(operativo, DMIT, ECU)).toBe(true);
    expect(esDelDepartamento(operativo, OPS, ECU)).toBe(true);
    expect(
      esDelDepartamento(
        { ...operativo, personal: [operativo.personal[1]] },
        DMIT,
        ECU,
      ),
    ).toBe(false);
  });
});

describe('estado del operativo compartido', () => {
  it('pendiente, aprobación parcial 1 de 2 y aprobado por todos', () => {
    const sinNada = ocecu();
    const h = huellas(sinNada);
    const lista = (o: OperativoParaPartes) => [...partesDe([o], ECU).values()];

    expect(aprobacionCompartida(lista(sinNada))?.texto).toBe(
      'Pendiente de aprobación',
    );

    const parcial = aprobacionCompartida(
      lista(ocecu({ 339: { estado: 'APROBADA', huella: h.bolanos } })),
    );
    expect(parcial).toMatchObject({
      estado: 'PARCIAL',
      aprobados: 1,
      total: 2,
    });
    expect(parcial?.texto).toBe('Aprobación parcial · 1 de 2');
    // 14:21 UTC = 09:21 en Quito.
    expect(detalleEnLinea(parcial!)).toBe(
      'DMIT · Instrucción: falta · DMIP · Unidad de Operativos: aprobó 09:21',
    );

    const todos = aprobacionCompartida(
      lista(
        ocecu({
          338: { estado: 'APROBADA', huella: h.camila },
          339: { estado: 'APROBADA', huella: h.bolanos },
        }),
      ),
    );
    expect(todos?.texto).toBe('Aprobado por todos');
  });

  it('un operativo de un solo departamento no tiene estado compartido', () => {
    const solo = ocecu({}, { personal: [ocecu().personal[1]] });
    expect(
      aprobacionCompartida([...partesDe([solo], ECU).values()]),
    ).toBeNull();
  });
});

describe('reapertura parcial por la huella', () => {
  const aprobadoPorTodos = () => {
    const h = huellas(ocecu());
    return ocecu({
      338: { estado: 'APROBADA', huella: h.camila },
      339: { estado: 'APROBADA', huella: h.bolanos },
    });
  };
  const vigentes = (o: OperativoParaPartes) => {
    const partes = partesDe([o], ECU);
    return {
      camila: partes.get(338)?.parte !== null,
      bolanos: partes.get(339)?.parte !== null,
    };
  };

  it('cambiar el turno de Camila reabre solo la parte de Instrucción', () => {
    const base = aprobadoPorTodos();
    const editado = {
      ...base,
      personal: [
        { ...base.personal[0], horaInicio: '09:00', horaFin: '16:00' },
        base.personal[1],
      ],
    };
    expect(vigentes(editado)).toEqual({ camila: false, bolanos: true });
  });

  it('agregar a otra persona de Operativos reabre solo la parte de Operativos', () => {
    const base = aprobadoPorTodos();
    const editado = {
      ...base,
      personal: [
        ...base.personal,
        {
          id: 340,
          funcionarioId: 170,
          horaInicio: null,
          horaFin: null,
          departamento: OPS,
          aprobacionParte: null,
        },
      ],
    };
    expect(vigentes(editado)).toEqual({ camila: true, bolanos: false });
  });

  it('cambiar el horario, el punto o el tipo de transporte reabre las dos partes', () => {
    const base = aprobadoPorTodos();
    expect(vigentes({ ...base, horaFin: '17:00' })).toEqual({
      camila: false,
      bolanos: false,
    });
    expect(vigentes({ ...base, puntoEncuentroId: 8 })).toEqual({
      camila: false,
      bolanos: false,
    });
    expect(vigentes({ ...base, tipoTransporte: 'PROPIOS_MEDIOS' })).toEqual({
      camila: false,
      bolanos: false,
    });
  });

  it('la huella no depende del orden de zonales e instituciones', () => {
    const a = huellaDeParte(
      { ...ocecu(), zonales: [{ zonalId: 1 }, { zonalId: 2 }] },
      { funcionarioId: 1, horaInicio: null, horaFin: null },
      [1, 2],
    );
    const b = huellaDeParte(
      { ...ocecu(), zonales: [{ zonalId: 2 }, { zonalId: 1 }] },
      { funcionarioId: 1, horaInicio: null, horaFin: null },
      [2, 1],
    );
    expect(a).toBe(b);
  });

  it('una parte sin huella (la migración) cuenta como vigente', () => {
    expect(parteVigente({ huella: null }, 'x')).toBe(true);
    expect(parteVigente({ huella: 'y' }, 'x')).toBe(false);
    expect(parteVigente(null, 'x')).toBe(false);
  });
});
