/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Maestro de personal
 * Archivo: funcionarios.service.spec.ts
 * Responsabilidad: Verificar el alta, la modificación, la baja lógica y la traza.
 * Desarrollador: Steven Matute
 * Fecha: 2026-08-05
 *
 * Las cédulas de las pruebas se compusieron con el algoritmo de módulo 10. No
 * pertenecen a nadie: PV-02 sigue abierto y este módulo no inventa personal.
 */

import {
  AccionAuditoria,
  AreaPersonal,
  RolDepartamental,
  TipoContrato,
  type Funcionario,
} from '@prisma/client';

import type { AuditoriaService } from '../../../common/auditoria/auditoria.service';
import {
  RecursoNoEncontradoError,
  ValidacionError,
} from '../../../common/errors/errores-dominio';
import type { FuncionariosRepository } from '../infrastructure/funcionarios.repository';
import { FuncionariosService } from './funcionarios.service';

const CLIENTE = { marca: 'transaccion' };
const CEDULA = '1710034065';
const OTRA_CEDULA = '0926687856';

const funcionario = (parcial: Partial<Funcionario> = {}): Funcionario =>
  ({
    id: 1,
    cedula: CEDULA,
    apellidos: 'BENAVIDES',
    nombres: 'FERNANDO',
    telefono: '98 514 4231',
    cargo: 'Inspector',
    area: AreaPersonal.GENERAL,
    tipoContrato: TipoContrato.NOMBRAMIENTO,
    direccion: RolDepartamental.DMIP_INSPECCIONES,
    activo: true,
    creadoEn: new Date(),
    actualizadoEn: new Date(),
    ...parcial,
  }) as Funcionario;

const armar = (
  opciones: { existentes?: Funcionario[]; asignaciones?: number } = {},
) => {
  const { existentes = [], asignaciones = 0 } = opciones;
  const filas = [...existentes];

  const buscarPorId = jest
    .fn()
    .mockImplementation((id: number) =>
      Promise.resolve(filas.find((fila) => fila.id === id) ?? null),
    );
  const buscarPorCedula = jest
    .fn()
    .mockImplementation((cedula: string) =>
      Promise.resolve(filas.find((fila) => fila.cedula === cedula) ?? null),
    );
  const crear = jest
    .fn()
    .mockImplementation((datos: Partial<Funcionario>) =>
      Promise.resolve(funcionario({ id: 99, ...datos })),
    );
  const actualizar = jest
    .fn()
    .mockImplementation((id: number, cambios: Partial<Funcionario>) => {
      const indice = filas.findIndex((fila) => fila.id === id);
      filas[indice] = { ...filas[indice], ...cambios };
      return Promise.resolve(filas[indice]);
    });

  const registrar = jest.fn().mockResolvedValue(undefined);
  const compararCambios = jest
    .fn()
    .mockImplementation(
      (anterior: Record<string, unknown>, nuevo: Record<string, unknown>) =>
        Object.entries(nuevo)
          .filter(([campo, valor]) => String(anterior[campo]) !== String(valor))
          .map(([campo, valor]) => ({
            campo,
            valorAnterior: String(anterior[campo]),
            valorNuevo: String(valor),
          })),
    );

  const servicio = new FuncionariosService(
    {
      listar: jest.fn().mockResolvedValue(filas),
      listarPorAreas: jest.fn().mockResolvedValue(filas),
      buscarPorId,
      buscarPorCedula,
      crear,
      actualizar,
      contarAsignaciones: jest.fn().mockResolvedValue(asignaciones),
      ejecutarEnTransaccion: jest
        .fn()
        .mockImplementation((operacion: (c: unknown) => Promise<unknown>) =>
          operacion(CLIENTE),
        ),
    } as unknown as FuncionariosRepository,
    { registrar, compararCambios } as unknown as AuditoriaService,
  );

  return { servicio, crear, actualizar, registrar };
};

const NUEVO = {
  cedula: CEDULA,
  apellidos: 'benavides',
  nombres: 'fernando',
  telefono: '98 514 4231',
  cargo: 'Inspector',
  area: AreaPersonal.GENERAL,
  tipoContrato: TipoContrato.NOMBRAMIENTO,
  direccion: RolDepartamental.DMIP_INSPECCIONES,
};

describe('FuncionariosService · alta', () => {
  it('normaliza apellidos y nombres a mayúsculas, como el cuadro', () => {
    // El cuadro real escribe «BENAVIDES FERNANDO». Normalizar en el alta evita que la
    // matriz mezcle mayúsculas y minúsculas según quien haya digitado.
    const { servicio, crear } = armar();

    return servicio.crear(NUEVO, 6).then(() => {
      expect(crear).toHaveBeenCalledWith(
        expect.objectContaining({
          apellidos: 'BENAVIDES',
          nombres: 'FERNANDO',
        }),
        CLIENTE,
      );
    });
  });

  it('caso 1 del plan · rechaza la cédula repetida diciendo de quién es', async () => {
    const { servicio, crear } = armar({ existentes: [funcionario()] });

    const fallo: unknown = await servicio
      .crear(NUEVO, 6)
      .catch((error: unknown) => error);

    expect(fallo).toBeInstanceOf(ValidacionError);
    expect((fallo as ValidacionError).message).toContain('BENAVIDES FERNANDO');
    expect((fallo as ValidacionError).message).toContain('reactive su ficha');
    expect(crear).not.toHaveBeenCalled();
  });

  it('rechaza una cédula con dígito verificador incorrecto', async () => {
    const { servicio } = armar();

    await expect(
      servicio.crear({ ...NUEVO, cedula: '1710034066' }, 6),
    ).rejects.toBeInstanceOf(ValidacionError);
  });

  it('rechaza un teléfono que no puede serlo', async () => {
    const { servicio } = armar();

    await expect(
      servicio.crear({ ...NUEVO, telefono: 'llamar a la oficina' }, 6),
    ).rejects.toBeInstanceOf(ValidacionError);
  });

  it('el teléfono vacío se guarda como nulo, no como cadena vacía', async () => {
    const { servicio, crear } = armar();

    await servicio.crear({ ...NUEVO, telefono: '   ' }, 6);

    expect(crear).toHaveBeenCalledWith(
      expect.objectContaining({ telefono: null }),
      CLIENTE,
    );
  });

  it('audita el alta dentro de la transacción', async () => {
    const { servicio, registrar } = armar();

    await servicio.crear(NUEVO, 6);

    expect(registrar).toHaveBeenCalledWith(
      expect.objectContaining({
        entidad: 't_funcionario',
        entidadId: 99,
        accion: AccionAuditoria.CREAR,
        usuario: 6,
      }),
      CLIENTE,
    );
  });
});

describe('FuncionariosService · modificación', () => {
  it('no escribe ni audita cuando nada cambia', async () => {
    const { servicio, actualizar, registrar } = armar({
      existentes: [funcionario()],
    });

    await servicio.actualizar(1, { cargo: 'Inspector' }, 6);

    expect(actualizar).not.toHaveBeenCalled();
    expect(registrar).not.toHaveBeenCalled();
  });

  it('audita el cambio de cargo con su valor', async () => {
    const { servicio, registrar } = armar({ existentes: [funcionario()] });

    await servicio.actualizar(1, { cargo: 'Inspector General' }, 6);

    expect(registrar).toHaveBeenCalledWith(
      expect.objectContaining({
        cambios: [
          {
            campo: 'func_cargo',
            valorAnterior: 'Inspector',
            valorNuevo: 'Inspector General',
          },
        ],
      }),
      CLIENTE,
    );
  });

  it('LA TRAZA NO GUARDA EL TELÉFONO NI LA CÉDULA, solo que cambiaron', async () => {
    const { servicio, registrar } = armar({ existentes: [funcionario()] });

    await servicio.actualizar(1, { telefono: '99 111 2233' }, 6);

    const [datos] = registrar.mock.calls[0] as [{ cambios: unknown[] }];
    expect(datos.cambios).toEqual([
      {
        campo: 'func_telefono',
        valorAnterior: '[dato personal]',
        valorNuevo: '[dato personal]',
      },
    ]);
  });

  it('rechaza cambiar la cédula por la de otra ficha', async () => {
    const { servicio } = armar({
      existentes: [funcionario(), funcionario({ id: 2, cedula: OTRA_CEDULA })],
    });

    await expect(
      servicio.actualizar(1, { cedula: OTRA_CEDULA }, 6),
    ).rejects.toBeInstanceOf(ValidacionError);
  });

  it('un identificador inexistente produce 404', async () => {
    const { servicio } = armar();

    await expect(
      servicio.actualizar(999, { cargo: 'X' }, 6),
    ).rejects.toBeInstanceOf(RecursoNoEncontradoError);
  });
});

describe('FuncionariosService · baja lógica', () => {
  it('caso 3 del plan · la baja conserva la ficha y cuenta el histórico', async () => {
    const { servicio, registrar } = armar({
      existentes: [funcionario()],
      asignaciones: 14,
    });

    const baja = await servicio.desactivar(1, 6);

    expect(baja.funcionario.activo).toBe(false);
    expect(baja.operativosHistoricos).toBe(14);
    expect(baja.mensaje).toContain('14 operativos anteriores');
    expect(registrar).toHaveBeenCalledWith(
      expect.objectContaining({ accion: AccionAuditoria.ELIMINAR }),
      CLIENTE,
    );
  });

  it('sin histórico tampoco se elimina: la persona puede reingresar', async () => {
    const { servicio } = armar({ existentes: [funcionario()] });

    const baja = await servicio.desactivar(1, 6);

    expect(baja.funcionario.activo).toBe(false);
    expect(baja.mensaje).toContain('por si reingresa');
  });

  it('repetir la baja no vuelve a escribir ni a auditar', async () => {
    const { servicio, actualizar, registrar } = armar({
      existentes: [funcionario({ activo: false })],
    });

    const baja = await servicio.desactivar(1, 6);

    expect(baja.mensaje).toContain('ya estaba fuera del maestro');
    expect(actualizar).not.toHaveBeenCalled();
    expect(registrar).not.toHaveBeenCalled();
  });

  it('el reingreso devuelve la ficha al maestro', async () => {
    const { servicio, registrar } = armar({
      existentes: [funcionario({ activo: false })],
    });

    const reactivado = await servicio.reactivar(1, 6);

    expect(reactivado.activo).toBe(true);
    expect(registrar).toHaveBeenCalled();
  });

  it('reactivar a quien ya está activo no escribe nada', async () => {
    const { servicio, actualizar } = armar({ existentes: [funcionario()] });

    await servicio.reactivar(1, 6);

    expect(actualizar).not.toHaveBeenCalled();
  });
});
