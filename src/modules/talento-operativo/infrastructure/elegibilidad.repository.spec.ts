import type { PrismaService } from '../../../prisma/prisma.service';
import {
  ElegibilidadRepository,
  unaVezPorRegistro,
} from './elegibilidad.repository';

/** Una asignación del día, con su registro y si el formulario es por zonas. */
const fila = (
  operativoId: number,
  grupoRegistro: string,
  cantidadPorZona: boolean,
  funcionarioId = 7,
) => ({
  funcionarioId,
  horaInicio: null,
  horaFin: null,
  operativo: {
    id: operativoId,
    identificador: `IG-0${operativoId}`,
    horaInicio: '08:00',
    horaFin: '16:30',
    duracionHoras: 8.5,
    grupoRegistro,
    formulario: { cantidadPorZona },
  },
});

describe('elegibilidad · un registro por zonas cuenta una vez (2026-10-28)', () => {
  it('los 14 identificadores de un registro del 8 son una sola asignación', () => {
    const filas = Array.from({ length: 14 }, (_, i) =>
      fila(30 + i, 'g-8', true),
    );
    expect(unaVezPorRegistro(filas)).toHaveLength(1);
  });

  it('dos registros distintos del 8 de la misma persona siguen siendo dos', () => {
    expect(
      unaVezPorRegistro([fila(1, 'g-a', true), fila(2, 'g-b', true)]),
    ).toHaveLength(2);
  });

  it('los demás formularios no cambian: cada asignación cuenta', () => {
    expect(
      unaVezPorRegistro([fila(1, 'g-5', false), fila(2, 'g-5', false)]),
    ).toHaveLength(2);
  });

  it('al editar un identificador del 8 se excluye su registro entero; contra otro formulario el cruce sigue', async () => {
    const findUnique = jest.fn().mockResolvedValue({
      grupoRegistro: 'g-8',
      formulario: { cantidadPorZona: true },
    });
    const findMany = jest.fn().mockResolvedValue([fila(90, 'g-otro', false)]);
    const repositorio = new ElegibilidadRepository({
      operativo: { findUnique },
      asignacionPersonal: { findMany },
    } as unknown as PrismaService);

    const antecedentes = await repositorio.asignacionesDelDia(
      [7],
      new Date('2026-10-29'),
      31,
    );

    const where = (
      findMany.mock.calls[0] as [
        { where: { operativo: Record<string, unknown> } },
      ]
    )[0].where.operativo;
    expect(where.id).toEqual({ not: 31 });
    expect(where.grupoRegistro).toEqual({ not: 'g-8' });
    // El operativo de otro formulario sigue siendo antecedente: ahí el cruce se mantiene.
    expect(antecedentes.map((a) => a.operativoId)).toEqual([90]);
  });

  it('al editar un operativo de otro formulario solo se excluye ese operativo', async () => {
    const findUnique = jest.fn().mockResolvedValue({
      grupoRegistro: 'g-5',
      formulario: { cantidadPorZona: false },
    });
    const findMany = jest.fn().mockResolvedValue([]);
    const repositorio = new ElegibilidadRepository({
      operativo: { findUnique },
      asignacionPersonal: { findMany },
    } as unknown as PrismaService);

    await repositorio.asignacionesDelDia([7], new Date('2026-10-29'), 31);

    const where = (
      findMany.mock.calls[0] as [
        { where: { operativo: Record<string, unknown> } },
      ]
    )[0].where.operativo;
    expect(where.grupoRegistro).toBeUndefined();
  });
});
