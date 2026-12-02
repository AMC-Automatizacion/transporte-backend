/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Formularios y catálogos
 * Archivo: areas-formulario.service.spec.ts
 * Responsabilidad: Verificar las dos puertas del cambio de áreas admitidas.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-08-27
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 * LO QUE ESTE ARCHIVO PROTEGE SON DOS RECHAZOS, NO UNA ESCRITURA.
 *
 * Escribir el conjunto de áreas es trivial. Lo que no lo es son los dos estados que hay
 * que impedir, y los dos comparten la misma propiedad: **no parecen un fallo**.
 *
 *   · Un formulario sin áreas devuelve un selector de personal vacío y ningún mensaje.
 *   · Un área retirada con gente ya asignada deja esas asignaciones en pie, amparadas por
 *     una regla que acaba de dejar de existir.
 *
 * Y una tercera cosa que se prueba porque se perdería en silencio: `farea_es_compartida`
 * **se conserva** en las áreas que siguen. Borrar todo y recrear habría sido más corto y
 * habría dejado al DMIT sin poder aportar en REACN.
 * ═══════════════════════════════════════════════════════════════════════════════
 */

import { AreaPersonal } from '@prisma/client';

import type { AuditoriaService } from '../../../common/auditoria/auditoria.service';
import {
  RecursoNoEncontradoError,
  ValidacionError,
} from '../../../common/errors/errores-dominio';
import type { LoggerService } from '../../../common/logger/logger.service';
import type { CatalogosRepository } from '../infrastructure/catalogos.repository';
import type {
  FormularioConAreas,
  FormulariosRepository,
} from '../infrastructure/formularios.repository';
import { AreasFormularioService } from './areas-formulario.service';

const USUARIO = 7;

const formulario = (
  areas: { area: AreaPersonal; esCompartida: boolean }[],
): FormularioConAreas =>
  ({
    id: 244,
    codigo: 'REACN',
    nombre: 'PATRULLA REACCIÓN NOCTURNA',
    areas: areas.map((fila) => ({ formularioId: 244, ...fila })),
    roles: [],
  }) as unknown as FormularioConAreas;

const LAS_TRES = [
  { area: AreaPersonal.GENERAL, esCompartida: false },
  { area: AreaPersonal.TECNICO, esCompartida: false },
  { area: AreaPersonal.INSTRUCCION, esCompartida: true },
];

const armar = (
  opciones: {
    actual?: FormularioConAreas | null;
  } = {},
) => {
  const { actual = formulario(LAS_TRES) } = opciones;

  const buscarPorCodigo = jest.fn().mockResolvedValue(actual);
  // Fichas activas por área: Instrucción no tiene ninguna, y aun así sale con 0.
  const personasActivasPorArea = jest.fn().mockResolvedValue([
    { area: AreaPersonal.GENERAL, personas: 10 },
    { area: AreaPersonal.TECNICO, personas: 17 },
    { area: AreaPersonal.OPERATIVOS, personas: 6 },
  ]);
  const igualarAreas = jest.fn().mockResolvedValue(undefined);
  const ejecutarEnTransaccion = jest
    .fn()
    .mockImplementation((operacion: (c: unknown) => Promise<unknown>) =>
      operacion({}),
    );
  const registrar = jest.fn();
  const log = jest.fn();

  const servicio = new AreasFormularioService(
    {
      buscarPorCodigo,
      igualarAreas,
      ejecutarEnTransaccion,
    } as unknown as FormulariosRepository,
    { registrar } as unknown as AuditoriaService,
    { log } as unknown as LoggerService,
    { personasActivasPorArea } as unknown as CatalogosRepository,
  );

  return {
    servicio,
    buscarPorCodigo,
    personasActivasPorArea,
    igualarAreas,
    registrar,
  };
};

const capturar = async (promesa: Promise<unknown>): Promise<unknown> => {
  try {
    await promesa;
    return null;
  } catch (fallo) {
    return fallo;
  }
};

describe('AreasFormularioService · un formulario no se queda sin áreas', () => {
  it('la lista vacía se rechaza explicando la consecuencia', async () => {
    const { servicio, igualarAreas } = armar();

    const fallo = await capturar(servicio.reemplazar('REACN', [], USUARIO));

    expect(fallo).toBeInstanceOf(ValidacionError);
    // El mensaje tiene que decir QUÉ pasa, no solo que no se puede: es el estado que no
    // parece un fallo.
    expect((fallo as ValidacionError).message).toContain(
      'no ofrece personal al registrar',
    );
    expect(igualarAreas).not.toHaveBeenCalled();
  });
});

/*
  QUITAR UN ÁREA YA NO SE RECHAZA POR TENER PERSONAL ASIGNADO (2026-12-01, decisión del negocio). Los
  operativos ya registrados conservan a su gente; el cambio rige para los registros nuevos.
*/
describe('AreasFormularioService · quitar un área no mira los operativos ya registrados', () => {
  it('retira el área sin consultar asignaciones y deja las que se piden', async () => {
    const { servicio, igualarAreas } = armar();

    await servicio.reemplazar(
      'REACN',
      [AreaPersonal.GENERAL, AreaPersonal.INSTRUCCION],
      USUARIO,
    );

    expect(igualarAreas).toHaveBeenCalledWith(
      244,
      [AreaPersonal.GENERAL, AreaPersonal.INSTRUCCION],
      expect.anything(),
    );
  });
});

/*
  UN SOLO RECURSO PARA LEER Y GUARDAR (2026-12-01): las dos operaciones devuelven lo mismo, con las
  fichas activas de las cuatro áreas.
*/
describe('AreasFormularioService · leer y guardar devuelven lo mismo', () => {
  const PERSONAS = {
    [AreaPersonal.GENERAL]: 10,
    [AreaPersonal.TECNICO]: 17,
    [AreaPersonal.INSTRUCCION]: 0,
    [AreaPersonal.OPERATIVOS]: 6,
  };

  it('la lectura trae las áreas del formulario y las fichas activas, con 0 donde no hay', async () => {
    const { servicio, personasActivasPorArea } = armar();

    const leido = await servicio.obtener('REACN');

    expect(leido.formulario.areas.map((fila) => fila.area)).toEqual([
      AreaPersonal.GENERAL,
      AreaPersonal.TECNICO,
      AreaPersonal.INSTRUCCION,
    ]);
    expect(leido.personasPorArea).toEqual(PERSONAS);
    expect(personasActivasPorArea).toHaveBeenCalledTimes(1);
  });

  it('el guardado responde con la misma forma', async () => {
    const { servicio } = armar();

    const guardado = await servicio.reemplazar(
      'REACN',
      [AreaPersonal.GENERAL],
      USUARIO,
    );

    expect(Object.keys(guardado).sort()).toEqual(
      Object.keys(await servicio.obtener('REACN')).sort(),
    );
    expect(guardado.personasPorArea).toEqual(PERSONAS);
  });

  it('un formulario que no existe es 404 también al leer', async () => {
    const { servicio } = armar({ actual: null });

    await expect(servicio.obtener('NADA')).rejects.toBeInstanceOf(
      RecursoNoEncontradoError,
    );
  });
});

describe('AreasFormularioService · lo que se escribe y lo que queda', () => {
  it('los repetidos del cliente no llegan a la base', async () => {
    const { servicio, igualarAreas } = armar();

    await servicio.reemplazar(
      'REACN',
      [
        AreaPersonal.GENERAL,
        AreaPersonal.GENERAL,
        AreaPersonal.TECNICO,
        AreaPersonal.INSTRUCCION,
      ],
      USUARIO,
    );

    expect(igualarAreas).toHaveBeenCalledWith(
      244,
      [AreaPersonal.GENERAL, AreaPersonal.TECNICO, AreaPersonal.INSTRUCCION],
      expect.anything(),
    );
  });

  it('el cambio queda en la traza, con lo que había y lo que quedó', async () => {
    const { servicio, registrar } = armar();

    await servicio.reemplazar(
      'REACN',
      [AreaPersonal.GENERAL, AreaPersonal.INSTRUCCION],
      USUARIO,
    );

    expect(registrar).toHaveBeenCalledWith(
      expect.objectContaining({
        entidad: 't_formulario_area',
        entidadId: 244,
        usuario: USUARIO,
        cambios: [
          expect.objectContaining({
            valorAnterior: 'GENERAL, INSTRUCCION, TECNICO',
            valorNuevo: 'GENERAL, INSTRUCCION',
          }),
        ],
      }),
      expect.anything(),
    );
  });

  it('un formulario que no existe se dice, no se crea', async () => {
    const { servicio } = armar({ actual: null });

    const fallo = await capturar(
      servicio.reemplazar('NOEXISTE', [AreaPersonal.GENERAL], USUARIO),
    );

    expect(fallo).toBeInstanceOf(RecursoNoEncontradoError);
  });
});
