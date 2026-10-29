/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Operativos
 * Archivo: operativos.repository.spec.ts
 * Responsabilidad: Fijar cómo se cuentan los operativos por formulario (el «N hoy» del registro).
 * Desarrollador: Jose Sosa
 * Fecha: 2026-10-16
 *
 * Una sola consulta agrupada con el MISMO filtro del listado: los activos, del día y visibles
 * para los roles. Si el conteo usara otro filtro, el «N hoy» del selector no coincidiría con
 * las filas de la tabla «Operativos de este formulario».
 */

import { RolDepartamental } from '@prisma/client';

import type { PrismaService } from '../../../prisma/prisma.service';
import { OperativosRepository } from './operativos.repository';

describe('OperativosRepository · conteo por formulario (2026-10-16)', () => {
  const FECHA = new Date(Date.UTC(2026, 9, 17));

  const montar = (
    grupos: { formularioId: number; _count: { _all: number } }[],
  ) => {
    const groupBy = jest.fn().mockResolvedValue(grupos);
    const repositorio = new OperativosRepository({
      operativo: { groupBy },
    } as unknown as PrismaService);
    return { repositorio, groupBy };
  };

  it('agrupa por formulario con el filtro del listado y devuelve un mapa id → total', async () => {
    const { repositorio, groupBy } = montar([
      { formularioId: 1, _count: { _all: 3 } },
      { formularioId: 8, _count: { _all: 1 } },
    ]);

    const conteo = await repositorio.contarPorFormulario({
      desde: FECHA,
      hasta: FECHA,
      visiblesPara: [RolDepartamental.DMIP_OPERATIVOS],
    });

    expect([...conteo]).toEqual([
      [1, 3],
      [8, 1],
    ]);
    expect(groupBy).toHaveBeenCalledWith({
      by: ['formularioId'],
      where: {
        activo: true,
        cuadro: { fecha: { gte: FECHA, lte: FECHA } },
        OR: [
          { creadoPorRol: { in: [RolDepartamental.DMIP_OPERATIVOS] } },
          {
            formulario: {
              roles: {
                some: { rol: { in: [RolDepartamental.DMIP_OPERATIVOS] } },
              },
            },
          },
        ],
      },
      _count: { _all: true },
    });
  });

  it('con la jornada entera visible no acota por rol', async () => {
    const { repositorio, groupBy } = montar([]);

    const conteo = await repositorio.contarPorFormulario({
      desde: FECHA,
      hasta: FECHA,
      visiblesPara: null,
    });

    expect(conteo.size).toBe(0);
    expect(groupBy).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { activo: true, cuadro: { fecha: { gte: FECHA, lte: FECHA } } },
      }),
    );
  });
});

describe('OperativosRepository · el secuencial sale del MÁXIMO, no del conteo (2026-10-28)', () => {
  const montar = (maximo: number | null) => {
    const aggregate = jest
      .fn()
      .mockResolvedValue({ _max: { secuencial: maximo } });
    const cliente = {
      operativo: { aggregate },
      $executeRaw: jest.fn().mockResolvedValue(1),
    } as unknown as Parameters<
      OperativosRepository['ultimoSecuencialDelFormulario']
    >[3];
    const repositorio = new OperativosRepository(
      {} as unknown as PrismaService,
    );
    return { repositorio, aggregate, cliente };
  };

  it('con IG-001…006 borrados y IG-007 vivo, el siguiente parte de 7 (no de 1)', async () => {
    const { repositorio, aggregate, cliente } = montar(7);

    expect(
      await repositorio.ultimoSecuencialDelFormulario(9, 246, false, cliente),
    ).toBe(7);
    expect(aggregate).toHaveBeenCalledWith({
      where: { cuadroId: 9, formularioId: 246, origenId: null },
      _max: { secuencial: true },
    });
  });

  it('toma el candado de la serie (cuadro, formulario) antes de leer el máximo', async () => {
    const { repositorio, aggregate, cliente } = montar(4);
    const candado = (cliente as unknown as { $executeRaw: jest.Mock })
      .$executeRaw;

    await repositorio.ultimoSecuencialDelFormulario(9, 246, false, cliente);

    expect(candado).toHaveBeenCalledTimes(1);
    // Plantilla etiquetada: los valores viajan como parámetros, no dentro del texto.
    const [plantilla, ...valores] = candado.mock.calls[0] as [
      TemplateStringsArray,
      ...unknown[],
    ];
    expect(plantilla.join('?')).toContain('pg_advisory_xact_lock');
    expect(valores).toEqual([9, 246]);
    expect(candado.mock.invocationCallOrder[0]).toBeLessThan(
      aggregate.mock.invocationCallOrder[0],
    );
  });

  it('sin operativos en la serie, es 0', async () => {
    const { repositorio, cliente } = montar(null);

    expect(
      await repositorio.ultimoSecuencialDelFormulario(9, 246, true, cliente),
    ).toBe(0);
  });

  it('la serie de la patrulla se mide por su prefijo', async () => {
    const { repositorio, aggregate, cliente } = montar(3);

    expect(
      await repositorio.ultimoSecuencialDelPrefijo(9, 243, 'IGNECU', cliente),
    ).toBe(3);
    expect(aggregate).toHaveBeenCalledWith({
      where: {
        cuadroId: 9,
        formularioId: 243,
        identificador: { startsWith: 'IGNECU-' },
      },
      _max: { secuencial: true },
    });
  });
});
