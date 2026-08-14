/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Formularios y catálogos
 * Archivo: catalogos.service.spec.ts
 * Responsabilidad: Verificar RN-16, RN-17, RN-18, RF-058 y la traza de administración.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-08-05
 */

import { AccionAuditoria, type Zonal } from '@prisma/client';

import type { AuditoriaService } from '../../../common/auditoria/auditoria.service';
import {
  RecursoNoEncontradoError,
  ValidacionError,
} from '../../../common/errors/errores-dominio';
import type { CatalogosRepository } from '../infrastructure/catalogos.repository';
import { CatalogosService } from './catalogos.service';
import type { FormulariosService } from './formularios.service';

const CLIENTE = { marca: 'transaccion' };

const ZONALES = [
  { id: 1, codigo: 'DMQ', nombre: 'DMQ', esDmq: true, orden: 1, activo: true },
  {
    id: 2,
    codigo: 'EUGENIO_ESPEJO',
    nombre: 'Zonal Eugenio Espejo',
    esDmq: false,
    orden: 2,
    activo: true,
  },
] as Zonal[];

const FORMULARIO = {
  id: 8,
  codigo: 'INSP',
  nombre: 'INSPECCIONES',
  capturaLibrePunto: false,
  capturaLibreTipo: true,
};

interface Opciones {
  puntos?: { id: number; nombre: string }[];
  tipos?: { id: number; nombre: string }[];
  instituciones?: { id: number; sigla: string }[];
  usos?: number;
  activo?: boolean;
}

const armar = (opciones: Opciones = {}) => {
  const {
    puntos = [],
    tipos = [],
    instituciones = [],
    usos = 0,
    activo = true,
  } = opciones;

  const crearPunto = jest
    .fn()
    .mockImplementation((datos: { nombre: string; zonalId: number }) =>
      Promise.resolve({ id: 100, activo: true, ...datos }),
    );
  const actualizarPunto = jest
    .fn()
    .mockImplementation((id: number, datos: Record<string, unknown>) =>
      Promise.resolve({ id, nombre: 'Punto', zonalId: 2, activo, ...datos }),
    );
  const crearTipoControl = jest
    .fn()
    .mockImplementation((nombre: string) =>
      Promise.resolve({ id: 200, nombre, activo: true }),
    );
  const actualizarTipoControl = jest
    .fn()
    .mockImplementation((id: number, datos: Record<string, unknown>) =>
      Promise.resolve({ id, nombre: 'Tipo', activo, ...datos }),
    );
  const crearInstitucion = jest
    .fn()
    .mockImplementation((datos: { sigla: string; nombre: string }) =>
      Promise.resolve({ id: 300, activo: true, ...datos }),
    );
  const actualizarInstitucion = jest
    .fn()
    .mockImplementation((id: number, datos: Record<string, unknown>) =>
      Promise.resolve({
        id,
        sigla: 'AMC',
        nombre: 'Agencia',
        activo,
        ...datos,
      }),
    );

  // Las funciones simuladas que se pasan a expect() se conservan aparte del objeto:
  // tomarlas como `repositorio.metodo` las desligaría de su objeto.
  const puntosDeFormularioYZonal = jest.fn().mockResolvedValue([]);
  const vincularPunto = jest.fn().mockResolvedValue(undefined);
  const vincularTipoControl = jest.fn().mockResolvedValue(undefined);
  const vincularInstitucion = jest.fn().mockResolvedValue(undefined);
  const registrar = jest.fn().mockResolvedValue(undefined);

  const repositorio = {
    listarZonales: jest.fn().mockResolvedValue(ZONALES),
    buscarZonal: jest
      .fn()
      .mockImplementation((id: number) =>
        Promise.resolve(ZONALES.find((z) => z.id === id) ?? null),
      ),
    catalogosDeFormulario: jest
      .fn()
      .mockResolvedValue({ puntos: [], tiposControl: [], instituciones: [] }),
    puntosDeFormularioYZonal,
    nombresDePuntosDeZonal: jest.fn().mockResolvedValue(puntos),
    nombresDeTiposControl: jest.fn().mockResolvedValue(tipos),
    siglasDeInstituciones: jest.fn().mockResolvedValue(instituciones),
    buscarPunto: jest
      .fn()
      .mockResolvedValue({ id: 10, nombre: 'Punto', zonalId: 2, activo }),
    buscarTipoControl: jest
      .fn()
      .mockResolvedValue({ id: 20, nombre: 'Tipo', activo }),
    buscarInstitucion: jest
      .fn()
      .mockResolvedValue({ id: 30, sigla: 'AMC', nombre: 'Agencia', activo }),
    crearPunto,
    actualizarPunto,
    crearTipoControl,
    actualizarTipoControl,
    crearInstitucion,
    actualizarInstitucion,
    vincularPunto,
    vincularTipoControl,
    vincularInstitucion,
    contarOperativosConPunto: jest.fn().mockResolvedValue(usos),
    contarOperativosConTipoControl: jest.fn().mockResolvedValue(usos),
    contarOperativosConInstitucion: jest.fn().mockResolvedValue(usos),
    ejecutarEnTransaccion: jest
      .fn()
      .mockImplementation((operacion: (c: unknown) => Promise<unknown>) =>
        operacion(CLIENTE),
      ),
  } as unknown as CatalogosRepository;

  const formularios = {
    obtenerDefinicion: jest.fn().mockResolvedValue(FORMULARIO),
    verificarExisten: jest.fn().mockResolvedValue([]),
  } as unknown as FormulariosService;

  const auditoria = {
    registrar,
    compararCambios: jest
      .fn()
      .mockImplementation(
        (anterior: Record<string, unknown>, nuevo: Record<string, unknown>) =>
          Object.entries(nuevo)
            .filter(
              ([campo, valor]) => String(anterior[campo]) !== String(valor),
            )
            .map(([campo, valor]) => ({
              campo,
              valorAnterior: String(anterior[campo]),
              valorNuevo: String(valor),
            })),
      ),
  } as unknown as AuditoriaService;

  return {
    servicio: new CatalogosService(repositorio, formularios, auditoria),
    repositorio,
    formularios,
    registrar,
    crearPunto,
    actualizarPunto,
    crearTipoControl,
    vincularPunto,
    puntosDeFormularioYZonal,
  };
};

describe('CatalogosService · consulta', () => {
  it('RN-18 · devuelve las zonales completas', async () => {
    const { servicio } = armar();
    expect(await servicio.listarZonales()).toHaveLength(2);
  });

  it('RN-16 · un formulario sin delimitación devuelve catálogos vacíos, no el catálogo completo', async () => {
    const { servicio } = armar();
    const catalogos = await servicio.obtenerCatalogos('INSP');

    expect(catalogos.puntos).toEqual([]);
    expect(catalogos.tiposControl).toEqual([]);
    expect(catalogos.instituciones).toEqual([]);
  });

  it('caso 6 del plan · sin puntos mapeados la zonal sigue apareciendo', async () => {
    const { servicio } = armar();
    const catalogos = await servicio.obtenerCatalogos('INSP');

    expect(catalogos.puntos).toEqual([]);
    expect(catalogos.zonales).toHaveLength(2);
  });

  /** RN-20 es propiedad de cada catálogo: separada en dos banderas el 2026-08-11. */
  it('RN-20 · informa qué catálogo ofrece la captura libre', async () => {
    const { servicio } = armar();
    const catalogos = await servicio.obtenerCatalogos('INSP');

    expect(catalogos.capturaLibreTipo).toBe(true);
    // El insumo aprobado no ofrece ADICIONALES en el punto de ningún formulario.
    expect(catalogos.capturaLibrePunto).toBe(false);
  });

  it('RN-17 · los puntos se piden por formulario y zonal', async () => {
    const { servicio, puntosDeFormularioYZonal } = armar();
    await servicio.obtenerPuntos('INSP', 2);

    expect(puntosDeFormularioYZonal).toHaveBeenCalledWith(8, 2);
  });

  it('una zonal inexistente produce 404', async () => {
    const { servicio } = armar();
    await expect(servicio.obtenerPuntos('INSP', 99)).rejects.toBeInstanceOf(
      RecursoNoEncontradoError,
    );
  });
});

describe('CatalogosService · alta', () => {
  it('crea el punto y lo audita dentro de la transacción', async () => {
    const { servicio, registrar } = armar();

    await servicio.crearPunto({ nombre: '  Plaza Grande  ', zonalId: 2 }, 6);

    expect(registrar).toHaveBeenCalledWith(
      expect.objectContaining({
        entidad: 't_punto_encuentro',
        entidadId: 100,
        accion: AccionAuditoria.CREAR,
        usuario: 6,
      }),
      CLIENTE,
    );
  });

  it('recorta los espacios del nombre', async () => {
    const { servicio, crearPunto } = armar();
    await servicio.crearPunto({ nombre: '  Plaza Grande  ', zonalId: 2 }, 6);

    expect(crearPunto).toHaveBeenCalledWith(
      { nombre: 'Plaza Grande', zonalId: 2 },
      CLIENTE,
    );
  });

  it('RF-051 · vincula el punto a los formularios indicados, en la misma transacción', async () => {
    const { servicio, vincularPunto } = armar();
    await servicio.crearPunto(
      { nombre: 'Plaza Grande', zonalId: 2, formularioIds: [8] },
      6,
    );

    expect(vincularPunto).toHaveBeenCalledWith(100, [8], CLIENTE);
  });

  it('rechaza vincular a un formulario inexistente', async () => {
    const { servicio, formularios } = armar();
    (formularios.verificarExisten as jest.Mock).mockResolvedValue([99]);

    await expect(
      servicio.crearPunto(
        { nombre: 'Plaza Grande', zonalId: 2, formularioIds: [99] },
        6,
      ),
    ).rejects.toBeInstanceOf(ValidacionError);
  });

  it('rechaza el punto duplicado aunque cambien mayúsculas y acentos', async () => {
    const { servicio, crearPunto } = armar({
      puntos: [{ id: 1, nombre: 'Plaza Grande' }],
    });

    const fallo: unknown = await servicio
      .crearPunto({ nombre: 'PLAZA GRANDE', zonalId: 2 }, 6)
      .catch((error: unknown) => error);

    expect(fallo).toBeInstanceOf(ValidacionError);
    expect((fallo as ValidacionError).message).toContain('Plaza Grande');
    expect(crearPunto).not.toHaveBeenCalled();
  });

  it('rechaza el tipo de control duplicado por acentos', async () => {
    const { servicio } = armar({
      tipos: [{ id: 1, nombre: 'CONTROL DE EMISIÓN DE RUIDO' }],
    });

    await expect(
      servicio.crearTipoControl({ nombre: 'Control de emision de ruido' }, 6),
    ).rejects.toBeInstanceOf(ValidacionError);
  });

  it('admite un tipo de control que no choca con ninguno', async () => {
    const { servicio, crearTipoControl } = armar({
      tipos: [{ id: 1, nombre: 'CONTROL DE RUIDO' }],
    });

    await servicio.crearTipoControl({ nombre: 'Control de humo' }, 6);
    expect(crearTipoControl).toHaveBeenCalledWith('Control de humo', CLIENTE);
  });

  it('rechaza la institución con sigla ya registrada', async () => {
    const { servicio } = armar({ instituciones: [{ id: 1, sigla: 'AMC' }] });

    await expect(
      servicio.crearInstitucion({ sigla: 'amc', nombre: 'Agencia' }, 6),
    ).rejects.toBeInstanceOf(ValidacionError);
  });
});

describe('CatalogosService · modificación', () => {
  it('no escribe ni audita cuando nada cambia', async () => {
    const { servicio, actualizarPunto, registrar } = armar();

    await servicio.actualizarPunto(10, { nombre: 'Punto' }, 6);

    expect(actualizarPunto).not.toHaveBeenCalled();
    expect(registrar).not.toHaveBeenCalled();
  });

  it('audita el cambio de nombre con el valor anterior y el nuevo', async () => {
    const { servicio, registrar } = armar();

    await servicio.actualizarPunto(10, { nombre: 'Punto renombrado' }, 6);

    expect(registrar).toHaveBeenCalledWith(
      expect.objectContaining({
        entidad: 't_punto_encuentro',
        accion: AccionAuditoria.ACTUALIZAR,
        // La traza nombra la COLUMNA, no la propiedad del modelo.
        cambios: [
          {
            campo: 'pcto_nombre',
            valorAnterior: 'Punto',
            valorNuevo: 'Punto renombrado',
          },
        ],
      }),
      CLIENTE,
    );
  });

  it('un identificador inexistente produce 404', async () => {
    const { servicio, repositorio } = armar();
    (repositorio.buscarPunto as jest.Mock).mockResolvedValue(null);

    await expect(
      servicio.actualizarPunto(999, { nombre: 'Otro' }, 6),
    ).rejects.toBeInstanceOf(RecursoNoEncontradoError);
  });

  it('comprueba el duplicado también al mover el punto de zonal', async () => {
    // `uq_punto_nombre_zonal` es compuesto: la misma denominación en la zonal de
    // destino infringe la restricción igual que un renombrado.
    const { servicio, actualizarPunto } = armar({
      puntos: [{ id: 99, nombre: 'Punto' }],
    });

    await expect(
      servicio.actualizarPunto(10, { zonalId: 1 }, 6),
    ).rejects.toBeInstanceOf(ValidacionError);
    expect(actualizarPunto).not.toHaveBeenCalled();
  });
});

describe('CatalogosService · baja lógica (RF-058)', () => {
  it('caso 7 del plan · un tipo usado en cuadros históricos se desactiva, no se borra', async () => {
    const { servicio, registrar } = armar({ usos: 12 });

    const baja = await servicio.desactivarTipoControl(20, 6);

    expect(baja.registro.activo).toBe(false);
    expect(baja.usosHistoricos).toBe(12);
    expect(baja.mensaje).toContain('12 operativos anteriores');
    expect(registrar).toHaveBeenCalledWith(
      expect.objectContaining({ accion: AccionAuditoria.ELIMINAR }),
      CLIENTE,
    );
  });

  it('un valor sin uso TAMPOCO se borra', async () => {
    const { servicio } = armar({ usos: 0 });

    const baja = await servicio.desactivarPunto(10, 6);

    expect(baja.registro.activo).toBe(false);
    expect(baja.mensaje).toContain('no se eliminan');
  });

  it('concuerda el singular cuando hay un solo uso', async () => {
    const { servicio } = armar({ usos: 1 });
    const baja = await servicio.desactivarInstitucion(30, 6);

    expect(baja.mensaje).toContain('1 operativo anterior.');
  });

  it('repetir la baja no vuelve a escribir ni a auditar', async () => {
    const { servicio, registrar, actualizarPunto } = armar({ activo: false });

    const baja = await servicio.desactivarPunto(10, 6);

    expect(baja.mensaje).toContain('ya estaba fuera de uso');
    expect(actualizarPunto).not.toHaveBeenCalled();
    expect(registrar).not.toHaveBeenCalled();
  });
});
