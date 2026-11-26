/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Formularios y catálogos
 * Archivo: configuracion-id-operativo.spec.ts
 * Responsabilidad: Probar la regla del tipo por defecto y la validación de la configuración del Id.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-18
 */

import {
  motivoDeRechazo,
  tipoPorDefecto,
  tiposActivos,
  type ConfiguracionIdOperativo,
  type ContextoConfiguracionId,
} from './configuracion-id-operativo';

const AMC = 371;
const PPNN = 374;
const ECU = 380;

const REGLA_7 = {
  criterio: 'INSTITUCIONES_EXACTAS' as const,
  institucionIds: [AMC],
  tipoSiCumple: 'IC',
  tipoEnOtroCaso: 'OC',
};

/** El formulario 7 tal como queda tras la migración: OC e IC, y {AMC} -> IC, si no -> OC. */
const FORMULARIO_7: ConfiguracionIdOperativo = {
  modo: 'TIPO_ELEGIBLE',
  tipos: [
    { codigo: 'OC', nombre: 'Operativo de Control', orden: 1, activo: true },
    { codigo: 'IC', nombre: 'Intervención de Control', orden: 2, activo: true },
  ],
  regla: REGLA_7,
};

const CONTEXTO: ContextoConfiguracionId = {
  nombreFormulario: 'OPERATIVOS E INTERVENCIONES DMIT-DMIP',
  numeraPorArea: false,
  institucionIds: [AMC, PPNN, ECU],
  prefijosDeOtros: ['OCF', 'OCPMO', 'OCAPMO', 'OCL', 'OCECU', 'IG', 'IT'],
  codigosEnUso: [],
};

describe('tipoPorDefecto · regla del tipo por defecto', () => {
  it('solo AMC propone IC', () => {
    expect(tipoPorDefecto(FORMULARIO_7, [AMC])).toBe('IC');
  });

  it('AMC + PPNN propone OC', () => {
    expect(tipoPorDefecto(FORMULARIO_7, [AMC, PPNN])).toBe('OC');
  });

  it('cualquier otra combinación propone OC: sin AMC, o sin instituciones', () => {
    expect(tipoPorDefecto(FORMULARIO_7, [PPNN])).toBe('OC');
    expect(tipoPorDefecto(FORMULARIO_7, [ECU, PPNN])).toBe('OC');
    expect(tipoPorDefecto(FORMULARIO_7, [])).toBe('OC');
  });

  it('el orden y los repetidos no cambian la propuesta', () => {
    expect(tipoPorDefecto(FORMULARIO_7, [AMC, AMC])).toBe('IC');
  });

  it('sin regla propone el primer tipo activo por orden', () => {
    expect(tipoPorDefecto({ ...FORMULARIO_7, regla: null }, [AMC])).toBe('OC');
  });

  it('si la regla apunta a un tipo inactivo, propone el primer activo', () => {
    const sinIc: ConfiguracionIdOperativo = {
      ...FORMULARIO_7,
      tipos: FORMULARIO_7.tipos.map((tipo) =>
        tipo.codigo === 'IC' ? { ...tipo, activo: false } : tipo,
      ),
    };
    expect(tipoPorDefecto(sinIc, [AMC])).toBe('OC');
  });

  it('un formulario de prefijo fijo no propone tipo', () => {
    expect(
      tipoPorDefecto({ modo: 'PREFIJO_FIJO', tipos: [], regla: null }, [AMC]),
    ).toBeNull();
  });

  it('los tipos activos salen por orden, sin los inactivos', () => {
    const lista = tiposActivos({
      tipos: [
        { codigo: 'IC', nombre: 'I', orden: 2, activo: true },
        { codigo: 'XX', nombre: 'X', orden: 0, activo: false },
        { codigo: 'OC', nombre: 'O', orden: 1, activo: true },
      ],
    }).map((tipo) => tipo.codigo);
    expect(lista).toEqual(['OC', 'IC']);
  });
});

describe('motivoDeRechazo · configuración del Id', () => {
  it('acepta la configuración del formulario 7', () => {
    expect(motivoDeRechazo(FORMULARIO_7, CONTEXTO)).toBeNull();
  });

  it('acepta siempre volver a prefijo fijo', () => {
    expect(
      motivoDeRechazo(
        { ...FORMULARIO_7, modo: 'PREFIJO_FIJO' },
        { ...CONTEXTO, numeraPorArea: true },
      ),
    ).toBeNull();
  });

  it('rechaza el tipo elegible en un formulario que numera por área', () => {
    expect(
      motivoDeRechazo(FORMULARIO_7, { ...CONTEXTO, numeraPorArea: true })
        ?.motivo,
    ).toBe('VALIDACION');
  });

  it('rechaza códigos inválidos o repetidos', () => {
    const invalido = {
      ...FORMULARIO_7,
      tipos: [{ codigo: 'oc', nombre: 'x', orden: 1, activo: true }],
    };
    expect(motivoDeRechazo(invalido, CONTEXTO)?.mensaje).toContain('«oc»');

    const repetido = {
      ...FORMULARIO_7,
      tipos: [FORMULARIO_7.tipos[0], FORMULARIO_7.tipos[0]],
    };
    expect(motivoDeRechazo(repetido, CONTEXTO)?.mensaje).toContain('repetido');
  });

  it('un código que usa otro formulario es un 409 de duplicado', () => {
    const rechazo = motivoDeRechazo(FORMULARIO_7, {
      ...CONTEXTO,
      prefijosDeOtros: ['OC'],
    });
    expect(rechazo?.motivo).toBe('DUPLICADO');
  });

  it('debe quedar al menos un tipo activo', () => {
    const ninguno: ConfiguracionIdOperativo = {
      ...FORMULARIO_7,
      tipos: FORMULARIO_7.tipos.map((tipo) => ({ ...tipo, activo: false })),
      regla: null,
    };
    expect(motivoDeRechazo(ninguno, CONTEXTO)?.mensaje).toBe(
      'Debe quedar al menos un tipo activo.',
    );
  });

  it('un tipo que ya llevan operativos no se quita (409), pero sí se desactiva', () => {
    const sinIc: ConfiguracionIdOperativo = {
      ...FORMULARIO_7,
      tipos: [FORMULARIO_7.tipos[0]],
      regla: null,
    };
    expect(
      motivoDeRechazo(sinIc, { ...CONTEXTO, codigosEnUso: ['IC'] })?.motivo,
    ).toBe('EN_USO');

    const icInactivo: ConfiguracionIdOperativo = {
      ...FORMULARIO_7,
      tipos: [
        FORMULARIO_7.tipos[0],
        { ...FORMULARIO_7.tipos[1], activo: false },
      ],
      regla: null,
    };
    expect(
      motivoDeRechazo(icInactivo, { ...CONTEXTO, codigosEnUso: ['IC'] }),
    ).toBeNull();
  });

  it('la regla solo propone tipos activos e instituciones del formulario', () => {
    const tipoInactivo: ConfiguracionIdOperativo = {
      ...FORMULARIO_7,
      tipos: [
        FORMULARIO_7.tipos[0],
        { ...FORMULARIO_7.tipos[1], activo: false },
      ],
    };
    expect(motivoDeRechazo(tipoInactivo, CONTEXTO)?.motivo).toBe('VALIDACION');

    const institucionAjena: ConfiguracionIdOperativo = {
      ...FORMULARIO_7,
      regla: { ...REGLA_7, institucionIds: [9999] },
    };
    expect(motivoDeRechazo(institucionAjena, CONTEXTO)?.mensaje).toContain(
      'no es de este formulario',
    );

    const sinInstituciones: ConfiguracionIdOperativo = {
      ...FORMULARIO_7,
      regla: { ...REGLA_7, institucionIds: [] },
    };
    expect(motivoDeRechazo(sinInstituciones, CONTEXTO)?.motivo).toBe(
      'VALIDACION',
    );
  });
});
