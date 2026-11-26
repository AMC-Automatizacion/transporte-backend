/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Órdenes de servicio · firma en lote
 * Archivo: firma-lote.service.spec.ts
 * Responsabilidad: Fijar el avance, la independencia por orden, la idempotencia y que la clave no
 *                  quede en ningún registro.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-11
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { EstadoFirmaLoteItem } from '@prisma/client';

import type { LoggerService } from '../../../common/logger/logger.service';
import {
  FirmaRechazadaError,
  type SesionDeFirma,
} from '../infrastructure/firma-digital.client';
import type { FirmaLoteRepository } from '../infrastructure/firma-lote.repository';
import type {
  OrdenConOperativo,
  OrdenServicioRepository,
} from '../infrastructure/orden-servicio.repository';
import {
  codigoCorto,
  FirmaLoteService,
  MOTIVO_CLAVE_INCORRECTA,
  MOTIVO_INTERRUMPIDO,
} from './firma-lote.service';
import type { OrdenServicioService } from './orden-servicio.service';

const DIRECTOR = 5;
const CLAVE = 'clave-secreta-del-p12';
const SESION = {
  tokenAuth: 'tok',
  certificado: Buffer.from([1]),
  nombreArchivo: 'f.p12',
} as unknown as SesionDeFirma;

/** Un .p12 de prueba, autofirmado, con clave «secreta» (`infrastructure/fixtures`). */
const SESION_REAL = {
  tokenAuth: 'tok',
  certificado: readFileSync(
    join(__dirname, '..', 'infrastructure', 'fixtures', 'firma-prueba.p12'),
  ),
  nombreArchivo: 'firma-prueba.p12',
} as unknown as SesionDeFirma;

const orden = (id: number, parcial: Record<string, unknown> = {}) =>
  ({
    id,
    codigo: `OS-${id}`,
    vigente: true,
    firma: null,
    directorId: DIRECTOR,
    numeroAnio: 2026,
    numeroSecuencial: id,
    operativoId: 100 + id,
    funcionario: { apellidos: 'PÉREZ', nombres: `ANA ${id}` },
    plantilla: { departamento: 'DMIT_INSTRUCTOR' },
    operativo: {
      identificador: `OP-${id}`,
      tipoTransporte: 'COMPLETO',
      conductorId: 1,
      vehiculoId: 1,
    },
    ...parcial,
  }) as unknown as OrdenConOperativo;

/** Un lote en memoria con la misma forma que la tabla. */
function loteEnMemoria() {
  const items = new Map<
    number,
    { estado: EstadoFirmaLoteItem; motivo: string | null }
  >();
  let terminado = false;
  let enCurso = false;
  const repo = {
    loteEnCurso: jest.fn(() => Promise.resolve(enCurso ? 'L-1' : null)),
    crear: jest.fn((_u: number, ids: number[]) => {
      ids.forEach((id) => items.set(id, { estado: 'EN_COLA', motivo: null }));
      enCurso = true;
      terminado = false;
      return Promise.resolve('L-1');
    }),
    marcarItem: jest.fn(
      (
        _l: string,
        id: number,
        estado: EstadoFirmaLoteItem,
        motivo: string | null = null,
      ) => {
        items.set(id, { estado, motivo });
        return Promise.resolve();
      },
    ),
    cerrar: jest.fn(() => {
      terminado = true;
      enCurso = false;
      return Promise.resolve();
    }),
    buscar: jest.fn(() => Promise.resolve(null as unknown)),
    cerrarInterrumpidos: jest.fn().mockResolvedValue(0),
  };
  return {
    repo,
    items,
    estado: (id: number) => items.get(id)?.estado,
    terminado: () => terminado,
  };
}

function preparar(ordenes: OrdenConOperativo[]) {
  const lote = loteEnMemoria();
  const firmarUna = jest.fn().mockResolvedValue('DIRECTOR AMC');
  const ordenesServicio = {
    sesionDeFirma: jest.fn().mockResolvedValue(SESION),
    faltantesPorCodigo: jest.fn().mockResolvedValue(new Map()),
    motivoParaNoFirmar: jest.fn(
      (o: OrdenConOperativo, _f: unknown[], usuarioId: number) =>
        o.directorId !== usuarioId ? 'De otro Director.' : null,
    ),
    firmarUna,
  };
  const repositorioOrdenes = {
    buscarPorIds: jest.fn((ids: number[]) =>
      Promise.resolve(ordenes.filter((o) => ids.includes(o.id))),
    ),
    vigentesSinFirmaEnFecha: jest.fn().mockResolvedValue(ordenes),
    datosParaFirma: jest.fn().mockResolvedValue(
      new Map([
        [
          101,
          {
            horaInicio: '08:00',
            horaFin: '16:30',
            conductor: 'Kevin Andres Escaleras',
            placa: 'PMA-7895',
            turnos: new Map([[0, { horaInicio: '09:00', horaFin: '13:00' }]]),
          },
        ],
      ]),
    ),
  };
  const logger = { error: jest.fn(), warn: jest.fn(), log: jest.fn() };
  const servicio = new FirmaLoteService(
    lote.repo as unknown as FirmaLoteRepository,
    repositorioOrdenes as unknown as OrdenServicioRepository,
    ordenesServicio as unknown as OrdenServicioService,
    logger as unknown as LoggerService,
  );
  return { servicio, lote, firmarUna, ordenesServicio, logger };
}

describe('firma en lote', () => {
  it('firma todas, una a una, con el lote en la traza; al terminar cierra el lote', async () => {
    const { servicio, lote, firmarUna } = preparar([orden(1), orden(2)]);
    await servicio.procesar('L-1', [1, 2], SESION, CLAVE, DIRECTOR);

    expect(lote.estado(1)).toBe('FIRMADA');
    expect(lote.estado(2)).toBe('FIRMADA');
    expect(firmarUna).toHaveBeenCalledTimes(2);
    expect(firmarUna).toHaveBeenCalledWith(
      expect.objectContaining({ id: 1 }),
      SESION,
      CLAVE,
      DIRECTOR,
      'L-1',
    );
    expect(lote.terminado()).toBe(true);
  });

  it('una falla suelta no detiene a las demás', async () => {
    const { servicio, lote, firmarUna } = preparar([
      orden(1),
      orden(2),
      orden(3),
    ]);
    firmarUna
      .mockResolvedValueOnce('X')
      .mockRejectedValueOnce(new FirmaRechazadaError('Auth no respondió', 502))
      .mockResolvedValueOnce('X');
    await servicio.procesar('L-1', [1, 2, 3], SESION, CLAVE, DIRECTOR);

    expect(lote.estado(1)).toBe('FIRMADA');
    expect(lote.items.get(2)).toEqual({
      estado: 'FALLIDA',
      motivo: 'Auth no respondió',
    });
    expect(lote.estado(3)).toBe('FIRMADA');
  });

  it('clave incorrecta en la primera: el lote entero falla con ese motivo', async () => {
    const { servicio, lote, firmarUna } = preparar([orden(1), orden(2)]);
    firmarUna.mockRejectedValueOnce(
      new FirmaRechazadaError('Contraseña incorrecta', 400),
    );
    await servicio.procesar('L-1', [1, 2], SESION, CLAVE, DIRECTOR);

    expect(firmarUna).toHaveBeenCalledTimes(1);
    expect(lote.items.get(1)?.motivo).toBe('Contraseña incorrecta');
    expect(lote.items.get(2)).toEqual({
      estado: 'FALLIDA',
      motivo: 'Contraseña incorrecta',
    });
    expect(lote.terminado()).toBe(true);
  });

  it('idempotente: una ya firmada queda «ya firmada» y no se vuelve a firmar', async () => {
    const { servicio, lote, firmarUna } = preparar([
      orden(1, { firma: { certificado: 'X' } }),
      orden(2),
    ]);
    await servicio.procesar('L-1', [1, 2], SESION, CLAVE, DIRECTOR);

    expect(lote.estado(1)).toBe('YA_FIRMADA');
    expect(lote.estado(2)).toBe('FIRMADA');
    expect(firmarUna).toHaveBeenCalledTimes(1);
  });

  it('una que ya no se puede firmar (otro Director, o borrada) falla con su motivo', async () => {
    const { servicio, lote } = preparar([orden(1, { directorId: 99 })]);
    await servicio.procesar('L-1', [1, 2], SESION, CLAVE, DIRECTOR);

    expect(lote.items.get(1)).toEqual({
      estado: 'FALLIDA',
      motivo: 'De otro Director.',
    });
    expect(lote.items.get(2)).toEqual({
      estado: 'FALLIDA',
      motivo: 'Esta orden ya no existe.',
    });
  });

  it('iniciar abre la sesión antes de crear el lote: un problema de la firma responde de inmediato', async () => {
    const { servicio, lote, ordenesServicio } = preparar([orden(1)]);
    ordenesServicio.sesionDeFirma.mockRejectedValueOnce(
      new FirmaRechazadaError('Sin firma electrónica activa', 409),
    );
    await expect(
      servicio.iniciar([1], CLAVE, { usuarioId: DIRECTOR, tokenAuth: 'tok' }),
    ).rejects.toMatchObject({ statusCode: 409 });
    expect(lote.repo.crear).not.toHaveBeenCalled();
  });

  it('reintentar las fallidas es un lote nuevo; mientras uno corre no se abre otro (409)', async () => {
    const { servicio, lote } = preparar([orden(1), orden(2)]);
    const usuario = { usuarioId: DIRECTOR, tokenAuth: 'tok' };
    lote.repo.cerrar.mockImplementationOnce(() => new Promise(() => {}));

    const primero = await servicio.iniciar([1, 1, 2], CLAVE, usuario);
    expect(primero).toEqual({ loteId: 'L-1', total: 2 });
    await expect(servicio.iniciar([2], CLAVE, usuario)).rejects.toMatchObject({
      statusCode: 409,
    });
  });

  it('la clave no aparece en el lote, en sus ítems ni en la bitácora', async () => {
    const { servicio, lote, firmarUna, logger } = preparar([
      orden(1),
      orden(2),
    ]);
    firmarUna.mockRejectedValueOnce(new Error('fallo inesperado'));
    await servicio.iniciar([1, 2], CLAVE, {
      usuarioId: DIRECTOR,
      tokenAuth: 'tok',
    });
    await new Promise((listo) => setImmediate(listo));

    const registrado = JSON.stringify([
      lote.repo.crear.mock.calls,
      lote.repo.marcarItem.mock.calls,
      logger.error.mock.calls,
      logger.warn.mock.calls,
      logger.log.mock.calls,
    ]);
    expect(registrado).not.toContain(CLAVE);
    expect(logger.error).toHaveBeenCalled();
  });

  it('al arrancar cierra lo interrumpido con «vuelva a intentar»', async () => {
    const { servicio, lote } = preparar([]);
    lote.repo.cerrarInterrumpidos.mockResolvedValueOnce(1);
    await servicio.onModuleInit();
    expect(lote.repo.cerrarInterrumpidos).toHaveBeenCalledWith(
      MOTIVO_INTERRUMPIDO,
    );
  });

  it('pendientes: solo las propias, con su formato y si tienen transporte', async () => {
    const { servicio } = preparar([
      orden(1),
      orden(2, {
        operativo: {
          identificador: 'OP-2',
          tipoTransporte: 'COMPLETO',
          conductorId: null,
          vehiculoId: null,
        },
      }),
      orden(3, {
        operativo: {
          identificador: 'OP-3',
          tipoTransporte: 'PROPIOS_MEDIOS',
          conductorId: null,
          vehiculoId: null,
        },
      }),
      orden(4, { directorId: 99 }),
    ]);
    const lista = await servicio.pendientes(new Date(), DIRECTOR);

    expect(lista.map((p) => [p.ordenId, p.conTransporte])).toEqual([
      [1, true],
      [2, false],
      [3, true],
    ]);
    expect(lista[0]).toMatchObject({
      numeroOrden: 'AMC-OS-00000001-2026',
      funcionario: 'PÉREZ ANA 1',
      operativo: 'OP-1',
    });
    expect(lista[0].formato).toMatch(/DMIT/);
  });

  it('pendientes (2026-11-23): código corto, horario, conductor y placa de cada orden', async () => {
    const { servicio } = preparar([
      orden(1, {
        funcionarioId: 0,
        operativo: {
          identificador: 'OCPMO-001-24-NOV-2026',
          tipoTransporte: 'COMPLETO',
          conductorId: 1,
          vehiculoId: 1,
        },
      }),
      orden(2),
    ]);
    const [primera, segunda] = await servicio.pendientes(new Date(), DIRECTOR);

    // El turno propio de la persona manda sobre el horario del operativo.
    expect(primera).toMatchObject({
      operativoCorto: 'OCPMO-001',
      horario: '09H00 a 13H00',
      conductor: 'Kevin Andres Escaleras',
      placa: 'PMA-7895',
    });
    expect(segunda).toMatchObject({ conductor: null, placa: null });
    expect(codigoCorto('IGECU-001-24-NOV-2026')).toBe('IGECU-001');
  });

  it('clave incorrecta: 400 ANTES de crear el lote; no se firma ninguna (2026-11-23)', async () => {
    const { servicio, lote, firmarUna, ordenesServicio } = preparar([
      orden(1),
      orden(2),
    ]);
    ordenesServicio.sesionDeFirma.mockResolvedValue(SESION_REAL);

    await expect(
      servicio.iniciar([1, 2], 'mala', {
        usuarioId: DIRECTOR,
        tokenAuth: 'tok',
      }),
    ).rejects.toMatchObject({
      statusCode: 400,
      message: MOTIVO_CLAVE_INCORRECTA,
    });
    expect(lote.repo.crear).not.toHaveBeenCalled();
    expect(firmarUna).not.toHaveBeenCalled();
  });

  it('con la clave correcta del .p12 el lote se crea', async () => {
    const { servicio, lote, ordenesServicio } = preparar([orden(1)]);
    ordenesServicio.sesionDeFirma.mockResolvedValue(SESION_REAL);

    await expect(
      servicio.iniciar([1], 'secreta', {
        usuarioId: DIRECTOR,
        tokenAuth: 'tok',
      }),
    ).resolves.toEqual({ loteId: 'L-1', total: 1 });
    expect(lote.repo.crear).toHaveBeenCalledWith(DIRECTOR, [1]);
  });

  it('reintentar toma SOLO las fallidas del lote terminado', async () => {
    const { servicio, lote } = preparar([orden(1), orden(2), orden(3)]);
    lote.repo.buscar.mockResolvedValueOnce({
      id: 'L-0',
      usuarioId: DIRECTOR,
      terminadoEn: new Date(),
      items: [
        { ordenId: 1, estado: 'FIRMADA' },
        { ordenId: 2, estado: 'FALLIDA' },
        { ordenId: 3, estado: 'YA_FIRMADA' },
      ],
    });

    await expect(
      servicio.reintentar('L-0', CLAVE, {
        usuarioId: DIRECTOR,
        tokenAuth: 'tok',
      }),
    ).resolves.toEqual({ loteId: 'L-1', total: 1 });
    expect(lote.repo.crear).toHaveBeenCalledWith(DIRECTOR, [2]);
  });

  it('reintentar: lote ajeno 404; en curso o sin fallidas 409', async () => {
    const { servicio, lote } = preparar([]);
    const usuario = { usuarioId: DIRECTOR, tokenAuth: 'tok' };
    lote.repo.buscar.mockResolvedValueOnce({ id: 'L-0', usuarioId: 99 });
    await expect(
      servicio.reintentar('L-0', CLAVE, usuario),
    ).rejects.toMatchObject({
      statusCode: 404,
    });
    lote.repo.buscar.mockResolvedValueOnce({
      id: 'L-0',
      usuarioId: DIRECTOR,
      terminadoEn: null,
      items: [{ ordenId: 1, estado: 'FALLIDA' }],
    });
    await expect(
      servicio.reintentar('L-0', CLAVE, usuario),
    ).rejects.toMatchObject({
      statusCode: 409,
      code: 'FIRMA_LOTE_EN_CURSO',
    });
    lote.repo.buscar.mockResolvedValueOnce({
      id: 'L-0',
      usuarioId: DIRECTOR,
      terminadoEn: new Date(),
      items: [{ ordenId: 1, estado: 'FIRMADA' }],
    });
    await expect(
      servicio.reintentar('L-0', CLAVE, usuario),
    ).rejects.toMatchObject({
      statusCode: 409,
      code: 'FIRMA_LOTE_SIN_FALLIDAS',
    });
    expect(lote.repo.crear).not.toHaveBeenCalled();
  });

  it('el avance de un lote ajeno no existe (404)', async () => {
    const { servicio, lote } = preparar([]);
    lote.repo.buscar.mockResolvedValueOnce({ id: 'L-1', usuarioId: 99 });
    await expect(servicio.avance('L-1', DIRECTOR)).rejects.toMatchObject({
      statusCode: 404,
    });
  });
});
