/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Operativos
 * Archivo: id-operativo.service.spec.ts
 * Responsabilidad: Probar la validación del tipo y la composición del Id de tipo elegible.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-18
 */

import type { Prisma } from '@prisma/client';

import { ValidacionError } from '../../../common/errors/errores-dominio';
import type { FormulariosService } from '../../configuracion/application/formularios.service';
import type { ConfiguracionIdOperativo } from '../../configuracion/domain/configuracion-id-operativo';
import type { OperativosRepository } from '../infrastructure/operativos.repository';
import { GeneradorIdentificadorService } from './generador-identificador.service';
import { IdOperativoService } from './id-operativo.service';

const FORMULARIO_7: ConfiguracionIdOperativo = {
  modo: 'TIPO_ELEGIBLE',
  tipos: [
    { codigo: 'OC', nombre: 'Operativo de Control', orden: 1, activo: true },
    { codigo: 'IC', nombre: 'Intervención de Control', orden: 2, activo: true },
    { codigo: 'XC', nombre: 'Retirado', orden: 3, activo: false },
  ],
  regla: null,
};
const PREFIJO_FIJO: ConfiguracionIdOperativo = {
  modo: 'PREFIJO_FIJO',
  tipos: [],
  regla: null,
};
const NOMBRE = 'OPERATIVOS E INTERVENCIONES DMIT-DMIP';
const CLIENTE = {} as Prisma.TransactionClient;

/** `cuad_fecha` llega en UTC a medianoche, como en todo el sistema. */
const fechaUtc = (anio: number, mes: number, dia: number): Date =>
  new Date(Date.UTC(anio, mes - 1, dia));

const armar = () => {
  const contadores = new Map<string, number>();
  const siguienteNumeroDelContador = jest
    .fn()
    .mockImplementation(
      (clave: {
        formularioId: number;
        prefijo: string;
        fechaJornada: Date;
      }) => {
        const llave = `${clave.formularioId}|${clave.prefijo}|${clave.fechaJornada.toISOString()}`;
        const numero = (contadores.get(llave) ?? 0) + 1;
        contadores.set(llave, numero);
        return Promise.resolve(numero);
      },
    );
  const proximoNumeroSinReservar = jest.fn().mockResolvedValue(22);
  // El generador real: la fecha UTC se lleva a calendario local y el mes sale en castellano.
  const generador = new GeneradorIdentificadorService({} as FormulariosService);
  const servicio = new IdOperativoService(
    {
      siguienteNumeroDelContador,
      proximoNumeroSinReservar,
    } as unknown as OperativosRepository,
    generador,
  );
  return { servicio, siguienteNumeroDelContador, proximoNumeroSinReservar };
};

describe('IdOperativoService · tipo del registro', () => {
  const { servicio } = armar();

  it('en un formulario de tipo elegible devuelve el tipo activo elegido', () => {
    expect(servicio.tipoDelRegistro(FORMULARIO_7, 'IC', NOMBRE)).toBe('IC');
  });

  it('sin tipo en un formulario de tipo elegible responde 400 nombrando las opciones', () => {
    expect(() =>
      servicio.tipoDelRegistro(FORMULARIO_7, undefined, NOMBRE),
    ).toThrow(ValidacionError);
    expect(() =>
      servicio.tipoDelRegistro(FORMULARIO_7, undefined, NOMBRE),
    ).toThrow(
      'Elija el tipo de operativo: OC · Operativo de Control o IC · Intervención de Control.',
    );
  });

  it('un tipo inactivo o ajeno responde 400', () => {
    expect(() => servicio.tipoDelRegistro(FORMULARIO_7, 'XC', NOMBRE)).toThrow(
      'no está disponible',
    );
    expect(() => servicio.tipoDelRegistro(FORMULARIO_7, 'OCF', NOMBRE)).toThrow(
      ValidacionError,
    );
  });

  it('en un formulario de prefijo fijo no hay tipo, y enviarlo responde 400', () => {
    expect(
      servicio.tipoDelRegistro(PREFIJO_FIJO, undefined, 'FIJOS'),
    ).toBeNull();
    expect(() => servicio.tipoDelRegistro(PREFIJO_FIJO, 'OC', 'FIJOS')).toThrow(
      'usa un prefijo fijo',
    );
  });
});

describe('IdOperativoService · asignar (regla 1)', () => {
  it('compone <TIPO>-NNN-DD-MES-AAAA con la fecha del operativo', async () => {
    const { servicio } = armar();
    const id = await servicio.asignar(
      {
        formularioId: 245,
        tipoCodigo: 'IC',
        fechaJornada: fechaUtc(2026, 8, 27),
        cuadroId: 1,
      },
      CLIENTE,
    );
    expect(id).toEqual({
      prefijo: 'IC',
      secuencial: 1,
      identificador: 'IC-001-27-AGO-2026',
    });
  });

  it('OC e IC llevan contadores separados y cada fecha vuelve a 001', async () => {
    const { servicio } = armar();
    const asignar = (tipoCodigo: string, dia: number) =>
      servicio
        .asignar(
          {
            formularioId: 245,
            tipoCodigo,
            fechaJornada: fechaUtc(2026, 8, dia),
            cuadroId: dia,
          },
          CLIENTE,
        )
        .then((id) => id.identificador);

    expect(await asignar('OC', 27)).toBe('OC-001-27-AGO-2026');
    expect(await asignar('OC', 27)).toBe('OC-002-27-AGO-2026');
    expect(await asignar('IC', 27)).toBe('IC-001-27-AGO-2026');
    expect(await asignar('OC', 27)).toBe('OC-003-27-AGO-2026');
    expect(await asignar('OC', 28)).toBe('OC-001-28-AGO-2026');
    expect(await asignar('IC', 28)).toBe('IC-001-28-AGO-2026');
  });

  it('pide el número en la transacción del alta, por formulario, prefijo y fecha', async () => {
    const { servicio, siguienteNumeroDelContador } = armar();
    const fecha = fechaUtc(2026, 8, 27);
    await servicio.asignar(
      { formularioId: 245, tipoCodigo: 'OC', fechaJornada: fecha, cuadroId: 7 },
      CLIENTE,
    );
    expect(siguienteNumeroDelContador).toHaveBeenCalledWith(
      { formularioId: 245, prefijo: 'OC', fechaJornada: fecha, cuadroId: 7 },
      CLIENTE,
    );
  });

  it.each([
    [1, 'ENE'],
    [2, 'FEB'],
    [3, 'MAR'],
    [4, 'ABR'],
    [5, 'MAY'],
    [6, 'JUN'],
    [7, 'JUL'],
    [8, 'AGO'],
    [9, 'SEP'],
    [10, 'OCT'],
    [11, 'NOV'],
    [12, 'DIC'],
  ])('el mes %i se escribe %s', async (mes, abreviatura) => {
    const { servicio } = armar();
    const id = await servicio.asignar(
      {
        formularioId: 245,
        tipoCodigo: 'OC',
        fechaJornada: fechaUtc(2026, mes, 1),
        cuadroId: 1,
      },
      CLIENTE,
    );
    expect(id.identificador).toBe(`OC-001-01-${abreviatura}-2026`);
  });
});

describe('IdOperativoService · vista previa', () => {
  it('compone el próximo Id sin reservarlo', async () => {
    const { servicio, siguienteNumeroDelContador } = armar();
    const id = await servicio.vistaPrevia({
      formularioId: 245,
      tipoCodigo: 'OC',
      fechaJornada: fechaUtc(2026, 8, 27),
      cuadroId: null,
    });
    expect(id.identificador).toBe('OC-022-27-AGO-2026');
    expect(siguienteNumeroDelContador).not.toHaveBeenCalled();
  });
});
