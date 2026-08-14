/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Operativos
 * Archivo: operativos.service.spec.ts
 * Responsabilidad: Verificar el registro, la edición, la baja y la consulta.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-08-06
 */

import {
  AccionAuditoria,
  AreaPersonal,
  PoliticaVehiculo,
  Prisma,
  RolDepartamental,
} from '@prisma/client';

import type { AuditoriaService } from '../../../common/auditoria/auditoria.service';
import {
  AutorizacionError,
  ConflictoConcurrenciaError,
  RecursoNoEncontradoError,
  ReglaNegocioError,
  ValidacionError,
} from '../../../common/errors/errores-dominio';
import type { LoggerService } from '../../../common/logger/logger.service';
import type { CatalogosService } from '../../configuracion/application/catalogos.service';
import type { FormulariosService } from '../../configuracion/application/formularios.service';
import type { ParametroPoliticaService } from '../../configuracion/application/parametro-politica.service';
import type { CuadroDiarioService } from '../../cuadro-diario/application/cuadro-diario.service';
import type { ElegibilidadService } from '../../talento-operativo/application/elegibilidad.service';
import type { FuncionariosService } from '../../talento-operativo/application/funcionarios.service';
import type { AsignacionPersonalRepository } from '../infrastructure/asignacion-personal.repository';
import type {
  DatosOperativo,
  OperativoCompleto,
  OperativosRepository,
} from '../infrastructure/operativos.repository';
import type { CalculadorAlertasService } from './calculador-alertas.service';
import type { GeneradorIdentificadorService } from './generador-identificador.service';
import { OperativosService, type DatosRegistro } from './operativos.service';

const CLIENTE = { marca: 'transaccion' };
const JORNADA = new Date(Date.UTC(2026, 7, 5));

const AUTOR = { usuarioId: 2, rol: RolDepartamental.DMIP_INSPECCIONES };

/** Formulario con rol compartido, para poder probar el cupo de PER-06. */
const FORMULARIO = {
  id: 8,
  codigo: 'INSP',
  nombre: 'INSPECCIONES',
  numero: 8,
  rolDueno: RolDepartamental.DMIP_INSPECCIONES,
  rolCompartido: RolDepartamental.DMIT_INSTRUCTOR,
  cupoCompartido: 1,
  esPatrulla: false,
  condicionanteNoct: false,
  politicaVehiculo: PoliticaVehiculo.REQUERIDO,
  capturaLibrePunto: false,
  capturaLibreTipo: true,
  areas: [
    { area: AreaPersonal.GENERAL, esCompartida: false },
    { area: AreaPersonal.INSTRUCCION, esCompartida: true },
  ],
};

const FUNCIONARIO = {
  id: 100,
  apellidos: 'BENAVIDES',
  nombres: 'FERNANDO',
  area: AreaPersonal.GENERAL,
  telefono: '0999999999',
  activo: true,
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
  capturaLibrePunto: false,
  capturaLibreTipo: true,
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
    personal: [],
    ...parcial,
  }) as unknown as OperativoCompleto;

/** Una asignación ya existente en el operativo. */
const conPersonal = (
  funcionarioId: number,
  area: AreaPersonal = AreaPersonal.GENERAL,
  asignadoPorRol: RolDepartamental = RolDepartamental.DMIP_INSPECCIONES,
) => ({
  id: funcionarioId,
  funcionarioId,
  asignadoPorRol,
  esResponsable: false,
  funcionario: { ...FUNCIONARIO, id: funcionarioId, area },
});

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
    funcionario?: Partial<typeof FUNCIONARIO>;
    /** Veredicto de `talento-operativo`. Elegible salvo que se indique otra cosa. */
    veredictoDescanso?: { elegible: boolean; codigo?: string; motivo?: string };
    /**
     * Banderas de captura libre del formulario. RN-20, por catálogo desde el
     * 2026-08-11: el valor por defecto es el de INSP —tipo sí, punto no—, que es la
     * configuración real del insumo aprobado.
     */
    catalogos?: { capturaLibrePunto?: boolean; capturaLibreTipo?: boolean };
  } = {},
) => {
  const {
    existente = null,
    conteoInicial = 0,
    fallosDeUnicidad = 0,
    versionDesactualizada = false,
    escrituraBloqueada,
    funcionario = {},
    veredictoDescanso = { elegible: true },
    ordenesEmitidas = 0,
    catalogos = {},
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
  const contarOrdenesEmitidas = jest.fn().mockResolvedValue(ordenesEmitidas);
  const eliminar = jest.fn().mockResolvedValue(!versionDesactualizada);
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
  // Regla del 2026-08-11: registrar abre la jornada si todavía no existe. El doble se
  // comporta igual que `exigirEscritura` porque desde el registro son indistinguibles:
  // los dos devuelven la jornada en la que se va a escribir, o rechazan con el motivo.
  const asegurarParaRegistro = jest
    .fn()
    .mockImplementation(() =>
      escrituraBloqueada
        ? Promise.reject(escrituraBloqueada)
        : Promise.resolve({ id: 9, fecha: JORNADA }),
    );
  const log = jest.fn();
  const warn = jest.fn();

  // ── M-15 ──
  const crearAsignacion = jest
    .fn()
    .mockImplementation((datos: { funcionarioId: number }) =>
      Promise.resolve({ id: 700, ...datos }),
    );
  const retirarResponsabilidad = jest.fn().mockResolvedValue(undefined);
  const eliminarAsignacion = jest.fn().mockResolvedValue(true);
  const recalcular = jest.fn().mockResolvedValue([]);
  const obtenerFuncionario = jest
    .fn()
    .mockResolvedValue({ ...FUNCIONARIO, ...funcionario });
  const verificar = jest.fn().mockResolvedValue(veredictoDescanso);

  const servicio = new OperativosService(
    {
      buscarPorId: jest.fn().mockResolvedValue(existente),
      // Al registrar con personal, el servicio relee el operativo DENTRO de la
      // transacción para derivar las alertas ya con su gente dentro: en ese momento
      // existe, aunque la prueba no haya preparado ninguno previo.
      buscarPorIdEn: jest
        .fn()
        .mockImplementation(() =>
          Promise.resolve(existente ?? operativoGuardado()),
        ),
      listar,
      contarDelFormulario,
      crear,
      actualizar,
      reemplazarZonales,
      reemplazarInstituciones,
      desactivar,
      contarOrdenesEmitidas,
      eliminar,
      ejecutarEnTransaccion: jest
        .fn()
        .mockImplementation((operacion: (c: unknown) => Promise<unknown>) =>
          operacion(CLIENTE),
        ),
    } as unknown as OperativosRepository,
    {
      crear: crearAsignacion,
      retirarResponsabilidad,
      eliminar: eliminarAsignacion,
    } as unknown as AsignacionPersonalRepository,
    {
      exigirEscritura,
      asegurarParaRegistro,
    } as unknown as CuadroDiarioService,
    {
      obtenerDefinicion: jest.fn().mockResolvedValue(FORMULARIO),
    } as unknown as FormulariosService,
    {
      obtenerCatalogos: jest
        .fn()
        .mockResolvedValue({ ...CATALOGOS, ...catalogos }),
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
    { recalcular } as unknown as CalculadorAlertasService,
    { obtener: obtenerFuncionario } as unknown as FuncionariosService,
    { verificar } as unknown as ElegibilidadService,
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
    crearAsignacion,
    retirarResponsabilidad,
    eliminarAsignacion,
    recalcular,
    verificar,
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
    asegurarParaRegistro,
    contarOrdenesEmitidas,
    eliminar,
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

  /**
   * RN-20, agregada el 2026-08-11. `ClasificacionControl` comprobaba la bandera desde
   * M-14 y `UbicacionOperativa` no: el servidor aceptaba un punto capturado libremente
   * en cualquiera de los nueve formularios.
   */
  it('rechaza el punto libre si el catálogo del formulario no lo prevé', async () => {
    const { servicio, crear } = armar();

    await expect(
      servicio.registrar(
        {
          ...REGISTRO_VALIDO,
          puntoEncuentroId: undefined,
          puntoLibre: 'Frente al mercado',
        },
        AUTOR,
      ),
    ).rejects.toBeInstanceOf(ValidacionError);

    expect(crear).not.toHaveBeenCalled();
  });

  /**
   * REGLA DEL 2026-08-11 · EL OPERATIVO Y SU PERSONAL ENTRAN JUNTOS O NO ENTRAN.
   *
   * Antes el personal se asignaba después de crear el operativo, una persona por
   * petición: al rechazarse una, el operativo ya existía y quedaba vacío en el cuadro.
   */
  describe('personal en el registro', () => {
    it('asigna a quien viaja con el registro, en la misma transacción', async () => {
      const { servicio, crearAsignacion } = armar();

      await servicio.registrar(
        { ...REGISTRO_VALIDO, personalIds: [100] },
        AUTOR,
      );

      expect(crearAsignacion).toHaveBeenCalledWith(
        expect.objectContaining({ funcionarioId: 100, esResponsable: false }),
        CLIENTE,
      );
    });

    it('si una persona es rechazada, NO se crea el operativo', async () => {
      const { servicio, crear, crearAsignacion } = armar({
        veredictoDescanso: {
          elegible: false,
          codigo: 'SOLAPAMIENTO_HORARIO',
          motivo:
            'BENAVIDES FERNANDO ya está asignada al operativo INSP-001 de 08H00 A 12H00, que se cruza con este horario',
        },
      });

      await expect(
        servicio.registrar({ ...REGISTRO_VALIDO, personalIds: [100] }, AUTOR),
      ).rejects.toBeInstanceOf(ReglaNegocioError);

      // Ni el operativo ni la asignación: la verificación ocurre ANTES de escribir.
      expect(crear).not.toHaveBeenCalled();
      expect(crearAsignacion).not.toHaveBeenCalled();
    });

    it('el rechazo conserva el motivo del servidor, que es lo que se muestra', async () => {
      const { servicio } = armar({
        veredictoDescanso: {
          elegible: false,
          codigo: 'SOLAPAMIENTO_HORARIO',
          motivo: 'se cruza con este horario',
        },
      });

      const fallo = await servicio
        .registrar({ ...REGISTRO_VALIDO, personalIds: [100] }, AUTOR)
        .catch((error: unknown) => error);

      expect((fallo as ReglaNegocioError).message).toContain(
        'se cruza con este horario',
      );
    });

    it('sin personal el registro sigue funcionando igual', async () => {
      const { servicio, crear, crearAsignacion } = armar();

      await servicio.registrar(REGISTRO_VALIDO, AUTOR);

      expect(crear).toHaveBeenCalled();
      expect(crearAsignacion).not.toHaveBeenCalled();
    });

    it('la misma persona repetida se asigna una sola vez', async () => {
      const { servicio, crearAsignacion } = armar();

      await servicio.registrar(
        { ...REGISTRO_VALIDO, personalIds: [100, 100] },
        AUTOR,
      );

      expect(crearAsignacion).toHaveBeenCalledTimes(1);
    });
  });

  it('regla del 2026-08-11 · abre la jornada en lugar de exigir que ya exista', async () => {
    const { servicio, asegurarParaRegistro, exigirEscritura } = armar();

    await servicio.registrar(REGISTRO_VALIDO, AUTOR);

    // Quien registra queda como autor de la apertura: es el único dato con el que la
    // auditoría puede decir después quién abrió la jornada.
    expect(asegurarParaRegistro).toHaveBeenCalledWith(JORNADA, AUTOR.usuarioId);
    // Y ya NO se exige una jornada preexistente: si se llamara a las dos, la primera
    // rechazaría el registro antes de que la segunda pudiera abrir nada.
    expect(exigirEscritura).not.toHaveBeenCalled();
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
    // El formulario debe admitirlo: desde el 2026-08-11 `UbicacionOperativa` comprueba
    // RN-20 también en el punto, y el fixture usa la configuración de INSP, que no lo
    // ofrece. Lo que esta prueba verifica es el borrado del punto de catálogo, no la
    // bandera, así que se habilita explícitamente.
    const { servicio, actualizar } = armar({
      existente: operativoGuardado(),
      catalogos: { capturaLibrePunto: true },
    });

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

/**
 * PV-10, decidido por el Product Owner el 2026-08-07: la baja BORRA la fila mientras no
 * haya nada emitido, y solo se conserva desactivada cuando ya existen órdenes.
 *
 * Las tres primeras pruebas de este bloque afirmaban lo contrario —que nunca se borraba—
 * y se reescribieron con la decisión nueva, no se ampliaron: una prueba que sobreviva a
 * un cambio de regla es una prueba que ya no dice qué regla rige.
 */
describe('OperativosService · baja (PV-10)', () => {
  it('sin órdenes emitidas, la fila SE BORRA', async () => {
    const { servicio, eliminar, desactivar } = armar({
      existente: operativoGuardado(),
      ordenesEmitidas: 0,
    });

    const baja = await servicio.retirar(500, 1, AUTOR);

    expect(eliminar).toHaveBeenCalledWith(500, 1, CLIENTE);
    expect(desactivar).not.toHaveBeenCalled();
    expect(baja.eliminado).toBe(true);
    expect(baja.identificador).toBe('INSP-001-05-AGO-2026');
  });

  it('con órdenes emitidas, la fila se conserva desactivada', async () => {
    const { servicio, eliminar, desactivar } = armar({
      existente: operativoGuardado(),
      ordenesEmitidas: 2,
    });

    const baja = await servicio.retirar(500, 1, AUTOR);

    expect(desactivar).toHaveBeenCalledWith(500, 1, AUTOR, CLIENTE);
    expect(eliminar).not.toHaveBeenCalled();
    expect(baja.eliminado).toBe(false);
    expect(baja.ordenesEmitidas).toBe(2);
  });

  /**
   * `fk_auditoria_operativo` es `SET NULL`: tras el borrado la fila de auditoría queda
   * sin enlace, y el identificador es lo único que la deja legible. Por eso viaja en
   * `valorAnterior` y no se confía en `operativoId`.
   */
  it('la traza nombra el identificador, porque el enlace no sobrevive al borrado', async () => {
    const { servicio, registrar } = armar({ existente: operativoGuardado() });

    await servicio.retirar(500, 1, AUTOR);

    expect(registrar).toHaveBeenCalledWith(
      expect.objectContaining({
        accion: AccionAuditoria.ELIMINAR,
        entidad: 't_operativo',
        cambios: [
          expect.objectContaining({ valorAnterior: 'INSP-001-05-AGO-2026' }),
        ],
      }),
      CLIENTE,
    );
  });

  it('una versión desactualizada impide el borrado', async () => {
    const { servicio } = armar({
      existente: operativoGuardado(),
      versionDesactualizada: true,
    });

    await expect(servicio.retirar(500, 1, AUTOR)).rejects.toBeInstanceOf(
      ConflictoConcurrenciaError,
    );
  });

  it('una versión desactualizada impide también la baja lógica', async () => {
    const { servicio } = armar({
      existente: operativoGuardado(),
      versionDesactualizada: true,
      ordenesEmitidas: 1,
    });

    await expect(servicio.retirar(500, 1, AUTOR)).rejects.toBeInstanceOf(
      ConflictoConcurrenciaError,
    );
  });

  it('un rol ajeno no puede retirar', async () => {
    const { servicio, eliminar, desactivar } = armar({
      existente: operativoGuardado(),
    });

    await expect(
      servicio.retirar(500, 1, {
        usuarioId: 3,
        rol: RolDepartamental.DMIT_INSTRUCTOR,
      }),
    ).rejects.toBeInstanceOf(AutorizacionError);
    expect(eliminar).not.toHaveBeenCalled();
    expect(desactivar).not.toHaveBeenCalled();
  });
});

describe('OperativosService · asignación de personal (M-15)', () => {
  it('caso 1 del plan · asigna a una persona elegible y recalcula las alertas', async () => {
    const { servicio, crearAsignacion, recalcular } = armar({
      existente: operativoGuardado(),
    });

    await servicio.asignarPersonal(500, { funcionarioId: 100 }, AUTOR);

    expect(crearAsignacion).toHaveBeenCalledWith(
      {
        operativoId: 500,
        funcionarioId: 100,
        asignadoPorRol: RolDepartamental.DMIP_INSPECCIONES,
        esResponsable: false,
      },
      CLIENTE,
    );
    expect(recalcular).toHaveBeenCalledTimes(1);
  });

  it('consulta el descanso a `talento-operativo`, excluyendo este operativo', async () => {
    const { servicio, verificar } = armar({ existente: operativoGuardado() });

    await servicio.asignarPersonal(500, { funcionarioId: 100 }, AUTOR);

    expect(verificar).toHaveBeenCalledWith(100, {
      fecha: JORNADA,
      horaInicio: '08:00',
      horaFin: '12:00',
      esPatrulla: false,
      operativoId: 500,
    });
  });

  it('el veredicto de descanso se traslada tal cual, con su código y su motivo', async () => {
    const { servicio, crearAsignacion } = armar({
      existente: operativoGuardado(),
      veredictoDescanso: {
        elegible: false,
        codigo: 'PATRULLA_CONSECUTIVA',
        motivo: 'BENAVIDES FERNANDO salió en patrulla ayer.',
      },
    });

    const fallo = await capturar(
      servicio.asignarPersonal(500, { funcionarioId: 100 }, AUTOR),
    );

    expect((fallo as ReglaNegocioError).code).toBe('PATRULLA_CONSECUTIVA');
    expect((fallo as ReglaNegocioError).message).toContain('patrulla ayer');
    expect(crearAsignacion).not.toHaveBeenCalled();
  });

  it('caso 2 del plan · la misma persona dos veces se rechaza antes de preguntar el descanso', async () => {
    const { servicio, verificar, crearAsignacion } = armar({
      existente: operativoGuardado({
        personal: [conPersonal(100)],
      } as Partial<OperativoCompleto>),
    });

    const fallo = await capturar(
      servicio.asignarPersonal(500, { funcionarioId: 100 }, AUTOR),
    );

    expect((fallo as ReglaNegocioError).message).toContain('ya figura');
    expect(verificar).not.toHaveBeenCalled();
    expect(crearAsignacion).not.toHaveBeenCalled();
  });

  it('caso 3 del plan · un área no admitida se rechaza enumerando las que sí', async () => {
    const { servicio } = armar({
      existente: operativoGuardado(),
      funcionario: { area: AreaPersonal.CCF },
    });

    const fallo = await capturar(
      servicio.asignarPersonal(500, { funcionarioId: 100 }, AUTOR),
    );

    expect((fallo as ReglaNegocioError).code).toBe('AREA_NO_ADMITIDA');
    expect((fallo as ReglaNegocioError).message).toContain('GENERAL');
  });

  it('caso 4 del plan · el rol compartido asigna dentro de su cupo', async () => {
    const { servicio, crearAsignacion } = armar({
      existente: operativoGuardado(),
      funcionario: { area: AreaPersonal.INSTRUCCION },
    });

    await servicio.asignarPersonal(
      500,
      { funcionarioId: 100 },
      {
        usuarioId: 3,
        rol: RolDepartamental.DMIT_INSTRUCTOR,
      },
    );

    expect(crearAsignacion).toHaveBeenCalledWith(
      expect.objectContaining({
        asignadoPorRol: RolDepartamental.DMIT_INSTRUCTOR,
      }),
      CLIENTE,
    );
  });

  it('caso 5 del plan · excedido el cupo, responde CUPO_COMPARTIDO_SUPERADO', async () => {
    const { servicio } = armar({
      existente: operativoGuardado({
        personal: [
          conPersonal(
            99,
            AreaPersonal.INSTRUCCION,
            RolDepartamental.DMIT_INSTRUCTOR,
          ),
        ],
      } as Partial<OperativoCompleto>),
      funcionario: { area: AreaPersonal.INSTRUCCION },
    });

    const fallo = await capturar(
      servicio.asignarPersonal(
        500,
        { funcionarioId: 100 },
        {
          usuarioId: 3,
          rol: RolDepartamental.DMIT_INSTRUCTOR,
        },
      ),
    );

    expect((fallo as ReglaNegocioError).code).toBe('CUPO_COMPARTIDO_SUPERADO');
  });

  it('caso 6 del plan · el rol compartido no asigna fuera de su área', async () => {
    const { servicio } = armar({
      existente: operativoGuardado(),
      funcionario: { area: AreaPersonal.GENERAL },
    });

    const fallo = await capturar(
      servicio.asignarPersonal(
        500,
        { funcionarioId: 100 },
        {
          usuarioId: 3,
          rol: RolDepartamental.DMIT_INSTRUCTOR,
        },
      ),
    );

    expect((fallo as ReglaNegocioError).code).toBe('CUPO_COMPARTIDO_SUPERADO');
    expect((fallo as ReglaNegocioError).message).toContain('INSTRUCCION');
  });

  it('un rol que no participa en el formulario no asigna', async () => {
    const { servicio, crearAsignacion } = armar({
      existente: operativoGuardado(),
    });

    const fallo = await capturar(
      servicio.asignarPersonal(
        500,
        { funcionarioId: 100 },
        {
          usuarioId: 1,
          rol: RolDepartamental.DMIP_OPERATIVOS,
        },
      ),
    );

    expect(fallo).toBeInstanceOf(AutorizacionError);
    expect(crearAsignacion).not.toHaveBeenCalled();
  });

  it('marcar responsable retira la responsabilidad de las demás', async () => {
    const { servicio, retirarResponsabilidad } = armar({
      existente: operativoGuardado(),
    });

    await servicio.asignarPersonal(
      500,
      { funcionarioId: 100, esResponsable: true },
      AUTOR,
    );

    expect(retirarResponsabilidad).toHaveBeenCalledWith(500, 100, CLIENTE);
  });

  it('sin marcar responsable, no toca a las demás', async () => {
    const { servicio, retirarResponsabilidad } = armar({
      existente: operativoGuardado(),
    });

    await servicio.asignarPersonal(500, { funcionarioId: 100 }, AUTOR);

    expect(retirarResponsabilidad).not.toHaveBeenCalled();
  });

  it('no se asigna personal en un cuadro cerrado', async () => {
    const cerrado = new Error('cuadro cerrado');
    const { servicio, crearAsignacion } = armar({
      existente: operativoGuardado(),
      escrituraBloqueada: cerrado,
    });

    await expect(
      servicio.asignarPersonal(500, { funcionarioId: 100 }, AUTOR),
    ).rejects.toBe(cerrado);
    expect(crearAsignacion).not.toHaveBeenCalled();
  });

  it('audita la asignación dentro de la transacción', async () => {
    const { servicio, registrar } = armar({ existente: operativoGuardado() });

    await servicio.asignarPersonal(500, { funcionarioId: 100 }, AUTOR);

    expect(registrar).toHaveBeenCalledWith(
      expect.objectContaining({
        entidad: 't_asignacion_personal',
        accion: AccionAuditoria.CREAR,
        operativoId: 500,
      }),
      CLIENTE,
    );
  });
});

describe('OperativosService · retiro de personal (M-15)', () => {
  const conUnaPersona = () =>
    operativoGuardado({
      personal: [conPersonal(100)],
    } as Partial<OperativoCompleto>);

  it('caso 7 del plan · retira y vuelve a derivar las alertas', async () => {
    const { servicio, eliminarAsignacion, recalcular } = armar({
      existente: conUnaPersona(),
    });

    await servicio.retirarPersonal(500, 100, AUTOR);

    expect(eliminarAsignacion).toHaveBeenCalledWith(500, 100, CLIENTE);
    expect(recalcular).toHaveBeenCalledTimes(1);
  });

  it('quien no figura en el operativo produce 404', async () => {
    const { servicio } = armar({ existente: conUnaPersona() });

    await expect(
      servicio.retirarPersonal(500, 999, AUTOR),
    ).rejects.toBeInstanceOf(RecursoNoEncontradoError);
  });

  it('el rol compartido retira lo que él mismo asignó', async () => {
    const { servicio, eliminarAsignacion } = armar({
      existente: operativoGuardado({
        personal: [
          conPersonal(
            100,
            AreaPersonal.INSTRUCCION,
            RolDepartamental.DMIT_INSTRUCTOR,
          ),
        ],
      } as Partial<OperativoCompleto>),
    });

    await servicio.retirarPersonal(500, 100, {
      usuarioId: 3,
      rol: RolDepartamental.DMIT_INSTRUCTOR,
    });

    expect(eliminarAsignacion).toHaveBeenCalled();
  });

  it('el rol compartido NO retira lo que asignó el dueño', async () => {
    const { servicio, eliminarAsignacion } = armar({
      existente: conUnaPersona(),
    });

    const fallo = await capturar(
      servicio.retirarPersonal(500, 100, {
        usuarioId: 3,
        rol: RolDepartamental.DMIT_INSTRUCTOR,
      }),
    );

    expect(fallo).toBeInstanceOf(AutorizacionError);
    expect(eliminarAsignacion).not.toHaveBeenCalled();
  });

  it('el dueño retira a cualquiera, incluida la persona del rol compartido', async () => {
    const { servicio, eliminarAsignacion } = armar({
      existente: operativoGuardado({
        personal: [
          conPersonal(
            100,
            AreaPersonal.INSTRUCCION,
            RolDepartamental.DMIT_INSTRUCTOR,
          ),
        ],
      } as Partial<OperativoCompleto>),
    });

    await servicio.retirarPersonal(500, 100, AUTOR);

    expect(eliminarAsignacion).toHaveBeenCalled();
  });

  it('deja traza de la baja de la asignación', async () => {
    const { servicio, registrar } = armar({ existente: conUnaPersona() });

    await servicio.retirarPersonal(500, 100, AUTOR);

    expect(registrar).toHaveBeenCalledWith(
      expect.objectContaining({
        entidad: 't_asignacion_personal',
        accion: AccionAuditoria.ELIMINAR,
      }),
      CLIENTE,
    );
  });
});

describe('OperativosService · las alertas se recalculan en cada cambio', () => {
  it('al registrar', async () => {
    const { servicio, recalcular } = armar();

    await servicio.registrar(REGISTRO_VALIDO, AUTOR);

    expect(recalcular).toHaveBeenCalledTimes(1);
  });

  it('caso 8 del plan · al editar el horario', async () => {
    const { servicio, recalcular } = armar({ existente: operativoGuardado() });

    await servicio.editar(500, { version: 1, horaFin: '22:00' }, AUTOR);

    expect(recalcular).toHaveBeenCalledTimes(1);
  });

  it('se recalculan DENTRO de la transacción, con su cliente', async () => {
    const { servicio, recalcular } = armar({ existente: operativoGuardado() });

    await servicio.asignarPersonal(500, { funcionarioId: 100 }, AUTOR);

    expect(recalcular).toHaveBeenCalledWith(expect.anything(), CLIENTE);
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
