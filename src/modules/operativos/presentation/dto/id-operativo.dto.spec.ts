/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Operativos
 * Archivo: id-operativo.dto.spec.ts
 * Responsabilidad: Fijar el contrato del tipo de operativo en el alta, la edición y la vista previa.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-18
 *
 * El Id Operativo se asigna al crear y queda FIJO: editar con `tipoCodigo` o con el Id responde
 * 400 con el motivo. En el alta el tipo es opcional en la forma; que sea obligatorio en un
 * formulario de tipo elegible lo decide `IdOperativoService` contra la configuración.
 */

import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';

import {
  ActualizarOperativoDto,
  CrearOperativoDto,
  MENSAJE_ID_FIJO,
} from './operativo.dto';
import { ProximoIdentificadorDto } from './registro-por-zonas.dto';

const errores = (clase: new () => object, cuerpo: object): string[] =>
  validateSync(plainToInstance(clase, cuerpo), {
    whitelist: true,
    forbidNonWhitelisted: true,
  }).flatMap((error) => Object.values(error.constraints ?? {}));

const ALTA = {
  cuadroFecha: '2026-08-27',
  formularioCodigo: 'DMIT',
  zonalesIds: [1],
  puntoEncuentroId: 10,
  institucionesIds: [371],
};

describe('CrearOperativoDto · tipo de operativo (2026-11-18)', () => {
  it('admite el alta sin tipo (formularios de prefijo fijo)', () => {
    expect(errores(CrearOperativoDto, ALTA)).toEqual([]);
  });

  it('admite un código de tipo en mayúsculas', () => {
    expect(errores(CrearOperativoDto, { ...ALTA, tipoCodigo: 'IC' })).toEqual(
      [],
    );
  });

  it('rechaza un código con otra forma', () => {
    expect(errores(CrearOperativoDto, { ...ALTA, tipoCodigo: 'ic' })).toContain(
      'El tipo de operativo no es válido.',
    );
    expect(
      errores(CrearOperativoDto, { ...ALTA, tipoCodigo: 'OC-1' }),
    ).toContain('El tipo de operativo no es válido.');
  });
});

describe('ActualizarOperativoDto · el Id queda fijo (2026-11-18)', () => {
  it('editar sin tocar el tipo ni el Id es válido', () => {
    expect(errores(ActualizarOperativoDto, { version: 1 })).toEqual([]);
  });

  it.each(['tipoCodigo', 'identificador', 'prefijoUsado', 'secuencial'])(
    'enviar %s responde 400 con el motivo',
    (campo) => {
      expect(
        errores(ActualizarOperativoDto, { version: 1, [campo]: 'IC' }),
      ).toEqual([MENSAJE_ID_FIJO]);
    },
  );
});

describe('ProximoIdentificadorDto · vista previa con tipo (2026-11-18)', () => {
  it('con tipo no exige el tipo de personal', () => {
    expect(
      errores(ProximoIdentificadorDto, {
        fecha: '2026-08-27',
        formulario: 'DMIT',
        tipo: 'OC',
      }),
    ).toEqual([]);
  });

  it('2026-11-24 · sin tipo ni área también vale: el Id se muestra en todos los formularios (B7)', () => {
    expect(
      errores(ProximoIdentificadorDto, {
        fecha: '2026-08-27',
        formulario: 'INSP',
      }),
    ).toEqual([]);
  });
});
