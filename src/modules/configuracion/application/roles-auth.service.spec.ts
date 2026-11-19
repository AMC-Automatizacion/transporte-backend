/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Homologación de roles
 * Archivo: roles-auth.service.spec.ts
 * Responsabilidad: Verificar las decisiones de la correspondencia con Auth central.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-08-19
 *
 * SE PRUEBAN DECISIONES, NO MAQUETADO. Las cuatro que importan, y que de romperse no
 * darían un error visible sino un comportamiento silencioso y grave:
 *
 *   1. Un identificador repetido se rechaza. Sin esto, dos filas apuntarían al mismo rol
 *      de Auth con destinos distintos y el ingreso resolvería a una cualquiera.
 *   2. Los huecos se informan. Hoy `FUNCIONARIO` no tiene rol en Auth, y quien administra
 *      debe verlo en la pantalla, no descubrirlo cuando alguien no puede entrar.
 *   3. La baja AVISA si era la última de su rol. Desactivarla deja a ese perfil sin forma
 *      de entrar, y eso debe verse antes.
 *   4. Toda escritura queda auditada. Quien cambia quién es Director tiene que dejar rastro.
 */

import { RolDepartamental } from '@prisma/client';

import {
  ReglaNegocioError,
  RecursoNoEncontradoError,
  ValidacionError,
} from '../../../common/errors/errores-dominio';
import { RolesAuthService } from './roles-auth.service';

type Fila = {
  idAuth: number;
  nombreAuth: string;
  rol: RolDepartamental;
  subsistema: number;
  activo: boolean;
};

const fila = (cambios: Partial<Fila> = {}): Fila => ({
  idAuth: 53,
  nombreAuth: 'Transporte - Operativos',
  rol: RolDepartamental.DMIP_OPERATIVOS,
  subsistema: 11,
  activo: true,
  ...cambios,
});

describe('RolesAuthService', () => {
  const repositorio = {
    listar: jest.fn(),
    buscarPorIdAuth: jest.fn(),
    crear: jest.fn(),
    actualizar: jest.fn(),
    desactivar: jest.fn(),
    rolesSinCorrespondencia: jest.fn(),
    ejecutarEnTransaccion: jest.fn(),
  };
  const auditoria = { registrar: jest.fn() };
  // Auth sin leer, salvo en las pruebas que lo simulan (2026-11-12).
  const parametros = {
    obtenerTextoOpcional: jest.fn().mockResolvedValue('Transporte - '),
  };
  const authCentral = {
    listar: jest.fn(),
    buscar: jest.fn(),
  };

  const servicio = new RolesAuthService(
    repositorio as never,
    auditoria as never,
    parametros as never,
    authCentral as never,
  );

  beforeEach(() => {
    jest.clearAllMocks();
    // La transacción se ejecuta de verdad, con un cliente simulado: así la prueba
    // recorre el mismo camino que producción en lugar de uno paralelo.
    repositorio.ejecutarEnTransaccion.mockImplementation(
      (operacion: (cliente: unknown) => Promise<unknown>) => operacion({}),
    );
    authCentral.buscar.mockResolvedValue({
      disponible: false,
      motivo: 'sin configurar',
    });
  });

  it('informa qué roles del módulo no tienen rol en Auth', async () => {
    repositorio.listar.mockResolvedValue([fila()]);
    repositorio.rolesSinCorrespondencia.mockResolvedValue([
      RolDepartamental.FUNCIONARIO,
    ]);

    const panorama = await servicio.consultar();

    expect(panorama.sinCorrespondencia).toEqual([RolDepartamental.FUNCIONARIO]);
  });

  it('rechaza con 409 un identificador de Auth que ya está registrado', async () => {
    repositorio.buscarPorIdAuth.mockResolvedValue(fila());

    await expect(
      servicio.crear(1, RolDepartamental.ADMINISTRADOR_DMIP, {
        idAuth: 53,
        nombreAuth: 'Otro nombre',
        rol: RolDepartamental.DIRECTOR,
        subsistema: 11,
      }),
    ).rejects.toBeInstanceOf(ReglaNegocioError);

    expect(repositorio.crear).not.toHaveBeenCalled();
  });

  it('audita el alta dentro de la transacción', async () => {
    repositorio.buscarPorIdAuth.mockResolvedValue(null);
    repositorio.crear.mockResolvedValue(fila({ idAuth: 59 }));

    await servicio.crear(7, RolDepartamental.ADMINISTRADOR_DMIP, {
      idAuth: 59,
      nombreAuth: 'Transporte - Auditor',
      rol: RolDepartamental.DIRECTOR,
      subsistema: 11,
    });

    expect(auditoria.registrar).toHaveBeenCalledWith(
      expect.objectContaining({
        entidad: 't_rol_auth',
        entidadId: 59,
        accion: 'CREAR',
        usuario: 7,
      }),
      expect.anything(),
    );
  });

  it('avisa cuando la baja deja a un rol sin ninguna vía de acceso', async () => {
    repositorio.buscarPorIdAuth.mockResolvedValue(
      fila({ idAuth: 57, rol: RolDepartamental.DIRECTOR }),
    );
    repositorio.listar.mockResolvedValue([
      fila({ idAuth: 57, rol: RolDepartamental.DIRECTOR }),
    ]);
    repositorio.desactivar.mockResolvedValue(
      fila({ idAuth: 57, rol: RolDepartamental.DIRECTOR, activo: false }),
    );

    const { eraLaUnica } = await servicio.desactivar(
      1,
      RolDepartamental.ADMINISTRADOR_DMIP,
      57,
    );

    expect(eraLaUnica).toBe(true);
  });

  it('no avisa si el rol conserva otra correspondencia activa', async () => {
    repositorio.buscarPorIdAuth.mockResolvedValue(
      fila({ idAuth: 56, rol: RolDepartamental.DAF }),
    );
    repositorio.listar.mockResolvedValue([
      fila({ idAuth: 56, rol: RolDepartamental.DAF }),
      fila({ idAuth: 60, rol: RolDepartamental.DAF }),
    ]);
    repositorio.desactivar.mockResolvedValue(
      fila({ idAuth: 56, rol: RolDepartamental.DAF, activo: false }),
    );

    const { eraLaUnica } = await servicio.desactivar(
      1,
      RolDepartamental.ADMINISTRADOR_DMIP,
      56,
    );

    expect(eraLaUnica).toBe(false);
  });

  it('responde 404 al editar una correspondencia que no existe', async () => {
    repositorio.buscarPorIdAuth.mockResolvedValue(null);

    await expect(
      servicio.actualizar(1, RolDepartamental.ADMINISTRADOR_DMIP, 99, {
        activo: false,
      }),
    ).rejects.toBeInstanceOf(RecursoNoEncontradoError);
  });
});

/*
  ROLES DE AUTH DESDE SU BASE (2026-11-12): el listado de disponibles, el veredicto del id manual,
  el nombre que pone Auth y el departamento del Aprobador.
*/
describe('RolesAuthService · roles de Auth central (API, 2026-11-13)', () => {
  const TOKEN = 'token-del-administrador';
  const rolAuth = (id: number, nombre: string, subsistemaId = 11) => ({
    id,
    nombre,
    subsistemaId,
  });
  const armar = () => {
    const repositorio = {
      listar: jest.fn().mockResolvedValue([
        {
          idAuth: 53,
          nombreAuth: 'Transporte - Operativos',
          rol: RolDepartamental.DMIP_OPERATIVOS,
          subsistema: 11,
          activo: true,
        },
      ]),
      buscarPorIdAuth: jest.fn().mockResolvedValue(null),
      crear: jest.fn((datos: unknown) => Promise.resolve(datos)),
      actualizar: jest.fn(),
      ejecutarEnTransaccion: jest.fn(
        (operacion: (cliente: unknown) => Promise<unknown>) => operacion({}),
      ),
    };
    const authCentral = {
      listar: jest.fn().mockResolvedValue({
        disponible: true,
        datos: [
          rolAuth(53, 'Transporte - Operativos'),
          rolAuth(122, 'Transporte - Operativos Conductor'),
          rolAuth(126, 'Transporte - Aprobador Operativos'),
          rolAuth(40, 'Administrador SIGOC'),
          rolAuth(117, 'Ejecución (Dev) - Dir. Metrop. de Ejecución', 9),
          rolAuth(131, 'Transporte - Homónimo de otro subsistema', 12),
        ],
      }),
      buscar: jest.fn(),
    };
    const servicio = new RolesAuthService(
      repositorio as never,
      { registrar: jest.fn() } as never,
      { obtenerTextoOpcional: jest.fn().mockResolvedValue('') } as never,
      authCentral as never,
    );
    return { servicio, repositorio, authCentral };
  };
  const alta = (
    idAuth: number,
    rol: RolDepartamental = RolDepartamental.DAF,
  ) => ({
    idAuth,
    nombreAuth: 'escrito a mano',
    rol,
    subsistema: 11,
  });

  it('lista solo los de Transporte del subsistema 11, sin los ya mapeados, del más nuevo al más antiguo', async () => {
    const { servicio, authCentral } = armar();

    const disponibles = await servicio.disponibles(TOKEN);

    expect(authCentral.listar).toHaveBeenCalledWith(TOKEN, false);
    expect(disponibles).toEqual({
      disponible: true,
      motivo: null,
      roles: [
        { id: 126, nombre: 'Transporte - Aprobador Operativos' },
        { id: 122, nombre: 'Transporte - Operativos Conductor' },
      ],
    });
  });

  it('«Actualizar» pide saltar la caché', async () => {
    const { servicio, authCentral } = armar();

    await servicio.disponibles(TOKEN, true);

    expect(authCentral.listar).toHaveBeenCalledWith(TOKEN, true);
  });

  it('si Auth no se lee, lo dice y no lista nada', async () => {
    const { servicio, authCentral } = armar();
    authCentral.listar.mockResolvedValue({
      disponible: false,
      motivo: 'No se pudo leer la lista de roles de Auth central.',
    });

    expect(await servicio.disponibles(TOKEN)).toEqual({
      disponible: false,
      motivo: 'No se pudo leer la lista de roles de Auth central.',
      roles: [],
    });
  });

  it('el id manual: ya registrado, inexistente, de otro subsistema, sin prefijo o libre', async () => {
    const { servicio, repositorio, authCentral } = armar();

    repositorio.buscarPorIdAuth.mockResolvedValueOnce({
      idAuth: 53,
      nombreAuth: 'Transporte - Operativos',
      rol: RolDepartamental.DMIP_OPERATIVOS,
    });
    expect(await servicio.verificar(53, TOKEN)).toMatchObject({
      estado: 'registrado',
      rol: 'DMIP_OPERATIVOS',
    });

    authCentral.buscar.mockResolvedValueOnce({ disponible: true, datos: null });
    expect(await servicio.verificar(999, TOKEN)).toEqual({
      estado: 'inexistente',
    });

    authCentral.buscar.mockResolvedValueOnce({
      disponible: true,
      datos: rolAuth(123, 'Inspección - Admin', 12),
    });
    expect(await servicio.verificar(123, TOKEN)).toEqual({
      estado: 'otro-modulo',
      nombre: 'Inspección - Admin',
    });

    authCentral.buscar.mockResolvedValueOnce({
      disponible: true,
      datos: rolAuth(40, 'Administrador SIGOC'),
    });
    expect(await servicio.verificar(40, TOKEN)).toEqual({
      estado: 'sin-prefijo',
      nombre: 'Administrador SIGOC',
    });

    authCentral.buscar.mockResolvedValueOnce({
      disponible: true,
      datos: rolAuth(126, 'Transporte - Aprobador Operativos'),
    });
    expect(await servicio.verificar(126, TOKEN)).toEqual({
      estado: 'disponible',
      nombre: 'Transporte - Aprobador Operativos',
    });
    expect(authCentral.buscar).toHaveBeenLastCalledWith(TOKEN, 126);
  });

  it('al crear, el nombre es el de Auth y el Aprobador es el del departamento (2026-11-13)', async () => {
    const { servicio, repositorio, authCentral } = armar();
    authCentral.buscar.mockResolvedValue({
      disponible: true,
      datos: rolAuth(126, 'Transporte - Aprobador Operativos'),
    });

    await servicio.crear(
      1,
      RolDepartamental.ADMINISTRADOR,
      alta(126, RolDepartamental.APROBADOR_DMIP_OPERATIVOS),
      TOKEN,
    );

    expect(authCentral.buscar).toHaveBeenCalledWith(TOKEN, 126);
    expect(repositorio.crear).toHaveBeenCalledWith(
      expect.objectContaining({
        idAuth: 126,
        nombreAuth: 'Transporte - Aprobador Operativos',
        rol: 'APROBADOR_DMIP_OPERATIVOS',
      }),
      {},
    );
  });

  it('al guardar rechaza con 400 y su motivo: inexistente, otro subsistema, sin prefijo', async () => {
    const { servicio, repositorio, authCentral } = armar();

    await expect(
      servicio.crear(
        1,
        RolDepartamental.ADMINISTRADOR,
        alta(126, RolDepartamental.APROBADOR),
      ),
    ).rejects.toThrow('El rol Aprobador genérico se retiró');

    authCentral.buscar.mockResolvedValueOnce({ disponible: true, datos: null });
    await expect(
      servicio.crear(1, RolDepartamental.ADMINISTRADOR, alta(999), TOKEN),
    ).rejects.toThrow(ValidacionError);

    authCentral.buscar.mockResolvedValueOnce({
      disponible: true,
      datos: rolAuth(123, 'Inspección - Admin', 12),
    });
    await expect(
      servicio.crear(1, RolDepartamental.ADMINISTRADOR, alta(123), TOKEN),
    ).rejects.toThrow('es de otro subsistema de Auth');

    authCentral.buscar.mockResolvedValueOnce({
      disponible: true,
      datos: rolAuth(40, 'Administrador SIGOC'),
    });
    await expect(
      servicio.crear(1, RolDepartamental.ADMINISTRADOR, alta(40), TOKEN),
    ).rejects.toThrow('su nombre no empieza por «Transporte - »');

    expect(repositorio.crear).not.toHaveBeenCalled();
  });

  it('el duplicado se rechaza con 409 y el código propio', async () => {
    const { servicio, repositorio } = armar();
    repositorio.buscarPorIdAuth.mockResolvedValue({
      idAuth: 53,
      rol: RolDepartamental.DMIP_OPERATIVOS,
    });

    const error = await servicio
      .crear(1, RolDepartamental.ADMINISTRADOR, alta(53), TOKEN)
      .catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ReglaNegocioError);
    expect(error).toMatchObject({
      statusCode: 409,
      code: 'ROL_AUTH_YA_REGISTRADO',
    });
  });

  it('si Auth no se lee al guardar, guarda con el control de duplicados y el nombre escrito', async () => {
    const { servicio, repositorio, authCentral } = armar();
    authCentral.buscar.mockResolvedValue({
      disponible: false,
      motivo: 'caído',
    });

    await servicio.crear(1, RolDepartamental.ADMINISTRADOR, alta(140), TOKEN);

    expect(repositorio.crear).toHaveBeenCalledWith(
      expect.objectContaining({ idAuth: 140, nombreAuth: 'escrito a mano' }),
      {},
    );
  });
});
