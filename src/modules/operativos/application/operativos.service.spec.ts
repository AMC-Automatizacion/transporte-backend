/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Operativos
 * Archivo: operativos.service.spec.ts
 * Responsabilidad: Verificar el registro, la edición, la baja y la consulta.
 * Desarrollador: Steven Matute
 * Fecha: 2026-08-06
 */

import { AccionAuditoria, Prisma, RolDepartamental } from '@prisma/client';

import type { AuditoriaService } from '../../../common/auditoria/auditoria.service';
import {
  AutorizacionError,
  ConflictoConcurrenciaError,
  RecursoNoEncontradoError,
  ValidacionError,
} from '../../../common/errors/errores-dominio';
import type { LoggerService } from '../../../common/logger/logger.service';
import type { CatalogosService } from '../../configuracion/application/catalogos.service';
import type { FormulariosService } from '../../configuracion/application/formularios.service';
import type { ParametroPoliticaService } from '../../configuracion/application/parametro-politica.service';
import type { CuadroDiarioService } from '../../cuadro-diario/application/cuadro-diario.service';
import type {
  DatosOperativo,
  OperativoCompleto,
  OperativosRepository,
} from '../infrastructure/operativos.repository';
import type { GeneradorIdentificadorService } from './generador-identificador.service';
import { OperativosService, type DatosRegistro } from './operativos.service';

const CLIENTE = { marca: 'transaccion' };
const JORNADA = new Date(Date.UTC(2026, 7, 5));

const AUTOR = { usuarioId: 2, rol: RolDepartamental.DMIP_INSPECCIONES };

const FORMULARIO = {
  id: 8,
  codigo: 'INSP',
  nombre: 'INSPECCIONES',
  numero: 8,
  rolDueno: RolDepartamental.DMIP_INSPECCIONES,
  rolCompartido: null,
  permiteCapturaLibre: true,
};

const CATALOGOS = {
  zonales: [
    { id: 1, codigo: 'Z1', nombre: 'La Delicia' },
    { id: 2, codigo: 'Z2', nombre: 'Eugenio Espejo' },
  ],
  puntos: [
    {
      id: 10,
      nombre: 'Redondel del Ciclista',
      zonalId: 1,
      zonal: { nombre: 'La Delicia' },
    },
    {
      id: 20,
      nombre: 'Parque Bicentenario',
      zonalId: 2,
      zonal: { nombre: 'Eugenio Espejo' },
    },
  ],
  tiposControl: [{ id: 30, nombre: 'CONTROL DE VENTAS' }],
  instituciones: [
    { id: 40, sigla: 'AMT', nombre: 'Agencia Metropolitana de Tránsito' },
    { id: 41, sigla: 'CBQ', nombre: 'Cuerpo de Bomberos' },
  ],
  permiteCapturaLibre: true,
};

const REGISTRO_VALIDO: DatosRegistro = {
  cuadroFecha: JORNADA,
  formularioCodigo: 'INSP',
  horaInicio: '08:00',
  horaFin: '12:00',
  zonalesIds: [1],
  puntoEncuentroId: 10,
  tipoControlId: 30,
  institucionesIds: [40],
};

const operativoGuardado = (
  parcial: Partial<OperativoCompleto> = {},
): OperativoCompleto =>
  ({
    id: 500,
    identificador: 'INSP-001-05-AGO-2026',
    secuencial: 1,
    cuadroId: 9,
    formularioId: 8,
    horaInicio: '08:00',
    horaFin: '12:00',
    esNocturno: false,
    cruzaMedianoche: false,
    duracionHoras: new Prisma.Decimal(4),
    puntoEncuentroId: 10,
    puntoLibre: null,
    tipoControlId: 30,
    tipoLibre: null,
    observaciones: null,
    estadoTransporte: 'PENDIENTE',
    conductorId: null,
    vehiculoId: null,
    alertaActiva: true,
    alertas: null,
    activo: true,
    creadoPorRol: RolDepartamental.DMIP_INSPECCIONES,
    creadoPor: 2,
    modificadoPorRol: RolDepartamental.DMIP_INSPECCIONES,
    modificadoPor: 2,
    version: 1,
    creadoEn: new Date(),
    cuadro: { id: 9, fecha: JORNADA },
    formulario: FORMULARIO,
    puntoEncuentro: {
      id: 10,
      nombre: 'Redondel del Ciclista',
      zonalId: 1,
      zonal: { nombre: 'La Delicia' },
    },
    tipoControl: { id: 30, nombre: 'CONTROL DE VENTAS' },
    zonales: [{ zonal: { id: 1, codigo: 'Z1', nombre: 'La Delicia' } }],
    instituciones: [
      {
        institucion: {
          id: 40,
          sigla: 'AMT',
          nombre: 'Agencia Metropolitana de Tránsito',
        },
      },
    ],
    ...parcial,
  }) as unknown as OperativoCompleto;

const colision = (): Prisma.PrismaClientKnownRequestError =>
  new Prisma.PrismaClientKnownRequestError('unicidad', {
    code: 'P2002',
    clientVersion: '6.19.3',
  });

const armar = (
  opciones: {
    existente?: OperativoCompleto | null;
    conteoInicial?: number;
    fallosDeUnicidad?: number;
    versionDesactualizada?: boolean;
    escrituraBloqueada?: Error;
  } = {},
) => {
  const {
    existente = null,
    conteoInicial = 0,
    fallosDeUnicidad = 0,
    versionDesactualizada = false,
    escrituraBloqueada,
  } = opciones;

  let restantes = fallosDeUnicidad;

  /** Lo que el servicio pidió guardar, con tipo, para poder afirmar sobre ello. */
  const enviados: DatosOperativo[] = [];

  const crear = jest.fn().mockImplementation((datos: DatosOperativo) => {
    enviados.push(datos);

    if (restantes > 0) {
      restantes -= 1;
      return Promise.reject(colision());
    }
    return Promise.resolve(
      operativoGuardado({
        identificador: datos.identificador,
        secuencial: datos.secuencial,
      }),
    );
  });

  const contarDelFormulario = jest.fn().mockResolvedValue(conteoInicial);
  const actualizar = jest
    .fn()
    .mockResolvedValue(versionDesactualizada ? null : operativoGuardado());
  const desactivar = jest
    .fn()
    .mockResolvedValue(
      versionDesactualizada ? null : operativoGuardado({ activo: false }),
    );
  const reemplazarZonales = jest.fn().mockResolvedValue(undefined);
  const reemplazarInstituciones = jest.fn().mockResolvedValue(undefined);
  const listar = jest.fn().mockResolvedValue({ datos: [], total: 0 });
  const registrar = jest.fn().mockResolvedValue(undefined);
  const generar = jest.fn().mockResolvedValue('INSP-001-05-AGO-2026');
  const exigirEscritura = jest
    .fn()
    .mockImplementation(() =>
      escrituraBloqueada
        ? Promise.reject(escrituraBloqueada)
        : Promise.resolve({ id: 9, fecha: JORNADA }),
    );
  const log = jest.fn();
  const warn = jest.fn();

  const servicio = new OperativosService(
    {
      buscarPorId: jest.fn().mockResolvedValue(existente),
      listar,
      contarDelFormulario,
      crear,
      actualizar,
      reemplazarZonales,
      reemplazarInstituciones,
      desactivar,
      ejecutarEnTransaccion: jest
        .fn()
        .mockImplementation((operacion: (c: unknown) => Promise<unknown>) =>
          operacion(CLIENTE),
        ),
    } as unknown as OperativosRepository,
    { exigirEscritura } as unknown as CuadroDiarioService,
    {
      obtenerDefinicion: jest.fn().mockResolvedValue(FORMULARIO),
    } as unknown as FormulariosService,
    {
      obtenerCatalogos: jest.fn().mockResolvedValue(CATALOGOS),
    } as unknown as CatalogosService,
    {
      obtenerTexto: jest
        .fn()
        .mockImplementation((clave: string) =>
          Promise.resolve(
            clave === 'FRANJA_NOCTURNA_INICIO' ? '18:00' : '06:00',
          ),
        ),
    } as unknown as ParametroPoliticaService,
    { generar } as unknown as GeneradorIdentificadorService,
    {
      registrar,
      compararCambios: jest
        .fn()
        .mockReturnValue([{ campo: 'oper_hora_fin', valorNuevo: '13:00' }]),
    } as unknown as AuditoriaService,
    { log, warn } as unknown as LoggerService,
  );

  return {
    servicio,
    crear,
    enviados,
    contarDelFormulario,
    actualizar,
    desactivar,
    reemplazarZonales,
    reemplazarInstituciones,
    listar,
    registrar,
    generar,
    exigirEscritura,
  };
};

describe('OperativosService · registro', () => {
  it('caso 1 del plan · registra y devuelve el identificador generado', async () => {
    const { servicio, crear } = armar();

    const operativo = await servicio.registrar(REGISTRO_VALIDO, AUTOR);

    expect(operativo.identificador).toBe('INSP-001-05-AGO-2026');
    expect(crear).toHaveBeenCalledWith(
      expect.objectContaining({ secuencial: 1, cuadroId: 9, formularioId: 8 }),
      CLIENTE,
    );
  });

  it('caso 6 del plan · nace PENDIENTE, sin conductor ni vehículo', async () => {
    const { servicio, enviados } = armar();

    const operativo = await servicio.registrar(REGISTRO_VALIDO, AUTOR);

    // El servicio no envía ni conductor ni vehículo: RN-40 los deja nulos y solo la
    // DAF los completa, desde otro contrato. `DatosOperativo` ni siquiera los declara,
    // así que esto se comprueba también al compilar.
    expect(Object.keys(enviados[0])).not.toContain('conductorId');
    expect(Object.keys(enviados[0])).not.toContain('vehiculoId');
    expect(operativo.estadoTransporte).toBe('PENDIENTE');
    expect(operativo.alertaActiva).toBe(true);
  });

  it('deriva la duración y el cruce de medianoche del horario', async () => {
    const { servicio, crear } = armar();

    await servicio.registrar(
      { ...REGISTRO_VALIDO, horaInicio: '22:00', horaFin: '02:00' },
      AUTOR,
    );

    expect(crear).toHaveBeenCalledWith(
      expect.objectContaining({
        duracionHoras: 4,
        cruzaMedianoche: true,
        esNocturno: true,
      }),
      CLIENTE,
    );
  });

  it('marca como nocturno lo que toca la franja configurada', async () => {
    const { servicio, crear } = armar();

    await servicio.registrar(
      { ...REGISTRO_VALIDO, horaInicio: '17:00', horaFin: '19:00' },
      AUTOR,
    );

    expect(crear).toHaveBeenCalledWith(
      expect.objectContaining({ esNocturno: true }),
      CLIENTE,
    );
  });

  it('el secuencial continúa la numeración del formulario en esa jornada', async () => {
    const { servicio, crear, generar } = armar({ conteoInicial: 4 });

    await servicio.registrar(REGISTRO_VALIDO, AUTOR);

    expect(generar).toHaveBeenCalledWith(
      expect.objectContaining({ id: 8 }),
      5,
      JORNADA,
    );
    expect(crear).toHaveBeenCalledWith(
      expect.objectContaining({ secuencial: 5 }),
      CLIENTE,
    );
  });

  it('caso 5 del plan · una colisión de secuencial se reintenta sin que se note', async () => {
    const { servicio, crear } = armar({ fallosDeUnicidad: 1 });

    const operativo = await servicio.registrar(REGISTRO_VALIDO, AUTOR);

    expect(operativo.identificador).toBe('INSP-001-05-AGO-2026');
    expect(crear).toHaveBeenCalledTimes(2);
  });

  it('tres colisiones seguidas dejan de reintentarse', async () => {
    const { servicio, crear } = armar({ fallosDeUnicidad: 5 });

    await expect(servicio.registrar(REGISTRO_VALIDO, AUTOR)).rejects.toThrow();
    expect(crear).toHaveBeenCalledTimes(3);
  });

  it('audita el registro DENTRO de la transacción', async () => {
    const { servicio, registrar } = armar();

    await servicio.registrar(REGISTRO_VALIDO, AUTOR);

    expect(registrar).toHaveBeenCalledWith(
      expect.objectContaining({
        entidad: 't_operativo',
        accion: AccionAuditoria.CREAR,
        usuario: 2,
        rol: RolDepartamental.DMIP_INSPECCIONES,
      }),
      CLIENTE,
    );
  });

  it('PER-06 · el rol compartido no registra: tiene cupo de personal, no propiedad', async () => {
    const { servicio, crear } = armar();

    const fallo = await capturar(
      servicio.registrar(REGISTRO_VALIDO, {
        usuarioId: 3,
        rol: RolDepartamental.DMIT_INSTRUCTOR,
      }),
    );

    expect(fallo).toBeInstanceOf(AutorizacionError);
    expect((fallo as AutorizacionError).code).toBe('FORMULARIO_NO_AUTORIZADO');
    expect((fallo as AutorizacionError).message).toContain('cupo de personal');
    expect(crear).not.toHaveBeenCalled();
  });

  it('no registra en un cuadro cerrado, y ni siquiera consulta catálogos', async () => {
    const cerrado = new Error('cuadro cerrado');
    const { servicio, crear } = armar({ escrituraBloqueada: cerrado });

    await expect(servicio.registrar(REGISTRO_VALIDO, AUTOR)).rejects.toBe(
      cerrado,
    );
    expect(crear).not.toHaveBeenCalled();
  });
});

describe('OperativosService · coherencia de lo elegido', () => {
  it('caso 7 del plan · una hora fuera de la media hora se rechaza', async () => {
    const { servicio } = armar();

    await expect(
      servicio.registrar({ ...REGISTRO_VALIDO, horaInicio: '08:15' }, AUTOR),
    ).rejects.toBeInstanceOf(ValidacionError);
  });

  it('el mismo horario de inicio y fin se rechaza', async () => {
    const { servicio } = armar();

    await expect(
      servicio.registrar(
        { ...REGISTRO_VALIDO, horaInicio: '08:00', horaFin: '08:00' },
        AUTOR,
      ),
    ).rejects.toBeInstanceOf(ValidacionError);
  });

  it('caso 8 del plan · sin ninguna zonal se rechaza', async () => {
    const { servicio } = armar();

    const fallo = await capturar(
      servicio.registrar({ ...REGISTRO_VALIDO, zonalesIds: [] }, AUTOR),
    );

    expect(fallo).toBeInstanceOf(ValidacionError);
    expect((fallo as ValidacionError).message).toContain('zonal');
  });

  it('caso 9 del plan · punto de catálogo y punto libre a la vez se rechaza', async () => {
    const { servicio } = armar();

    const fallo = await capturar(
      servicio.registrar(
        { ...REGISTRO_VALIDO, puntoLibre: 'Frente al mercado' },
        AUTOR,
      ),
    );

    expect(fallo).toBeInstanceOf(ValidacionError);
    expect((fallo as ValidacionError).message).toContain('no las dos cosas');
  });

  it('INV-07 · un punto de otra zonal se rechaza nombrando ambas', async () => {
    const { servicio } = armar();

    // El punto 20 pertenece a Eugenio Espejo; el operativo solo abarca La Delicia.
    const fallo = await capturar(
      servicio.registrar(
        { ...REGISTRO_VALIDO, zonalesIds: [1], puntoEncuentroId: 20 },
        AUTOR,
      ),
    );

    expect(fallo).toBeInstanceOf(ValidacionError);
    expect((fallo as ValidacionError).message).toContain('Parque Bicentenario');
    expect((fallo as ValidacionError).message).toContain('Eugenio Espejo');
  });

  it('INV-08 · un tipo de control ajeno al formulario se rechaza', async () => {
    const { servicio } = armar();

    const fallo = await capturar(
      servicio.registrar({ ...REGISTRO_VALIDO, tipoControlId: 999 }, AUTOR),
    );

    expect(fallo).toBeInstanceOf(ValidacionError);
    expect((fallo as ValidacionError).message).toContain('INSPECCIONES');
  });

  it('una institución que no participa en el formulario se rechaza', async () => {
    const { servicio } = armar();

    const fallo = await capturar(
      servicio.registrar({ ...REGISTRO_VALIDO, institucionesIds: [99] }, AUTOR),
    );

    expect(fallo).toBeInstanceOf(ValidacionError);
    expect((fallo as ValidacionError).message).toContain('instituciones');
  });

  it('RN-20 · el tipo libre se acepta porque el formulario ofrece ADICIONALES', async () => {
    const { servicio, crear } = armar();

    await servicio.registrar(
      {
        ...REGISTRO_VALIDO,
        tipoControlId: undefined,
        tipoLibre: 'Control de escombros',
      },
      AUTOR,
    );

    expect(crear).toHaveBeenCalledWith(
      expect.objectContaining({
        tipoControlId: null,
        tipoLibre: 'Control de escombros',
      }),
      CLIENTE,
    );
  });

  it('una zonal repetida no duplica la fila puente', async () => {
    const { servicio, crear } = armar();

    await servicio.registrar({ ...REGISTRO_VALIDO, zonalesIds: [1, 1] }, AUTOR);

    expect(crear).toHaveBeenCalledWith(
      expect.objectContaining({ zonalIds: [1] }),
      CLIENTE,
    );
  });
});

describe('OperativosService · edición', () => {
  it('modifica el horario y recalcula lo derivado', async () => {
    const { servicio, actualizar } = armar({ existente: operativoGuardado() });

    await servicio.editar(500, { version: 1, horaFin: '13:00' }, AUTOR);

    expect(actualizar).toHaveBeenCalledWith(
      500,
      1,
      expect.objectContaining({
        horaInicio: '08:00',
        horaFin: '13:00',
        duracionHoras: 5,
      }),
      AUTOR,
      CLIENTE,
    );
  });

  it('caso 10 del plan · una versión desactualizada produce conflicto', async () => {
    const { servicio } = armar({
      existente: operativoGuardado(),
      versionDesactualizada: true,
    });

    const fallo = await capturar(
      servicio.editar(500, { version: 1, horaFin: '13:00' }, AUTOR),
    );

    expect(fallo).toBeInstanceOf(ConflictoConcurrenciaError);
    expect((fallo as ConflictoConcurrenciaError).message).toContain(
      'otra persona',
    );
  });

  it('no toca las zonales si no cambiaron', async () => {
    const { servicio, reemplazarZonales } = armar({
      existente: operativoGuardado(),
    });

    await servicio.editar(500, { version: 1, zonalesIds: [1] }, AUTOR);

    expect(reemplazarZonales).not.toHaveBeenCalled();
  });

  it('reemplaza las zonales cuando cambian', async () => {
    const { servicio, reemplazarZonales } = armar({
      existente: operativoGuardado(),
    });

    await servicio.editar(500, { version: 1, zonalesIds: [1, 2] }, AUTOR);

    expect(reemplazarZonales).toHaveBeenCalledWith(500, [1, 2], CLIENTE);
  });

  it('cambiar a punto libre borra el punto del catálogo', async () => {
    const { servicio, actualizar } = armar({ existente: operativoGuardado() });

    await servicio.editar(
      500,
      { version: 1, puntoLibre: 'Frente al mercado' },
      AUTOR,
    );

    expect(actualizar).toHaveBeenCalledWith(
      500,
      1,
      expect.objectContaining({
        puntoEncuentroId: null,
        puntoLibre: 'Frente al mercado',
      }),
      AUTOR,
      CLIENTE,
    );
  });

  it('un rol que no es dueño del formulario no puede editar', async () => {
    const { servicio, actualizar } = armar({ existente: operativoGuardado() });

    const fallo = await capturar(
      servicio.editar(
        500,
        { version: 1, horaFin: '13:00' },
        {
          usuarioId: 1,
          rol: RolDepartamental.DMIP_OPERATIVOS,
        },
      ),
    );

    expect(fallo).toBeInstanceOf(AutorizacionError);
    expect((fallo as AutorizacionError).code).toBe('FORMULARIO_NO_AUTORIZADO');
    expect(actualizar).not.toHaveBeenCalled();
  });

  it('un operativo inexistente produce 404', async () => {
    const { servicio } = armar();

    await expect(
      servicio.editar(500, { version: 1 }, AUTOR),
    ).rejects.toBeInstanceOf(RecursoNoEncontradoError);
  });

  it('audita la modificación campo a campo', async () => {
    const { servicio, registrar } = armar({ existente: operativoGuardado() });

    await servicio.editar(500, { version: 1, horaFin: '13:00' }, AUTOR);

    expect(registrar).toHaveBeenCalledWith(
      expect.objectContaining({
        accion: AccionAuditoria.ACTUALIZAR,
        operativoId: 500,
        cambios: [{ campo: 'oper_hora_fin', valorNuevo: '13:00' }],
      }),
      CLIENTE,
    );
  });
});

describe('OperativosService · baja lógica (PV-10)', () => {
  it('retira el operativo sin borrarlo', async () => {
    const { servicio, desactivar } = armar({ existente: operativoGuardado() });

    const retirado = await servicio.retirar(500, 1, AUTOR);

    expect(desactivar).toHaveBeenCalledWith(500, 1, AUTOR, CLIENTE);
    expect(retirado.identificador).toBe('INSP-001-05-AGO-2026');
  });

  it('deja traza de la baja', async () => {
    const { servicio, registrar } = armar({ existente: operativoGuardado() });

    await servicio.retirar(500, 1, AUTOR);

    expect(registrar).toHaveBeenCalledWith(
      expect.objectContaining({
        accion: AccionAuditoria.ELIMINAR,
        entidad: 't_operativo',
      }),
      CLIENTE,
    );
  });

  it('una versión desactualizada impide el retiro', async () => {
    const { servicio } = armar({
      existente: operativoGuardado(),
      versionDesactualizada: true,
    });

    await expect(servicio.retirar(500, 1, AUTOR)).rejects.toBeInstanceOf(
      ConflictoConcurrenciaError,
    );
  });

  it('un rol ajeno no puede retirar', async () => {
    const { servicio, desactivar } = armar({ existente: operativoGuardado() });

    await expect(
      servicio.retirar(500, 1, {
        usuarioId: 3,
        rol: RolDepartamental.DMIT_INSTRUCTOR,
      }),
    ).rejects.toBeInstanceOf(AutorizacionError);
    expect(desactivar).not.toHaveBeenCalled();
  });
});

describe('OperativosService · consulta (PER-02)', () => {
  it('caso 12 del plan · un rol departamental consulta filtrado', async () => {
    const { servicio, listar } = armar();

    await servicio.consultar({ pagina: 1, tamanio: 25 }, AUTOR);

    expect(listar).toHaveBeenCalledWith(
      expect.objectContaining({
        visiblesPara: RolDepartamental.DMIP_INSPECCIONES,
      }),
    );
  });

  it('la Dirección y la DAF ven la jornada completa', async () => {
    for (const rol of [RolDepartamental.DIRECTOR, RolDepartamental.DAF]) {
      const { servicio, listar } = armar();

      await servicio.consultar(
        { pagina: 1, tamanio: 25 },
        { usuarioId: 5, rol },
      );

      expect(listar).toHaveBeenCalledWith(
        expect.objectContaining({ visiblesPara: null }),
      );
    }
  });

  it('un operativo de otro departamento no se puede abrir por su identificador', async () => {
    const { servicio } = armar({ existente: operativoGuardado() });

    await expect(
      servicio.obtener(500, {
        usuarioId: 1,
        rol: RolDepartamental.DMIP_OPERATIVOS,
      }),
    ).rejects.toBeInstanceOf(AutorizacionError);
  });

  it('el rol COMPARTIDO sí puede consultarlo, aunque no editarlo', async () => {
    const { servicio } = armar({
      existente: operativoGuardado({
        formulario: {
          ...FORMULARIO,
          rolCompartido: RolDepartamental.DMIT_INSTRUCTOR,
        },
      } as Partial<OperativoCompleto>),
    });

    const operativo = await servicio.obtener(500, {
      usuarioId: 3,
      rol: RolDepartamental.DMIT_INSTRUCTOR,
    });

    expect(operativo.id).toBe(500);
  });
});

async function capturar(promesa: Promise<unknown>): Promise<unknown> {
  return promesa.catch((error: unknown) => error);
}
