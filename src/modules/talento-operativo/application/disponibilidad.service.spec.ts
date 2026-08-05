/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Disponibilidad del personal
 * Archivo: disponibilidad.service.spec.ts
 * Responsabilidad: Verificar RN-30, INV-14 y el rango de las ausencias.
 * Desarrollador: Steven Matute
 * Fecha: 2026-08-05
 */

import {
  AccionAuditoria,
  EstadoDisponibilidad,
  type Disponibilidad,
  type Funcionario,
} from '@prisma/client';

import type { AuditoriaService } from '../../../common/auditoria/auditoria.service';
import {
  RecursoNoEncontradoError,
  ValidacionError,
} from '../../../common/errors/errores-dominio';
import type { DisponibilidadRepository } from '../infrastructure/disponibilidad.repository';
import { DisponibilidadService } from './disponibilidad.service';
import type { FuncionariosService } from './funcionarios.service';
import { aFechaUtc, seSolapan } from './reglas-personal';

const CLIENTE = { marca: 'transaccion' };
const dia = (texto: string): Date => aFechaUtc(texto) as Date;

const periodo = (parcial: Partial<Disponibilidad> = {}): Disponibilidad =>
  ({
    id: 1,
    funcionarioId: 1,
    conductorId: null,
    vehiculoId: null,
    estado: EstadoDisponibilidad.VACACIONES,
    desde: dia('2026-08-01'),
    hasta: dia('2026-08-15'),
    motivo: 'Vacaciones programadas',
    registradoPor: 6,
    creadoEn: new Date(),
    ...parcial,
  }) as Disponibilidad;

const armar = (existentes: Disponibilidad[] = []) => {
  const filas = [...existentes];

  const listarSolapados = jest
    .fn()
    .mockImplementation((funcionarioId: number, desde: Date, hasta: Date) =>
      Promise.resolve(
        filas.filter(
          (fila) =>
            fila.funcionarioId === funcionarioId &&
            seSolapan(
              { desde: fila.desde, hasta: fila.hasta },
              { desde, hasta },
            ),
        ),
      ),
    );

  const crear = jest
    .fn()
    .mockImplementation((datos: Partial<Disponibilidad>) =>
      Promise.resolve(periodo({ id: 50, ...datos })),
    );
  const eliminar = jest.fn().mockResolvedValue(periodo());
  const registrar = jest.fn().mockResolvedValue(undefined);

  const funcionariosAusentesEntre = jest
    .fn()
    .mockImplementation((desde: Date, hasta: Date, estados: string[]) =>
      Promise.resolve(
        new Set(
          filas
            .filter(
              (fila) =>
                estados.includes(fila.estado) &&
                seSolapan(
                  { desde: fila.desde, hasta: fila.hasta },
                  { desde, hasta },
                ),
            )
            .map((fila) => fila.funcionarioId as number),
        ),
      ),
    );

  const servicio = new DisponibilidadService(
    {
      listarDeFuncionario: jest.fn().mockResolvedValue(filas),
      listarSolapados,
      funcionariosAusentesEntre,
      buscarPorId: jest
        .fn()
        .mockImplementation((id: number) =>
          Promise.resolve(filas.find((fila) => fila.id === id) ?? null),
        ),
      crear,
      eliminar,
      ejecutarEnTransaccion: jest
        .fn()
        .mockImplementation((operacion: (c: unknown) => Promise<unknown>) =>
          operacion(CLIENTE),
        ),
    } as unknown as DisponibilidadRepository,
    {
      obtener: jest.fn().mockResolvedValue({ id: 1 } as Funcionario),
    } as unknown as FuncionariosService,
    { registrar } as unknown as AuditoriaService,
  );

  return { servicio, crear, eliminar, registrar };
};

const VACACIONES = {
  estado: EstadoDisponibilidad.VACACIONES,
  desde: dia('2026-08-01'),
  hasta: dia('2026-08-15'),
  motivo: 'Vacaciones programadas',
};

describe('DisponibilidadService · registro', () => {
  it('registra la ausencia y la audita dentro de la transacción', async () => {
    const { servicio, registrar } = armar();

    await servicio.registrar(1, VACACIONES, 6);

    expect(registrar).toHaveBeenCalledWith(
      expect.objectContaining({
        entidad: 't_disponibilidad',
        entidadId: 50,
        accion: AccionAuditoria.CREAR,
        usuario: 6,
      }),
      CLIENTE,
    );
  });

  it('LA TRAZA NO COPIA EL MOTIVO: puede describir una condición de salud', async () => {
    const { servicio, registrar } = armar();

    await servicio.registrar(
      1,
      {
        estado: EstadoDisponibilidad.REPOSO_MEDICO,
        desde: dia('2026-08-01'),
        hasta: dia('2026-08-05'),
        motivo: 'Cirugía programada',
      },
      6,
    );

    const [datos] = registrar.mock.calls[0] as [unknown];
    const traza = JSON.stringify(datos);
    expect(traza).not.toContain('Cirugía');
    expect(traza).toContain('REPOSO_MEDICO');
  });

  it('caso 2 del plan · INV-14 · rechaza el período solapado y dice cuál choca', async () => {
    const { servicio, crear } = armar([periodo()]);

    const fallo: unknown = await servicio
      .registrar(
        1,
        {
          estado: EstadoDisponibilidad.PERMISO,
          desde: dia('2026-08-10'),
          hasta: dia('2026-08-20'),
        },
        6,
      )
      .catch((error: unknown) => error);

    expect(fallo).toBeInstanceOf(ValidacionError);
    expect((fallo as ValidacionError).message).toContain('2026-08-01');
    expect(crear).not.toHaveBeenCalled();
  });

  it('admite un período consecutivo al anterior', async () => {
    const { servicio, crear } = armar([periodo()]);

    await servicio.registrar(
      1,
      {
        estado: EstadoDisponibilidad.PERMISO,
        desde: dia('2026-08-16'),
        hasta: dia('2026-08-20'),
      },
      6,
    );

    expect(crear).toHaveBeenCalled();
  });

  it('el solapamiento se comprueba por persona, no en general', async () => {
    const { servicio, crear } = armar([periodo({ funcionarioId: 2 })]);

    await servicio.registrar(1, VACACIONES, 6);

    expect(crear).toHaveBeenCalled();
  });

  it('caso 6 del plan · rechaza la fecha de fin anterior al inicio', async () => {
    const { servicio } = armar();

    await expect(
      servicio.registrar(
        1,
        {
          estado: EstadoDisponibilidad.PERMISO,
          desde: dia('2026-08-15'),
          hasta: dia('2026-08-01'),
        },
        6,
      ),
    ).rejects.toBeInstanceOf(ValidacionError);
  });

  it('admite la ausencia de un solo día', async () => {
    const { servicio, crear } = armar();

    await servicio.registrar(
      1,
      {
        estado: EstadoDisponibilidad.CALAMIDAD,
        desde: dia('2026-08-05'),
        hasta: dia('2026-08-05'),
      },
      6,
    );

    expect(crear).toHaveBeenCalled();
  });

  it('rechaza MANTENIMIENTO: no es una situación de personas', async () => {
    const { servicio } = armar();

    const fallo: unknown = await servicio
      .registrar(
        1,
        {
          estado: EstadoDisponibilidad.MANTENIMIENTO,
          desde: dia('2026-08-01'),
          hasta: dia('2026-08-05'),
        },
        6,
      )
      .catch((error: unknown) => error);

    expect(fallo).toBeInstanceOf(ValidacionError);
    expect((fallo as ValidacionError).message).toContain('VACACIONES');
  });

  it('el motivo vacío se guarda como nulo', async () => {
    const { servicio, crear } = armar();

    await servicio.registrar(1, { ...VACACIONES, motivo: '   ' }, 6);

    expect(crear).toHaveBeenCalledWith(
      expect.objectContaining({ motivo: null }),
      CLIENTE,
    );
  });
});

describe('DisponibilidadService · consulta (RN-30)', () => {
  it('devuelve solo identificadores, nunca el estado de cada persona', async () => {
    const { servicio } = armar([
      periodo(),
      periodo({ id: 2, funcionarioId: 3 }),
    ]);

    const ausentes = await servicio.ausentesEntre(
      dia('2026-08-05'),
      dia('2026-08-06'),
    );

    expect(ausentes).toBeInstanceOf(Set);
    expect([...ausentes].sort()).toEqual([1, 3]);
  });

  it('no excluye a quien está registrado como DISPONIBLE', async () => {
    const { servicio } = armar([
      periodo({ estado: EstadoDisponibilidad.DISPONIBLE }),
    ]);

    const ausentes = await servicio.ausentesEntre(
      dia('2026-08-05'),
      dia('2026-08-06'),
    );

    expect(ausentes.size).toBe(0);
  });

  it('excluye si la ausencia toca el día consultado, aunque empiece antes', async () => {
    const { servicio } = armar([periodo()]);

    expect(await servicio.estaAusente(1, dia('2026-08-15'))).toBe(true);
    expect(await servicio.estaAusente(1, dia('2026-08-16'))).toBe(false);
  });
});

describe('DisponibilidadService · retiro', () => {
  it('elimina el período y deja constancia de que existió', async () => {
    const { servicio, eliminar, registrar } = armar([periodo()]);

    await servicio.retirar(1, 1, 6);

    expect(eliminar).toHaveBeenCalledWith(1, CLIENTE);
    expect(registrar).toHaveBeenCalledWith(
      expect.objectContaining({ accion: AccionAuditoria.ELIMINAR }),
      CLIENTE,
    );
  });

  it('un período inexistente produce 404', async () => {
    const { servicio } = armar();

    await expect(servicio.retirar(1, 999, 6)).rejects.toBeInstanceOf(
      RecursoNoEncontradoError,
    );
  });

  it('NO retira el período de otra persona, aunque el identificador exista', async () => {
    // La ruta es /personal/:id/disponibilidad/:periodoId. Sin esta comprobación, un
    // identificador equivocado borraba la ausencia de otro funcionario y la traza no
    // decía nada del error.
    const { servicio, eliminar } = armar([periodo({ funcionarioId: 7 })]);

    await expect(servicio.retirar(1, 1, 6)).rejects.toBeInstanceOf(
      RecursoNoEncontradoError,
    );
    expect(eliminar).not.toHaveBeenCalled();
  });

  it('no retira un período que no es de una persona', async () => {
    const { servicio } = armar([periodo({ funcionarioId: null })]);

    await expect(servicio.retirar(1, 1, 6)).rejects.toBeInstanceOf(
      RecursoNoEncontradoError,
    );
  });
});
