/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Zonas de la ciudad
 * Archivo: zonas-ciudad.service.spec.ts
 * Responsabilidad: Fijar las reglas de la administración de las zonas de la ciudad.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-05
 */

import { Prisma, RolDepartamental, SectorCiudad } from '@prisma/client';

import { AuditoriaService } from '../../../common/auditoria/auditoria.service';
import {
  RecursoNoEncontradoError,
  ReglaNegocioError,
  ValidacionError,
} from '../../../common/errors/errores-dominio';
import { ZonasCiudadService } from './zonas-ciudad.service';

const AUTOR = { usuarioId: 5, rol: RolDepartamental.ADMINISTRADOR_DMIP };

const CONTEOS = {
  operativos: 0,
  tramosDesde: 0,
  tramosHacia: 0,
  registrosPrincipales: 0,
  formularios: 0,
  puntos: 0,
  funcionarios: 0,
  ubicaciones: 0,
  talleres: 0,
  trasladosDesde: 0,
  trasladosHacia: 0,
};

const zona = (
  cambios: Record<string, unknown> = {},
  conteos: Partial<typeof CONTEOS> = {},
  formularios: number[] = [],
) => ({
  id: 3,
  codigo: 'CALDERON',
  nombre: 'Zonal Calderón',
  esDmq: false,
  orden: 3,
  activo: true,
  sector: SectorCiudad.NORTE,
  _count: { ...CONTEOS, ...conteos },
  formularios: formularios.map((numero) => ({
    formulario: { numero, nombre: `F${numero}` },
  })),
  ...cambios,
});

const EXISTENTES = [
  { id: 3, nombre: 'Zonal Calderón', codigo: 'CALDERON', orden: 3 },
  { id: 11, nombre: 'DMQ', codigo: 'DMQ', orden: 11 },
];

const armar = (actual = zona()) => {
  const repositorio = {
    listar: jest.fn().mockResolvedValue([actual]),
    buscar: jest.fn().mockResolvedValue(actual),
    resumenes: jest.fn().mockResolvedValue(EXISTENTES),
    contarActivasSinDmq: jest.fn().mockResolvedValue(10),
    crear: jest.fn().mockResolvedValue({ ...actual, id: 12 }),
    actualizar: jest.fn().mockResolvedValue(actual),
    eliminar: jest.fn().mockResolvedValue(undefined),
    ejecutarEnTransaccion: jest.fn((trabajo: (c: unknown) => unknown) =>
      trabajo({}),
    ),
  };
  const auditoria = {
    registrar: jest.fn().mockResolvedValue(undefined),
    compararCambios: jest.fn(
      (anterior: Record<string, unknown>, nuevo: Record<string, unknown>) =>
        new AuditoriaService(null as never).compararCambios(anterior, nuevo),
    ),
  };
  const servicio = new ZonasCiudadService(
    repositorio as never,
    auditoria as never,
  );
  return { servicio, repositorio, auditoria };
};

describe('ZonasCiudadService', () => {
  describe('crear', () => {
    it('crea con el nombre en formato título, el código derivado y el último orden', async () => {
      const { servicio, repositorio, auditoria } = armar();

      await servicio.crear(
        { nombre: '  MATRIZ ', sector: SectorCiudad.CENTRO },
        AUTOR,
      );

      expect(repositorio.crear).toHaveBeenCalledWith(
        {
          codigo: 'MATRIZ',
          nombre: 'Matriz',
          sector: SectorCiudad.CENTRO,
          orden: 12,
        },
        expect.anything(),
      );
      expect(auditoria.registrar).toHaveBeenCalledWith(
        expect.objectContaining({
          entidad: 't_zonal',
          entidadId: 12,
          accion: 'CREAR',
          rol: RolDepartamental.ADMINISTRADOR_DMIP,
        }),
        expect.anything(),
      );
    });

    it('respeta el orden pedido', async () => {
      const { servicio, repositorio } = armar();
      await servicio.crear(
        { nombre: 'Matriz', sector: SectorCiudad.CENTRO, orden: 1 },
        AUTOR,
      );
      expect(repositorio.crear).toHaveBeenCalledWith(
        expect.objectContaining({ orden: 1 }),
        expect.anything(),
      );
    });

    it('rechaza un nombre que ya existe escrito de otra forma', async () => {
      const { servicio, repositorio } = armar();
      await expect(
        servicio.crear(
          { nombre: 'ZONAL CALDERON', sector: SectorCiudad.NORTE },
          AUTOR,
        ),
      ).rejects.toThrow('Ya existe la zona «Zonal Calderón»');
      expect(repositorio.crear).not.toHaveBeenCalled();
    });

    it('traduce el choque con el índice único al mismo 409', async () => {
      const { servicio, repositorio } = armar();
      repositorio.ejecutarEnTransaccion.mockRejectedValueOnce(
        new Prisma.PrismaClientKnownRequestError('único', {
          code: 'P2002',
          clientVersion: 'x',
        }),
      );
      await expect(
        servicio.crear(
          { nombre: 'Matriz', sector: SectorCiudad.CENTRO },
          AUTOR,
        ),
      ).rejects.toBeInstanceOf(ReglaNegocioError);
    });

    it('rechaza un nombre demasiado corto', async () => {
      const { servicio } = armar();
      await expect(
        servicio.crear({ nombre: ' a ', sector: SectorCiudad.SUR }, AUTOR),
      ).rejects.toBeInstanceOf(ValidacionError);
    });
  });

  describe('actualizar', () => {
    it('cambia el sector y deja la traza solo de lo que cambió', async () => {
      const { servicio, repositorio, auditoria } = armar();

      await servicio.actualizar(3, { sector: SectorCiudad.VALLE }, AUTOR);

      expect(repositorio.actualizar).toHaveBeenCalledWith(
        3,
        { sector: SectorCiudad.VALLE, orden: undefined },
        expect.anything(),
      );
      expect(auditoria.registrar).toHaveBeenCalledWith(
        expect.objectContaining({
          accion: 'ACTUALIZAR',
          cambios: [
            {
              campo: 'zona_sector',
              valorAnterior: 'NORTE',
              valorNuevo: 'VALLE',
            },
          ],
        }),
        expect.anything(),
      );
    });

    it('sin cambios no escribe ni audita', async () => {
      const { servicio, repositorio, auditoria } = armar();
      await servicio.actualizar(
        3,
        { nombre: 'zonal calderón', sector: SectorCiudad.NORTE },
        AUTOR,
      );
      expect(repositorio.actualizar).not.toHaveBeenCalled();
      expect(auditoria.registrar).not.toHaveBeenCalled();
    });

    it('el renombre no choca consigo misma', async () => {
      const { servicio, repositorio } = armar();
      await servicio.actualizar(3, { nombre: 'Calderón' }, AUTOR);
      expect(repositorio.actualizar).toHaveBeenCalledWith(
        3,
        expect.objectContaining({ nombre: 'Calderón' }),
        expect.anything(),
      );
    });

    it('el DMQ no se edita', async () => {
      const { servicio } = armar(
        zona({ id: 11, esDmq: true, nombre: 'DMQ', sector: null }),
      );
      await expect(
        servicio.actualizar(11, { sector: SectorCiudad.CENTRO }, AUTOR),
      ).rejects.toBeInstanceOf(ValidacionError);
    });

    it('una zona inexistente responde 404', async () => {
      const { servicio, repositorio } = armar();
      repositorio.buscar.mockResolvedValueOnce(null);
      await expect(
        servicio.actualizar(99, { orden: 2 }, AUTOR),
      ).rejects.toBeInstanceOf(RecursoNoEncontradoError);
    });
  });

  describe('desactivar', () => {
    it('se bloquea mientras un formulario la tenga activa', async () => {
      const { servicio, repositorio } = armar(zona({}, {}, [1, 4]));
      await expect(servicio.desactivar(3, AUTOR)).rejects.toThrow(
        'La usan los formularios 1, 4.',
      );
      expect(repositorio.actualizar).not.toHaveBeenCalled();
    });

    it('sin formularios activos se desactiva aunque la usen fichas', async () => {
      const { servicio, repositorio } = armar(zona({}, { funcionarios: 4 }));
      await servicio.desactivar(3, AUTOR);
      expect(repositorio.actualizar).toHaveBeenCalledWith(
        3,
        { activo: false },
        expect.anything(),
      );
    });

    it('una zona ya inactiva no se vuelve a escribir', async () => {
      const { servicio, repositorio } = armar(zona({ activo: false }));
      await servicio.desactivar(3, AUTOR);
      expect(repositorio.actualizar).not.toHaveBeenCalled();
    });
  });

  it('reactiva una zona inactiva', async () => {
    const { servicio, repositorio } = armar(zona({ activo: false }));
    await servicio.reactivar(3, AUTOR);
    expect(repositorio.actualizar).toHaveBeenCalledWith(
      3,
      { activo: true },
      expect.anything(),
    );
  });

  describe('eliminar', () => {
    it('elimina una zona sin uso y deja su nombre en la traza', async () => {
      const { servicio, repositorio, auditoria } = armar(
        zona({}, { trasladosDesde: 9 }),
      );
      await expect(servicio.eliminar(3, AUTOR)).resolves.toBe('Zonal Calderón');
      expect(repositorio.eliminar).toHaveBeenCalledWith(3, expect.anything());
      expect(auditoria.registrar).toHaveBeenCalledWith(
        expect.objectContaining({
          accion: 'ELIMINAR',
          cambios: [{ campo: 'zona_nombre', valorAnterior: 'Zonal Calderón' }],
        }),
        expect.anything(),
      );
    });

    it('con tramos de transporte no se elimina', async () => {
      const { servicio, repositorio } = armar(zona({}, { tramosHacia: 1 }));
      await expect(servicio.eliminar(3, AUTOR)).rejects.toThrow(
        'Ya se usó en operativos',
      );
      expect(repositorio.eliminar).not.toHaveBeenCalled();
    });
  });

  describe('listar', () => {
    it('cuenta los pares de la matriz que siguen con la regla general', async () => {
      const { servicio } = armar(
        zona({}, { trasladosDesde: 9, trasladosHacia: 5 }),
      );
      const [vista] = await servicio.listar();
      // 10 zonas activas sin el DMQ: 9 destinos y 9 orígenes posibles, 14 con tiempo propio.
      expect(vista.paresSinTiempo).toBe(4);
      expect(vista.desactivar.permitido).toBe(true);
      expect(vista.eliminar.permitido).toBe(true);
    });

    it('el DMQ y las inactivas no cuentan pares', async () => {
      const { servicio } = armar(zona({ activo: false }));
      const [vista] = await servicio.listar();
      expect(vista.paresSinTiempo).toBe(0);
      expect(vista.desactivar).toEqual({
        permitido: false,
        motivo: 'Ya está desactivada.',
      });
    });
  });
});
