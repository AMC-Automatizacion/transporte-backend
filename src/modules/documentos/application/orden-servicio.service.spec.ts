/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Órdenes de servicio
 * Archivo: orden-servicio.service.spec.ts
 * Responsabilidad: Verificar la emisión, la reemisión y la consulta propia.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-08-06
 */

import {
  AccionAuditoria,
  AreaPersonal,
  RolDepartamental,
} from '@prisma/client';

import type { AuditoriaService } from '../../../common/auditoria/auditoria.service';
import {
  AutorizacionError,
  RecursoNoEncontradoError,
  ReglaNegocioError,
} from '../../../common/errors/errores-dominio';
import type { LoggerService } from '../../../common/logger/logger.service';
import type { ParametroPoliticaService } from '../../configuracion/application/parametro-politica.service';
import type { FirmaDigitalClient } from '../infrastructure/firma-digital.client';
import type { DatoAislado } from '../domain/dato-aislado';
import type {
  DatosOrden,
  AsignacionParaMemorando,
  OperativoParaOrden,
  OrdenServicioRepository,
  VigenteAnterior,
} from '../infrastructure/orden-servicio.repository';
import * as exportador from './exportador-orden-memorando';
import {
  filasDeOperativos,
  MOTIVO_CUADRO_SIN_FIRMAR,
  OrdenServicioService,
  tokensDeTramites,
} from './orden-servicio.service';

const CLIENTE = { marca: 'transaccion' };
const JORNADA = new Date(Date.UTC(2026, 6, 31));
/** El emisor por defecto: un Director en sesión (F21), con nombre y roles como los arma la guarda. */
const DIRECTOR = {
  usuarioId: 5,
  nombre: 'CARRERA LUIS',
  roles: [RolDepartamental.DIRECTOR],
};

/**
 * Datos generales del Director COMPLETOS: con ellos la plantilla por defecto
 * —que usa {{direccionResponsable}}, {{numeroMemorando}}, {{fechaMemorando}} y {{designado}}— no deja
 * faltantes de origen «plantilla», así que el borrador puede numerar. Incluyen el FIRMANTE (nombre,
 * cargo y dependencia), que desde el 2026-10-02 vive en los datos generales de la plantilla, y la
 * TABLA DE CONTROL (acción, elaborado por y siglas), que vive ahí desde el 2026-10-08.
 */
const DATOS_GENERALES_LLENOS = {
  direccionResponsable: 'Dirección Metropolitana de Inspección',
  numeroMemorando: 'M-1',
  fechaMemorando: '2026-06-17',
  designado: 'Mgs. CARRERA LUIS (Director)',
  firmante: 'Mgs. CARRERA LUIS',
  firmanteCargo: 'Director Metropolitano',
  firmanteDependencia: 'Dirección Metropolitana de Inspección',
  // Tabla de control del final (2026-10-08): también de la plantilla.
  accion: 'Elaborado por',
  elaboradoPor: 'Analista PÉREZ',
  siglasUnidad: 'DMI',
};

const persona = (
  funcionarioId: number,
  apellidos: string,
  // El ÁREA elige el formato de su orden (2026-10-27). Por omisión, Unidad de Operativos.
  area: AreaPersonal = AreaPersonal.OPERATIVOS,
) => ({
  funcionarioId,
  esResponsable: false,
  funcionario: {
    id: funcionarioId,
    apellidos,
    nombres: 'NOMBRE',
    area,
    cargo: null,
    // La dependencia del destinatario se DERIVA de la dirección (2026-10-02): toda ficha la tiene.
    direccion: RolDepartamental.DMIP_OPERATIVOS,
  },
});

const operativo = (parcial: Record<string, unknown> = {}): OperativoParaOrden =>
  ({
    id: 500,
    identificador: 'ICNECU-001-31-JUL-2026',
    horaInicio: '18:00',
    horaFin: '23:30',
    activo: true,
    cuadro: { id: 9, fecha: JORNADA, estado: 'CERRADO' },
    personal: [persona(101, 'BENAVIDES')],
    conductor: {
      id: 70,
      nombreCompleto: 'VIVANCO JORGE',
      telefono: '0978631797',
    },
    vehiculo: { id: 80, placa: 'PMA7892' },
    ...parcial,
  }) as unknown as OperativoParaOrden;

const armar = (
  opciones: {
    operativoActual?: OperativoParaOrden | null;
    emisionesPrevias?: number;
    anuladas?: number;
    funcionarioDeUsuario?: number | null;
    /** La orden vigente anterior (si la hay) que la reemisión copia. */
    anterior?: VigenteAnterior | null;
    /** El siguiente secuencial que entrega el contador atómico. */
    siguienteSecuencial?: number;
    /** El cargo/dependencia del firmante que están configurados (vacío = sin configurar → faltante). */
    firmanteCargo?: string;
    firmanteDependencia?: string;
    /** Parámetros de config del documento (D13): vacío = sin configurar. */
    ciudad?: string;
    siglasUnidad?: string;
    /**
     * Config del memorando POR CUADRO: desde el 2026-10-08 solo es el RESPALDO de «elaborado por»
     * para las versiones de plantilla anteriores a la tabla de control (`legada`).
     */
    configCuadro?: {
      elaboradoPor: string | null;
    };
    /**
     * La plantilla es de una versión ANTERIOR a la tabla de control (2026-10-08): sus datos generales
     * no traen `accion`, `elaboradoPor` ni `siglasUnidad`, y la orden usa el respaldo.
     */
    legada?: boolean;
    /**
     * Datos generales del Director en la plantilla (2026-10-02): dirección, memorando, fecha y
     * designado. `null` = aún sin guardar → el servicio usa los de omisión (solo dirección llena).
     */
    datosGenerales?: {
      direccionResponsable?: string;
      numeroMemorando?: string;
      fechaMemorando?: string;
      designado?: string;
      firmante?: string;
      firmanteCargo?: string;
      firmanteDependencia?: string;
      accion?: string;
      elaboradoPor?: string;
      siglasUnidad?: string;
    } | null;
    /** Borradores del formato que devuelve el repositorio al guardarlo. */
    borradores?: unknown[];
    /** Departamentos SIN formato configurado (2026-10-27): su personal no recibe orden. */
    sinFormato?: RolDepartamental[];
  } = {},
) => {
  const {
    operativoActual = operativo(),
    emisionesPrevias = 0,
    anuladas = 0,
    funcionarioDeUsuario = 101,
    anterior = null,
    siguienteSecuencial = 5572,
    firmanteCargo = '',
    firmanteDependencia = '',
    ciudad = '',
    siglasUnidad = '',
    configCuadro = { elaboradoPor: null },
    legada = false,
    datosGenerales = null,
    borradores = [],
    sinFormato = [],
  } = opciones;

  /** Lo que el servicio pidió guardar, con tipo, para poder afirmar sobre ello. */
  const emitidas: DatosOrden[] = [];

  const crear = jest.fn().mockImplementation((datos: DatosOrden) => {
    emitidas.push(datos);
    // Como la fila real: lleva la fecha de emisión (con ella se elige el contador del año).
    return Promise.resolve({
      id: emitidas.length,
      emitidaEn: new Date('2026-07-31T12:00:00Z'),
      ...datos,
    });
  });

  const anularVigentes = jest.fn().mockResolvedValue(anuladas);
  const contarEmisiones = jest.fn().mockResolvedValue(emisionesPrevias);
  const listarDeOperativo = jest.fn().mockResolvedValue([]);
  const listarDeFuncionario = jest.fn().mockResolvedValue([]);
  const vigenteAnterior = jest.fn().mockResolvedValue(anterior);
  const siguienteSecuencialMock = jest
    .fn()
    .mockResolvedValue(siguienteSecuencial);
  const asignarNumero = jest.fn().mockResolvedValue(undefined);
  const paraCompletar = jest.fn().mockResolvedValue(null);
  const buscarPorCodigo = jest.fn().mockResolvedValue(null);
  const actualizarEditables = jest.fn().mockResolvedValue(undefined);
  const actualizarFirmante = jest.fn().mockResolvedValue(undefined);
  const obtenerConfigCuadro = jest.fn().mockResolvedValue(configCuadro);
  // Formato por departamento (2026-10-27): los borradores de ESE formato al guardarlo.
  const borradoresDePlantilla = jest.fn().mockResolvedValue(borradores);
  const registrar = jest.fn().mockResolvedValue(undefined);
  const log = jest.fn();
  // Ficha del Director en sesión para la sugerencia del firmante (2026-10-05).
  const fichaFirmante = jest.fn().mockResolvedValue({
    nombres: 'LUIS ALBERTO',
    apellidos: 'CARRERA POZO',
    cargo: 'Funcionario Directivo 9',
    direccion: RolDepartamental.DIRECTOR,
  });
  // El firmante vive ahora en los DATOS GENERALES de la plantilla (2026-10-02): se arma el bloque a
  // partir de las opciones del test. El nombre por defecto es el del Director en sesión y el
  // cargo/dependencia salen de `firmanteCargo`/`firmanteDependencia`, salvo que `datosGenerales` ya
  // los traiga. `datosGenerales: null` = aún sin guardar (solo la dirección por defecto).
  const datosGeneralesMock = {
    direccionResponsable:
      datosGenerales?.direccionResponsable ??
      'Dirección Metropolitana de Inspección',
    numeroMemorando: datosGenerales?.numeroMemorando ?? '',
    fechaMemorando: datosGenerales?.fechaMemorando ?? '',
    designado: datosGenerales?.designado ?? '',
    firmante: datosGenerales?.firmante ?? 'CARRERA LUIS',
    firmanteCargo: datosGenerales?.firmanteCargo ?? firmanteCargo,
    firmanteDependencia:
      datosGenerales?.firmanteDependencia ?? firmanteDependencia,
    // Tabla de control (2026-10-08). Una plantilla `legada` no la trae (versión anterior).
    ...(legada
      ? {}
      : {
          accion: datosGenerales?.accion ?? 'Elaborado por',
          elaboradoPor: datosGenerales?.elaboradoPor ?? '',
          siglasUnidad: datosGenerales?.siglasUnidad ?? '',
        }),
  };
  // FORMATO POR DEPARTAMENTO (2026-10-27). Cada uno (Operativos 77, Instrucción 78, Inspecciones 79;
  // versión 1) trae los apartados de omisión (null) y los datos generales armados arriba, salvo los de
  // `sinFormato`. Cada orden se resuelve con SU versión del historial: aquí cualquier versión pedida
  // devuelve esos mismos datos, y la BASE también (para no repetir el par plantilla/versión en cada
  // fixture); las pruebas de propiedad y de resolución por versión fijan datos distintos con
  // `versionesDePlantilla`.
  const formatoMock = (departamento: RolDepartamental) => ({
    id: ID_DE_FORMATO[departamento] ?? 99,
    directorId: null,
    departamento,
    version: 1,
    apartados: null,
    datosGenerales: datosGeneralesMock,
  });
  const plantillaDeDepartamento = jest.fn((departamento: RolDepartamental) =>
    Promise.resolve(
      sinFormato.includes(departamento) ? null : formatoMock(departamento),
    ),
  );
  const plantillasDeDepartamentos = jest.fn(
    (departamentos: readonly RolDepartamental[]) =>
      Promise.resolve(
        departamentos
          .filter((departamento) => !sinFormato.includes(departamento))
          .map(formatoMock),
      ),
  );
  const plantillaBase = jest.fn().mockResolvedValue({
    id: 6,
    directorId: null,
    version: 1,
    apartados: null,
    datosGenerales: datosGeneralesMock,
  });
  const crearPlantillaDepartamento = jest.fn();
  const guardarNuevaVersion = jest.fn().mockResolvedValue(2);
  const versionesDePlantilla = jest.fn(
    (pares: { plantillaId: number; version: number }[]) =>
      Promise.resolve(
        pares.map((par) => ({
          ...par,
          apartados: null,
          datosGenerales: datosGeneralesMock,
        })),
      ),
  );
  const nombresDeUsuarios = jest
    .fn()
    .mockResolvedValue(new Map([[DIRECTOR.usuarioId, 'CARRERA LUIS']]));
  const actualizarVersionPlantilla = jest.fn().mockResolvedValue(undefined);
  const valoresParametro: Record<string, string> = {
    ORDEN_CIUDAD: ciudad,
    ORDEN_SIGLAS_UNIDAD: siglasUnidad,
  };
  const obtenerTextoOpcional = jest.fn((clave: string) =>
    Promise.resolve(valoresParametro[clave] ?? ''),
  );

  const borrarFirma = jest.fn().mockResolvedValue(0);
  const servicio = new OrdenServicioService(
    {
      buscarOperativo: jest.fn().mockResolvedValue(operativoActual),
      listarDeOperativo,
      listarDeFuncionario,
      buscarPorCodigo,
      contarEmisiones,
      funcionarioDeUsuario: jest.fn().mockResolvedValue(funcionarioDeUsuario),
      operativosDeFuncionarioEnFecha: jest.fn().mockResolvedValue([]),
      fichaFirmante,
      anularVigentes,
      vigenteAnterior,
      siguienteSecuencial: siguienteSecuencialMock,
      asignarNumero,
      paraCompletar,
      actualizarEditables,
      borrarFirma,
      pdfFirmado: jest.fn().mockResolvedValue(null),
      // Foto del Apartado Cuarto al quedar vigente (2026-11-11).
      guardarFotoOperativos: jest.fn().mockResolvedValue(undefined),
      actualizarFirmante,
      obtenerConfigCuadro,
      borradoresDePlantilla,
      plantillaDeDepartamento,
      plantillasDeDepartamentos,
      plantillaBase,
      crearPlantillaDepartamento,
      guardarNuevaVersion,
      versionesDePlantilla,
      nombresDeUsuarios,
      actualizarVersionPlantilla,
      crear,
      ejecutarEnTransaccion: jest
        .fn()
        .mockImplementation((operacion: (c: unknown) => Promise<unknown>) =>
          operacion(CLIENTE),
        ),
    } as unknown as OrdenServicioRepository,
    { registrar } as unknown as AuditoriaService,
    { log } as unknown as LoggerService,
    // La firma electrónica se prueba en firma-digital.client.spec.ts y en la integración.
    {} as unknown as FirmaDigitalClient,
    {
      obtenerTextoOpcional,
    } as unknown as ParametroPoliticaService,
  );

  return {
    servicio,
    emitidas,
    crear,
    anularVigentes,
    vigenteAnterior,
    siguienteSecuencial: siguienteSecuencialMock,
    asignarNumero,
    paraCompletar,
    buscarPorCodigo,
    actualizarEditables,
    actualizarFirmante,
    obtenerConfigCuadro,
    borradoresDePlantilla,
    plantillaDeDepartamento,
    plantillasDeDepartamentos,
    plantillaBase,
    crearPlantillaDepartamento,
    guardarNuevaVersion,
    versionesDePlantilla,
    nombresDeUsuarios,
    actualizarVersionPlantilla,
    listarDeOperativo,
    listarDeFuncionario,
    registrar,
    log,
    fichaFirmante,
    borrarFirma,
  };
};

/** El id de cada formato en el arnés (2026-10-27): Operativos conserva el 77 de antes. */
const ID_DE_FORMATO: Partial<Record<RolDepartamental, number>> = {
  [RolDepartamental.DMIP_OPERATIVOS]: 77,
  [RolDepartamental.DMIT_INSTRUCTOR]: 78,
  [RolDepartamental.DMIP_INSPECCIONES]: 79,
};

const capturar = async (promesa: Promise<unknown>): Promise<unknown> =>
  promesa.catch((error: unknown) => error);

describe('OrdenServicioService · emisión', () => {
  it('caso 1 del plan · tres funcionarios producen TRES órdenes', async () => {
    const { servicio, emitidas } = armar({
      operativoActual: operativo({
        personal: [
          persona(101, 'BENAVIDES'),
          persona(102, 'SEGOVIA'),
          persona(103, 'TACO'),
        ],
      }),
    });

    await servicio.emitir(500, DIRECTOR);

    expect(emitidas).toHaveLength(3);
    expect(emitidas.map((orden) => orden.funcionarioId)).toEqual([
      101, 102, 103,
    ]);
  });

  it('caso 1 · NINGUNA menciona a las otras dos', async () => {
    const { servicio, emitidas } = armar({
      operativoActual: operativo({
        personal: [
          persona(101, 'BENAVIDES'),
          persona(102, 'SEGOVIA'),
          persona(103, 'TACO'),
        ],
      }),
    });

    await servicio.emitir(500, DIRECTOR);

    const deBenavides = JSON.stringify(emitidas[0].datoAislado);
    expect(deBenavides).toContain('BENAVIDES');
    expect(deBenavides).not.toContain('SEGOVIA');
    expect(deBenavides).not.toContain('TACO');
  });

  it('caso 2 · el contenido guardado tiene exactamente los cuatro campos', async () => {
    const { servicio, emitidas } = armar();

    await servicio.emitir(500, DIRECTOR);

    const dato = emitidas[0].datoAislado as unknown as DatoAislado;
    expect(Object.keys(dato).sort()).toEqual([
      'conductor',
      'funcionario',
      'horario',
      'placa',
    ]);
    expect(dato.horario).toBe('18H00 A 23H30');
    expect(dato.conductor?.nombre).toBe('VIVANCO JORGE');
    expect(dato.placa).toBe('PMA7892');
  });

  it('el identificador del operativo NO viaja dentro del dato aislado', async () => {
    const { servicio, emitidas } = armar();

    await servicio.emitir(500, DIRECTOR);

    // Está en el código de la orden, que identifica al documento; no en su contenido.
    expect(JSON.stringify(emitidas[0].datoAislado)).not.toContain('ICNECU');
    expect(emitidas[0].codigo).toContain('ICNECU-001-31-JUL-2026');
  });

  it('caso 3 · un operativo sin personal no se puede emitir', async () => {
    const { servicio, crear } = armar({
      operativoActual: operativo({ personal: [] }),
    });

    const fallo = await capturar(servicio.emitir(500, DIRECTOR));

    expect(fallo).toBeInstanceOf(ReglaNegocioError);
    expect((fallo as ReglaNegocioError).message).toContain(
      'no tiene personal asignado',
    );
    expect((fallo as ReglaNegocioError).message).toContain('ICNECU-001');
    expect(crear).not.toHaveBeenCalled();
  });

  it('flujo secuencial · sin la matriz firmada no se emite (409 CUADRO_SIN_FIRMAR, PV-34)', async () => {
    const { servicio, crear } = armar({
      operativoActual: operativo({
        cuadro: { id: 9, fecha: JORNADA, estado: 'APROBADO' },
      }),
    });

    const fallo = await capturar(servicio.emitir(500, DIRECTOR));

    expect(fallo).toBeInstanceOf(ReglaNegocioError);
    expect((fallo as ReglaNegocioError).code).toBe('CUADRO_SIN_FIRMAR');
    expect((fallo as ReglaNegocioError).message).toBe(MOTIVO_CUADRO_SIN_FIRMAR);
    expect(crear).not.toHaveBeenCalled();
  });

  it('un operativo inexistente produce 404', async () => {
    const { servicio } = armar({ operativoActual: null });

    await expect(servicio.emitir(500, DIRECTOR)).rejects.toBeInstanceOf(
      RecursoNoEncontradoError,
    );
  });

  it('sin conductor asignado, la orden se emite igual y lo dice', async () => {
    const { servicio, emitidas } = armar({
      operativoActual: operativo({ conductor: null, vehiculo: null }),
    });

    await servicio.emitir(500, DIRECTOR);

    const dato = emitidas[0].datoAislado as unknown as DatoAislado;
    expect(dato.conductor).toBeNull();
    expect(dato.placa).toBeNull();
  });

  it('audita la emisión dentro de la transacción', async () => {
    const { servicio, registrar } = armar();

    await servicio.emitir(500, DIRECTOR);

    expect(registrar).toHaveBeenCalledWith(
      expect.objectContaining({
        entidad: 't_orden_servicio',
        accion: AccionAuditoria.EMITIR,
        operativoId: 500,
        usuario: 5,
      }),
      CLIENTE,
    );
  });

  it('el evento no lleva los nombres de las personas', async () => {
    const { servicio, log } = armar();

    await servicio.emitir(500, DIRECTOR);

    expect(log).toHaveBeenCalledWith(
      'Órdenes de servicio emitidas',
      expect.objectContaining({ ordenes: 1 }),
    );
    expect(JSON.stringify(log.mock.calls)).not.toContain('BENAVIDES');
  });
});

/*
  UNA ORDEN POR PERSONA, CON EL FORMATO DE SU ÁREA (2026-10-27).
*/
describe('Emisión · una orden por persona y el formato de su área', () => {
  it('un operativo con 2 personas genera 2 órdenes, una por cada una', async () => {
    const { servicio, emitidas } = armar({
      operativoActual: operativo({
        personal: [persona(101, 'BENAVIDES'), persona(102, 'CAMPAÑA')],
      }),
    });

    await servicio.emitir(500, DIRECTOR);

    expect(emitidas.map((orden) => orden.funcionarioId)).toEqual([101, 102]);
  });

  it('una patrulla mixta usa un formato distinto por persona, según su área', async () => {
    const { servicio, emitidas } = armar({
      operativoActual: operativo({
        personal: [
          persona(101, 'BENAVIDES', AreaPersonal.GENERAL),
          persona(102, 'CAMPAÑA', AreaPersonal.TECNICO),
          persona(103, 'DIAZ', AreaPersonal.INSTRUCCION),
        ],
      }),
    });

    await servicio.emitir(500, DIRECTOR);

    // Inspector General y Técnico → Inspecciones (79); Instrucción → DMIT (78).
    expect(
      emitidas.map((orden) => [orden.funcionarioId, orden.plantillaId]),
    ).toEqual([
      [101, 79],
      [102, 79],
      [103, 78],
    ]);
  });

  it('un área sin formato no recibe orden y se avisa; las demás del operativo sí se emiten', async () => {
    const { servicio, emitidas } = armar({
      sinFormato: [RolDepartamental.DMIT_INSTRUCTOR],
      operativoActual: operativo({
        personal: [
          persona(101, 'BENAVIDES', AreaPersonal.GENERAL),
          persona(103, 'DIAZ', AreaPersonal.INSTRUCCION),
        ],
      }),
    });

    const { sinFormato } = await servicio.emitir(500, DIRECTOR);

    expect(emitidas.map((orden) => orden.funcionarioId)).toEqual([101]);
    expect(sinFormato).toEqual([
      {
        funcionarioId: 103,
        funcionario: 'DIAZ NOMBRE',
        area: AreaPersonal.INSTRUCCION,
        mensaje:
          'No hay formato de orden para DMIT · Instrucción. Configúrelo en Editar plantilla.',
      },
    ]);
  });
});

describe('INV-25 · la reemisión (caso 7 del plan)', () => {
  it('anula la anterior antes de escribir la nueva', async () => {
    const { servicio, anularVigentes, crear } = armar({
      emisionesPrevias: 1,
      anuladas: 1,
    });

    await servicio.emitir(500, DIRECTOR);

    expect(anularVigentes).toHaveBeenCalledWith(500, 101, CLIENTE);
    expect(crear).toHaveBeenCalled();
  });

  it('el código de la nueva emisión se distingue del de la primera', async () => {
    const primera = armar({ emisionesPrevias: 0 });
    await primera.servicio.emitir(500, DIRECTOR);

    const segunda = armar({ emisionesPrevias: 1, anuladas: 1 });
    await segunda.servicio.emitir(500, DIRECTOR);

    expect(primera.emitidas[0].codigo).toMatch(/-1$/);
    expect(segunda.emitidas[0].codigo).toMatch(/-2$/);
    expect(primera.emitidas[0].codigo).not.toBe(segunda.emitidas[0].codigo);
  });

  it('la reemisión deja traza del cambio de vigencia', async () => {
    const { servicio, registrar } = armar({
      emisionesPrevias: 1,
      anuladas: 1,
    });

    await servicio.emitir(500, DIRECTOR);

    expect(registrar).toHaveBeenCalledWith(
      expect.objectContaining({
        cambios: [
          { campo: 'oser_vigente', valorAnterior: 'true', valorNuevo: 'false' },
        ],
      }),
      CLIENTE,
    );
  });

  it('la primera emisión no registra cambio de vigencia: no había nada que anular', async () => {
    const { servicio, registrar } = armar();

    await servicio.emitir(500, DIRECTOR);

    expect(registrar).toHaveBeenCalledWith(
      expect.objectContaining({ cambios: undefined }),
      CLIENTE,
    );
  });
});

describe('F21 · solo la Dirección emite', () => {
  it('un emisor sin rol DIRECTOR recibe 403 y no se escribe nada', async () => {
    const { servicio, crear, anularVigentes } = armar();

    const fallo = await capturar(
      servicio.emitir(500, {
        usuarioId: 9,
        nombre: 'OTRO',
        roles: [RolDepartamental.DMIP_OPERATIVOS],
      }),
    );

    expect(fallo).toBeInstanceOf(AutorizacionError);
    expect((fallo as AutorizacionError).statusCode).toBe(403);
    expect((fallo as AutorizacionError).message).toBe(
      'Solo la Dirección emite órdenes de servicio.',
    );
    expect(crear).not.toHaveBeenCalled();
    expect(anularVigentes).not.toHaveBeenCalled();
  });

  it('un emisor con DIRECTOR entre varios roles sí emite', async () => {
    const { servicio, crear } = armar();

    await servicio.emitir(500, {
      usuarioId: 5,
      nombre: 'CARRERA LUIS',
      roles: [RolDepartamental.DAF, RolDepartamental.DIRECTOR],
    });

    expect(crear).toHaveBeenCalled();
  });
});

describe('F · el firmante se congela en la orden (desde la plantilla)', () => {
  it('guarda una copia con el firmante de los datos generales de la plantilla', async () => {
    const { servicio, emitidas } = armar({
      datosGenerales: {
        firmante: 'Mgs. CARRERA LUIS',
        firmanteCargo: 'DIRECTOR METROPOLITANO DE INSPECCIÓN',
        firmanteDependencia: 'AMC',
      },
    });

    await servicio.emitir(500, DIRECTOR);

    expect(emitidas[0].firmante).toEqual(
      expect.objectContaining({
        nombre: 'Mgs. CARRERA LUIS',
        cargo: 'DIRECTOR METROPOLITANO DE INSPECCIÓN',
        dependencia: 'AMC',
        usuarioId: 5,
      }),
    );
  });
});

describe('G · numeración AMC-OS', () => {
  it('una primera emisión nace en BORRADOR y NO consume número (no hay editables)', async () => {
    const { servicio, emitidas, asignarNumero, siguienteSecuencial } = armar({
      firmanteCargo: 'CARGO',
      firmanteDependencia: 'DEP',
    });

    await servicio.emitir(500, DIRECTOR);

    expect(emitidas[0].numeroSecuencial).toBeNull();
    expect(emitidas[0].numeroAnio).toBeNull();
    expect(siguienteSecuencial).not.toHaveBeenCalled();
    expect(asignarNumero).not.toHaveBeenCalled();
  });

  it('la reemisión CONSERVA el número de la vigente anterior y no consume otro', async () => {
    const { servicio, emitidas, siguienteSecuencial, asignarNumero } = armar({
      emisionesPrevias: 1,
      anuladas: 1,
      firmanteCargo: 'CARGO',
      firmanteDependencia: 'DEP',
      anterior: {
        editables: {
          numeroMemorando: 'M-1',
          paraCargo: 'C',
          paraDependencia: 'D',
        },
        firmante: { nombre: 'X', cargo: 'CARGO', dependencia: 'DEP' },
        numeroSecuencial: 5572,
        numeroAnio: 2026,
      },
      siguienteSecuencial: 9999,
    });

    await servicio.emitir(500, DIRECTOR);

    expect(emitidas[0].numeroSecuencial).toBe(5572);
    expect(emitidas[0].numeroAnio).toBe(2026);
    expect(siguienteSecuencial).not.toHaveBeenCalled();
    expect(asignarNumero).not.toHaveBeenCalled();
  });

  /** La forma que devuelve `paraCompletar` (orden + persona + jornada + número), para los faltantes. */
  const ordenParaCompletar = (parcial: Record<string, unknown> = {}) => ({
    id: 42,
    vigente: true,
    firmante: { nombre: 'X', cargo: 'CARGO', dependencia: 'DEP' },
    // Generada por el Director en sesión, con su plantilla v1 (2026-10-05).
    directorId: DIRECTOR.usuarioId,
    plantillaId: 77,
    plantillaVersion: 1,
    numeroSecuencial: null,
    numeroAnio: null,
    emitidaEn: new Date('2026-10-02T12:00:00Z'),
    funcionario: {
      nombres: 'NOMBRE',
      apellidos: 'BENAVIDES',
      cargo: null,
      // La dependencia se deriva de la dirección: con ella configurada, deja de faltar.
      direccion: RolDepartamental.DMIP_OPERATIVOS,
    },
    operativo: { cuadro: { fecha: JORNADA, estado: 'CERRADO' } },
    ...parcial,
  });

  it('al COMPLETAR los requeridos de un borrador vigente, se le asigna el número', async () => {
    const { servicio, paraCompletar, siguienteSecuencial, asignarNumero } =
      armar({
        firmanteCargo: 'CARGO',
        firmanteDependencia: 'DEP',
        // Datos generales del Director (plantilla) completos, con la tabla de control.
        datosGenerales: DATOS_GENERALES_LLENOS,
        siguienteSecuencial: 5572,
      });
    paraCompletar.mockResolvedValue(ordenParaCompletar());

    // La ficha no tiene cargo y aun así se numera: el cargo sin dato va en blanco (2026-10-08).
    await servicio.guardarEditables(
      'OS-ABC-101-1',
      { numeroMemorando: 'M-1' },
      DIRECTOR.usuarioId,
    );

    expect(siguienteSecuencial).toHaveBeenCalledWith(2026, CLIENTE);
    expect(asignarNumero).toHaveBeenCalledWith(42, 2026, 5572, CLIENTE);
  });

  it('editar una orden FIRMADA borra su firma y lo deja en la auditoría (2026-11-10)', async () => {
    const { servicio, paraCompletar, borrarFirma, registrar } = armar({
      firmanteCargo: 'CARGO',
      firmanteDependencia: 'DEP',
      datosGenerales: DATOS_GENERALES_LLENOS,
    });
    paraCompletar.mockResolvedValue(
      ordenParaCompletar({ numeroSecuencial: 7, numeroAnio: 2026 }),
    );
    borrarFirma.mockResolvedValue(1);

    await servicio.guardarEditables(
      'OS-ABC-101-1',
      { numeroMemorando: 'M-2' },
      DIRECTOR.usuarioId,
    );

    expect(borrarFirma).toHaveBeenCalledWith(42, CLIENTE);
    expect(registrar).toHaveBeenCalledWith(
      expect.objectContaining({
        cambios: [
          {
            campo: 'firma',
            valorAnterior: 'firmada',
            valorNuevo: 'sin firmar',
          },
        ],
      }),
      CLIENTE,
    );
  });

  it('completar un borrador AÚN incompleto no asigna número', async () => {
    const { servicio, paraCompletar, siguienteSecuencial, asignarNumero } =
      armar({
        firmanteCargo: 'CARGO',
        firmanteDependencia: 'DEP',
        // Falta quién elabora en la PLANTILLA (2026-10-08): la orden sigue en borrador.
        datosGenerales: { ...DATOS_GENERALES_LLENOS, elaboradoPor: '' },
      });
    paraCompletar.mockResolvedValue(ordenParaCompletar());

    await servicio.guardarEditables(
      'OS-ABC-101-1',
      { numeroMemorando: 'M-1' },
      DIRECTOR.usuarioId,
    );

    expect(siguienteSecuencial).not.toHaveBeenCalled();
    expect(asignarNumero).not.toHaveBeenCalled();
  });

  it('una orden que YA tiene número no se renumera al editar', async () => {
    const { servicio, paraCompletar, siguienteSecuencial, asignarNumero } =
      armar({
        firmanteCargo: 'CARGO',
        firmanteDependencia: 'DEP',
        datosGenerales: DATOS_GENERALES_LLENOS,
      });
    paraCompletar.mockResolvedValue(
      ordenParaCompletar({ numeroSecuencial: 5572, numeroAnio: 2026 }),
    );

    await servicio.guardarEditables(
      'OS-ABC-101-1',
      { numeroMemorando: 'M-1' },
      DIRECTOR.usuarioId,
    );

    expect(siguienteSecuencial).not.toHaveBeenCalled();
    expect(asignarNumero).not.toHaveBeenCalled();
  });

  it('guardar editables sobre una orden inexistente da 404', async () => {
    const { servicio } = armar();

    const fallo = await capturar(
      servicio.guardarEditables(
        'OS-NO-EXISTE',
        { numeroMemorando: 'M-1' },
        DIRECTOR.usuarioId,
      ),
    );

    expect(fallo).toBeInstanceOf(RecursoNoEncontradoError);
  });
});

/* ═══════════════════════════════════════════════════════════════════════════════
   TABLA DE CONTROL DESDE LA PLANTILLA (2026-10-08)

   El NUT dejó de imprimirse y la config del día dejó de editarse: «elaborado por» y las siglas de la
   unidad viven en los datos generales de la plantilla de cada Director, versionados con ella. Una
   orden resuelta con una versión ANTERIOR conserva lo de entonces por el respaldo.
   ═══════════════════════════════════════════════════════════════════════════════ */

describe('Tabla de control desde la plantilla (2026-10-08)', () => {
  /** Una orden tal como la devuelve `buscarPorCodigo`, generada por `directorId` con su plantilla. */
  const ordenDelDirector = (
    directorId: number,
    plantillaId: number,
    editables: Record<string, string> | null = null,
  ) => ({
    id: 9,
    codigo: `OS-ABC-${directorId}-1`,
    vigente: true,
    firmante: { nombre: 'X', cargo: 'C', dependencia: 'D' },
    directorId,
    plantillaId,
    plantillaVersion: 2,
    editables,
    numeroSecuencial: null,
    numeroAnio: null,
    emitidaEn: new Date('2026-07-31T12:00:00Z'),
    funcionarioId: 101,
    funcionario: {
      nombres: 'NOMBRE',
      apellidos: 'BENAVIDES',
      cargo: null,
      direccion: RolDepartamental.DMIP_OPERATIVOS,
      telefono: null,
    },
    operativo: { cuadro: { fecha: JORNADA, estado: 'CERRADO' } },
  });

  it('la fila sale con la acción, quién elabora y las siglas de la plantilla, y la fecha de emisión', async () => {
    const { servicio, buscarPorCodigo, versionesDePlantilla } = armar();
    buscarPorCodigo.mockResolvedValueOnce(ordenDelDirector(14, 1));
    versionesDePlantilla.mockResolvedValueOnce([
      {
        plantillaId: 1,
        version: 2,
        apartados: null,
        datosGenerales: {
          ...DATOS_GENERALES_LLENOS,
          accion: 'Revisado por',
          elaboradoPor: 'Jose Sosa',
          siglasUnidad: 'dmi',
        },
      },
    ]);

    const datos = await servicio.datosDeMemorando('OS-ABC-14-1');

    expect(datos.accion).toBe('Revisado por');
    expect(datos.elaboradoPor).toBe('Jose Sosa');
    // Las siglas se normalizan a mayúsculas.
    expect(datos.siglasUnidad).toBe('DMI');
    // La fecha es la del día en que se emitió la orden (automática).
    expect(datos.fechaEmision).toBe('31/07/2026');
    // El NUT ya no viaja al documento.
    expect(datos).not.toHaveProperty('nut');
  });

  it('«Fecha de emisión» y el encabezado son el día de EMISIÓN en Quito, no el de la jornada (2026-11-12)', async () => {
    const { servicio, buscarPorCodigo, versionesDePlantilla } = armar();
    // Emitida el 30/07 a las 21H30 de Quito (ya es 31/07 en UTC) para la jornada del 31/07.
    buscarPorCodigo.mockResolvedValueOnce({
      ...ordenDelDirector(14, 1),
      emitidaEn: new Date('2026-07-31T02:30:00Z'),
    });
    versionesDePlantilla.mockResolvedValueOnce([
      {
        plantillaId: 1,
        version: 2,
        apartados: null,
        datosGenerales: DATOS_GENERALES_LLENOS,
      },
    ]);

    const datos = await servicio.datosDeMemorando('OS-ABC-14-1');

    expect(datos.fechaEmision).toBe('30/07/2026');
    expect(datos.ciudadFecha).toMatch(/30 de julio de 2026$/);
  });

  it('dos Directores obtienen valores distintos, cada uno según SU plantilla', async () => {
    const { servicio, buscarPorCodigo, versionesDePlantilla } = armar();
    const dePlantilla = (
      plantillaId: number,
      nombre: string,
      siglas: string,
    ) => ({
      plantillaId,
      version: 2,
      apartados: null,
      datosGenerales: {
        ...DATOS_GENERALES_LLENOS,
        elaboradoPor: nombre,
        siglasUnidad: siglas,
      },
    });
    buscarPorCodigo
      .mockResolvedValueOnce(ordenDelDirector(14, 1))
      .mockResolvedValueOnce(ordenDelDirector(20, 2));
    versionesDePlantilla
      .mockResolvedValueOnce([dePlantilla(1, 'Jose Sosa', 'DMI')])
      .mockResolvedValueOnce([dePlantilla(2, 'Ana Simbaña', 'DMIT')]);

    const primera = await servicio.datosDeMemorando('OS-ABC-14-1');
    const segunda = await servicio.datosDeMemorando('OS-ABC-20-1');

    expect([primera.elaboradoPor, primera.siglasUnidad]).toEqual([
      'Jose Sosa',
      'DMI',
    ]);
    expect([segunda.elaboradoPor, segunda.siglasUnidad]).toEqual([
      'Ana Simbaña',
      'DMIT',
    ]);
  });

  it('sin quién elabora o sin siglas en la plantilla, la orden es Borrador por un faltante de origen «plantilla»', async () => {
    const { servicio, buscarPorCodigo, versionesDePlantilla } = armar();
    buscarPorCodigo.mockResolvedValueOnce(ordenDelDirector(14, 1));
    versionesDePlantilla.mockResolvedValueOnce([
      {
        plantillaId: 1,
        version: 2,
        apartados: null,
        datosGenerales: {
          ...DATOS_GENERALES_LLENOS,
          elaboradoPor: '',
          siglasUnidad: '',
        },
      },
    ]);

    const datos = await servicio.datosDeMemorando('OS-ABC-14-1');

    expect(datos.esBorrador).toBe(true);
    const faltantes = await servicio.faltantesPorCodigo([
      ordenDelDirector(14, 1),
    ] as unknown as Parameters<typeof servicio.faltantesPorCodigo>[0]);
    expect(faltantes.get('OS-ABC-14-1')).toEqual(
      expect.arrayContaining([
        {
          token: 'elaboradoPor',
          etiqueta: 'Elaborado por',
          origen: 'plantilla',
        },
        {
          token: 'siglasUnidad',
          etiqueta: 'Siglas de la unidad',
          origen: 'plantilla',
        },
      ]),
    );
  });

  it('sin NUT ya no hay faltante: con la plantilla completa, nada de «NUT» en los faltantes', async () => {
    const { servicio } = armar({
      datosGenerales: DATOS_GENERALES_LLENOS,
    });

    const faltantes = await servicio.faltantesPorCodigo([
      ordenDelDirector(5, 77, { paraCargo: 'Agente' }),
    ] as unknown as Parameters<typeof servicio.faltantesPorCodigo>[0]);

    expect(faltantes.get('OS-ABC-5-1')).toEqual([]);
  });

  it('una versión ANTERIOR a la tabla de control usa el respaldo: «elaborado por» del día y siglas del parámetro', async () => {
    const { servicio, buscarPorCodigo, obtenerConfigCuadro } = armar({
      legada: true,
      datosGenerales: DATOS_GENERALES_LLENOS,
      configCuadro: { elaboradoPor: 'Bryam Simbaña' },
      siglasUnidad: 'amc-dmi',
    });
    buscarPorCodigo.mockResolvedValueOnce(ordenDelDirector(5, 77));

    const datos = await servicio.datosDeMemorando('OS-ABC-5-1');

    expect(obtenerConfigCuadro).toHaveBeenCalledWith(JORNADA);
    expect(datos.accion).toBe('Elaborado por');
    expect(datos.elaboradoPor).toBe('Bryam Simbaña');
    expect(datos.siglasUnidad).toBe('AMC-DMI');
  });

  it('una versión ANTERIOR sin siglas en el parámetro toma las que se guardaron en la orden', async () => {
    const { servicio, buscarPorCodigo } = armar({
      legada: true,
      datosGenerales: DATOS_GENERALES_LLENOS,
    });
    buscarPorCodigo.mockResolvedValueOnce(
      ordenDelDirector(5, 77, { siglasUnidad: 'GADDMQ-AMC' }),
    );

    const datos = await servicio.datosDeMemorando('OS-ABC-5-1');

    expect(datos.siglasUnidad).toBe('GADDMQ-AMC');
  });

  it('al guardar la plantilla, las siglas quedan en mayúsculas y la acción vacía vuelve a «Elaborado por»', async () => {
    const { servicio, guardarNuevaVersion } = armar();

    const devuelto = await servicio.guardarPlantilla(
      RolDepartamental.DMIP_OPERATIVOS,
      [],
      { ...DATOS_GENERALES_LLENOS, accion: '  ', siglasUnidad: ' dmi ' },
      DIRECTOR.usuarioId,
    );

    expect(devuelto.datosGenerales.accion).toBe('Elaborado por');
    expect(devuelto.datosGenerales.siglasUnidad).toBe('DMI');
    expect(guardarNuevaVersion).toHaveBeenCalledWith(
      77,
      [],
      expect.objectContaining({ accion: 'Elaborado por', siglasUnidad: 'DMI' }),
      expect.objectContaining({ mostrarEncabezado: true }),
      DIRECTOR.usuarioId,
      CLIENTE,
    );
  });

  it('un formato sin configurar se propone con «Elaborado por» y las siglas del parámetro', async () => {
    const { servicio } = armar({
      siglasUnidad: 'dmi',
      sinFormato: [RolDepartamental.DMIP_OPERATIVOS],
    });

    const plantilla = await servicio.formatoDe(
      RolDepartamental.DMIP_OPERATIVOS,
    );

    expect(plantilla.datosGenerales).toEqual(
      expect.objectContaining({
        accion: 'Elaborado por',
        elaboradoPor: '',
        siglasUnidad: 'DMI',
      }),
    );
  });

  /* CARGO DESDE LA FICHA (2026-10-08): sale de `func_cargo`; sin dato va en blanco, sin faltante. */

  it('el cargo sale de la ficha de Personal aunque la orden guarde un `paraCargo` antiguo', async () => {
    const { servicio, buscarPorCodigo } = armar({
      datosGenerales: DATOS_GENERALES_LLENOS,
    });
    const orden = ordenDelDirector(5, 77, { paraCargo: 'Agente antiguo' });
    buscarPorCodigo.mockResolvedValueOnce({
      ...orden,
      funcionario: { ...orden.funcionario, cargo: '  Inspector General ' },
    });

    const datos = await servicio.datosDeMemorando('OS-ABC-5-1');

    expect(datos.para.cargo).toBe('Inspector General');
  });

  it('una ficha SIN cargo deja el cargo en blanco y no es faltante', async () => {
    const { servicio, buscarPorCodigo } = armar({
      datosGenerales: DATOS_GENERALES_LLENOS,
    });
    buscarPorCodigo.mockResolvedValueOnce(ordenDelDirector(5, 77));

    const datos = await servicio.datosDeMemorando('OS-ABC-5-1');
    const faltantes = await servicio.faltantesPorCodigo([
      ordenDelDirector(5, 77),
    ] as unknown as Parameters<typeof servicio.faltantesPorCodigo>[0]);

    expect(datos.para.cargo).toBe('');
    expect(faltantes.get('OS-ABC-5-1')).toEqual([]);
  });

  it('{{cargo}} en el cuerpo, sin cargo en la ficha, queda en blanco y no como «[Cargo…]»', async () => {
    const { servicio, buscarPorCodigo, versionesDePlantilla } = armar();
    buscarPorCodigo.mockResolvedValueOnce(ordenDelDirector(14, 1));
    versionesDePlantilla.mockResolvedValueOnce([
      {
        plantillaId: 1,
        version: 2,
        apartados: [
          { titulo: 'PARA', tipo: 'texto', contenido: 'Cargo: {{cargo}}.' },
        ],
        datosGenerales: DATOS_GENERALES_LLENOS,
      },
    ]);

    const datos = await servicio.datosDeMemorando('OS-ABC-14-1');

    expect(JSON.stringify(datos)).not.toContain('[Cargo');
    expect(datos.apartados[0].contenido).toBe('Cargo: .');
  });
});

describe('F · el firmante de la plantilla promueve los borradores al guardarla', () => {
  /** Un borrador de cualquier jornada tal como lo devuelve `borradoresDeDirector` (lleva su fecha). */
  const borradorGlobal = (firmante: unknown) => ({
    id: 7,
    codigo: 'OS-ICNECU-001-101-1',
    firmante,
    // Lo único pendiente era el firmante. El `paraCargo` viejo se conserva en el JSON pero no se lee.
    editables: { paraCargo: 'Agente de control' },
    numeroSecuencial: null,
    numeroAnio: null,
    emitidaEn: new Date('2026-07-31T12:00:00Z'),
    funcionario: {
      nombres: 'NOMBRE',
      apellidos: 'BENAVIDES',
      cargo: 'Agente de control',
      direccion: RolDepartamental.DMIP_OPERATIVOS,
    },
    operativo: { cuadro: { fecha: JORNADA, estado: 'CERRADO' } },
  });

  it('re-sella el firmante incompleto de un borrador y lo promueve a Vigente con su número', async () => {
    const { servicio, actualizarFirmante, asignarNumero, siguienteSecuencial } =
      armar({
        siguienteSecuencial: 5572,
        borradores: [
          borradorGlobal({ nombre: '', cargo: '', dependencia: '' }),
        ],
      });

    await servicio.guardarPlantilla(
      RolDepartamental.DMIP_OPERATIVOS,
      [],
      DATOS_GENERALES_LLENOS,
      DIRECTOR.usuarioId,
    );

    // Se re-sella la copia del firmante incompleta con lo guardado en la plantilla…
    expect(actualizarFirmante).toHaveBeenCalledWith(
      7,
      expect.objectContaining({
        nombre: 'Mgs. CARRERA LUIS',
        cargo: 'Director Metropolitano',
        dependencia: 'Dirección Metropolitana de Inspección',
      }),
      CLIENTE,
    );
    // …y, sin más faltantes, el borrador recibe su número AMC-OS.
    expect(siguienteSecuencial).toHaveBeenCalledWith(2026, CLIENTE);
    expect(asignarNumero).toHaveBeenCalledWith(7, 2026, 5572, CLIENTE);
  });

  it('no re-sella una firma ya válida (F20)', async () => {
    const { servicio, actualizarFirmante } = armar({
      borradores: [
        borradorGlobal({ nombre: 'X', cargo: 'C', dependencia: 'D' }),
      ],
    });

    await servicio.guardarPlantilla(
      RolDepartamental.DMIP_OPERATIVOS,
      [],
      DATOS_GENERALES_LLENOS,
      DIRECTOR.usuarioId,
    );

    expect(actualizarFirmante).not.toHaveBeenCalled();
  });
});

describe('RN-49 · la consulta propia', () => {
  it('caso 6 del plan · filtra por el funcionario del usuario autenticado', async () => {
    const { servicio, listarDeFuncionario } = armar({
      funcionarioDeUsuario: 101,
    });

    await servicio.consultarPropias(7);

    // El 7 es el usuario; el 101 es su funcionario. No hay parámetro que lo altere.
    expect(listarDeFuncionario).toHaveBeenCalledWith(101, undefined);
  });

  it('un usuario sin ficha de personal recibe una explicación, no una lista vacía', async () => {
    const { servicio, listarDeFuncionario } = armar({
      funcionarioDeUsuario: null,
    });

    const fallo = await capturar(servicio.consultarPropias(5));

    expect(fallo).toBeInstanceOf(RecursoNoEncontradoError);
    expect((fallo as RecursoNoEncontradoError).message).toContain(
      'ficha de personal',
    );
    expect(listarDeFuncionario).not.toHaveBeenCalled();
  });

  it('acepta acotar desde una fecha', async () => {
    const { servicio, listarDeFuncionario } = armar();

    await servicio.consultarPropias(7, JORNADA);

    expect(listarDeFuncionario).toHaveBeenCalledWith(101, JORNADA);
  });
});

describe('OrdenServicioService · previsualizar la plantilla', () => {
  it('genera un PDF de muestra con los apartados en edición (para la vista previa del editor)', async () => {
    const { servicio } = armar();

    const pdf = await servicio.previsualizarPlantilla(
      RolDepartamental.DMIP_OPERATIVOS,
      [
        {
          id: 'a',
          titulo: 'PRIMERO',
          tipo: 'texto',
          contenido: 'Para {{nombre}}.',
        },
        { id: 'b', titulo: 'CUARTO', tipo: 'operativos', contenido: '' },
      ],
      undefined,
    );

    expect(pdf.subarray(0, 5).toString('latin1')).toBe('%PDF-');
    expect(pdf.length).toBeGreaterThan(1000);
  });

  it('acepta los datos generales EN BORRADOR del body, firmante incluido, y genera la vista previa genérica (D17)', async () => {
    const { servicio, plantillaDeDepartamento } = armar();

    const pdf = await servicio.previsualizarPlantilla(
      RolDepartamental.DMIP_OPERATIVOS,
      [
        {
          id: 'a',
          titulo: 'SEGUNDO',
          tipo: 'texto',
          contenido:
            '**{{direccionResponsable}}** asignó al **{{designado}}**.',
        },
      ],
      {
        direccionResponsable: 'Dirección Metropolitana de Inspección',
        numeroMemorando: 'MEM-PRUEBA-1',
        fechaMemorando: '2026-06-17',
        designado: 'Mgs. Ana Simbaña (Funcionario Directivo 9)',
        firmante: 'Mgs. Ana Simbaña',
        firmanteCargo: 'Funcionario Directivo 9',
        firmanteDependencia: 'Dirección Metropolitana de Inspección',
      },
      // La configuración EN EDICIÓN (2026-11-11): con ella tampoco hace falta el formato guardado.
      {
        mostrarEncabezado: true,
        mostrarTablaControl: true,
        columnasApartado4: ['fecha'],
        idsTablaInferior: true,
      },
    );

    expect(pdf.subarray(0, 5).toString('latin1')).toBe('%PDF-');
    // Con el borrador del body no hace falta leer el formato guardado.
    expect(plantillaDeDepartamento).not.toHaveBeenCalled();
  });

  it('sin borrador en el body usa los datos generales del FORMATO elegido', async () => {
    const { servicio, plantillaDeDepartamento } = armar();

    await servicio.previsualizarPlantilla(
      RolDepartamental.DMIT_INSTRUCTOR,
      [{ id: 'a', titulo: 'PRIMERO', tipo: 'texto', contenido: 'Texto.' }],
      undefined,
    );

    expect(plantillaDeDepartamento).toHaveBeenCalledWith(
      RolDepartamental.DMIT_INSTRUCTOR,
    );
  });
});

describe('Formato por departamento (2026-10-27)', () => {
  it('cada departamento obtiene SU formato: se busca por el departamento', async () => {
    const { servicio, plantillaDeDepartamento } = armar();
    plantillaDeDepartamento.mockImplementation(
      (departamento: RolDepartamental) =>
        Promise.resolve({
          id: departamento === RolDepartamental.DMIT_INSTRUCTOR ? 78 : 79,
          directorId: null,
          departamento,
          version: 1,
          apartados: null,
          datosGenerales: {
            firmante:
              departamento === RolDepartamental.DMIT_INSTRUCTOR
                ? 'DMIT'
                : 'DMIP',
          },
        }),
    );

    const instruccion = await servicio.formatoDe(
      RolDepartamental.DMIT_INSTRUCTOR,
    );
    const inspecciones = await servicio.formatoDe(
      RolDepartamental.DMIP_INSPECCIONES,
    );

    expect(instruccion.id).toBe(78);
    expect(instruccion.datosGenerales.firmante).toBe('DMIT');
    expect(inspecciones.id).toBe(79);
    expect(inspecciones.datosGenerales.firmante).toBe('DMIP');
  });

  it('los tres formatos salen en orden, y uno sin configurar llega propuesto (sin id, versión 0)', async () => {
    const { servicio, crearPlantillaDepartamento } = armar({
      sinFormato: [RolDepartamental.DMIP_INSPECCIONES],
    });

    const formatos = await servicio.formatos();

    expect(formatos.map((formato) => formato.departamento)).toEqual([
      RolDepartamental.DMIT_INSTRUCTOR,
      RolDepartamental.DMIP_OPERATIVOS,
      RolDepartamental.DMIP_INSPECCIONES,
    ]);
    expect(formatos.map((formato) => formato.id)).toEqual([78, 77, null]);
    expect(formatos[2].version).toBe(0);
    expect(formatos[2].datosGenerales.direccionResponsable).toBe(
      'Dirección Metropolitana de Inspección',
    );
    // Proponerlo no lo guarda: se crea al primer «Guardar».
    expect(crearPlantillaDepartamento).not.toHaveBeenCalled();
  });

  it('un formato guardado SIN los campos nuevos no falla: lo ausente queda vacío (faltante), sin respaldos', async () => {
    const { servicio, plantillaDeDepartamento } = armar();
    plantillaDeDepartamento.mockResolvedValueOnce({
      id: 77,
      directorId: null,
      departamento: RolDepartamental.DMIP_OPERATIVOS,
      version: 1,
      apartados: null,
      datosGenerales: { numeroMemorando: 'MEMO-1' },
    });

    const { datosGenerales } = await servicio.formatoDe(
      RolDepartamental.DMIP_OPERATIVOS,
    );

    expect(datosGenerales).toEqual({
      direccionResponsable: '',
      numeroMemorando: 'MEMO-1',
      fechaMemorando: '',
      designado: '',
      firmante: '',
      firmanteCargo: '',
      firmanteDependencia: '',
      // Tabla de control (2026-10-08): la acción tiene valor por omisión; lo demás queda vacío.
      accion: 'Elaborado por',
      elaboradoPor: '',
      siglasUnidad: '',
    });
  });

  it('editar el formato de Instrucción no cambia los otros dos: una versión de ESE formato y sus borradores', async () => {
    const {
      servicio,
      guardarNuevaVersion,
      borradoresDePlantilla,
      registrar,
      crear,
      anularVigentes,
    } = armar();

    const apartados = [
      {
        id: 'a1',
        titulo: 'APARTADO PRIMERO',
        tipo: 'texto',
        contenido: 'Nuevo texto.',
      },
    ] as unknown as Parameters<typeof servicio.guardarPlantilla>[1];

    const devuelto = await servicio.guardarPlantilla(
      RolDepartamental.DMIT_INSTRUCTOR,
      apartados,
      DATOS_GENERALES_LLENOS,
      DIRECTOR.usuarioId,
    );

    // UNA versión nueva, solo del formato de Instrucción (78), dentro de la transacción.
    expect(guardarNuevaVersion).toHaveBeenCalledTimes(1);
    expect(guardarNuevaVersion).toHaveBeenCalledWith(
      78,
      apartados,
      DATOS_GENERALES_LLENOS,
      expect.objectContaining({ mostrarEncabezado: true }),
      DIRECTOR.usuarioId,
      CLIENTE,
    );
    expect(devuelto.version).toBe(2);
    expect(devuelto.departamento).toBe(RolDepartamental.DMIT_INSTRUCTOR);
    expect(devuelto.datosGenerales).toEqual(DATOS_GENERALES_LLENOS);
    expect(registrar).toHaveBeenCalledWith(
      expect.objectContaining({
        entidad: 't_plantilla_orden',
        entidadId: 78,
        accion: AccionAuditoria.ACTUALIZAR,
        usuario: DIRECTOR.usuarioId,
      }),
      CLIENTE,
    );
    // Solo los borradores de ESE formato; nada se reemite ni se anula.
    expect(borradoresDePlantilla).toHaveBeenCalledTimes(1);
    expect(borradoresDePlantilla).toHaveBeenCalledWith(78, CLIENTE);
    expect(crear).not.toHaveBeenCalled();
    expect(anularVigentes).not.toHaveBeenCalled();
  });

  it('las órdenes vigentes no cambian al editar: solo los borradores pasan a la versión nueva', async () => {
    const { servicio, actualizarVersionPlantilla, asignarNumero } = armar({
      borradores: [
        {
          id: 7,
          codigo: 'OS-ICNECU-001-101-1',
          firmante: { nombre: 'X', cargo: 'C', dependencia: 'D' },
          editables: null,
          numeroSecuencial: null,
          numeroAnio: null,
          emitidaEn: new Date('2026-07-31T12:00:00Z'),
          funcionario: {
            nombres: 'NOMBRE',
            apellidos: 'BENAVIDES',
            cargo: null,
            direccion: RolDepartamental.DMIP_OPERATIVOS,
          },
          operativo: { cuadro: { fecha: JORNADA, estado: 'CERRADO' } },
        },
      ],
    });

    await servicio.guardarPlantilla(
      RolDepartamental.DMIP_OPERATIVOS,
      [],
      {},
      DIRECTOR.usuarioId,
    );

    // Solo el borrador que devolvió el repositorio (vigente y SIN número) se mueve de versión; una
    // orden numerada nunca llega aquí (`borradoresDePlantilla` filtra numeroSecuencial null).
    expect(actualizarVersionPlantilla).toHaveBeenCalledTimes(1);
    expect(actualizarVersionPlantilla).toHaveBeenCalledWith(7, 77, 2, CLIENTE);
    // Con datos vacíos sigue en borrador: no consume número.
    expect(asignarNumero).not.toHaveBeenCalled();
  });

  it('el primer «Guardar» de un formato sin configurar lo crea en su versión 1 y lo audita', async () => {
    const {
      servicio,
      crearPlantillaDepartamento,
      guardarNuevaVersion,
      borradoresDePlantilla,
      registrar,
    } = armar({ sinFormato: [RolDepartamental.DMIP_INSPECCIONES] });
    crearPlantillaDepartamento.mockResolvedValue({
      id: 90,
      directorId: null,
      departamento: RolDepartamental.DMIP_INSPECCIONES,
      version: 1,
      apartados: [],
      datosGenerales: DATOS_GENERALES_LLENOS,
    });

    const devuelto = await servicio.guardarPlantilla(
      RolDepartamental.DMIP_INSPECCIONES,
      [],
      DATOS_GENERALES_LLENOS,
      DIRECTOR.usuarioId,
    );

    expect(crearPlantillaDepartamento).toHaveBeenCalledWith(
      expect.objectContaining({
        departamento: RolDepartamental.DMIP_INSPECCIONES,
        usuarioId: DIRECTOR.usuarioId,
      }),
      CLIENTE,
    );
    expect(devuelto).toEqual(expect.objectContaining({ id: 90, version: 1 }));
    expect(guardarNuevaVersion).not.toHaveBeenCalled();
    expect(borradoresDePlantilla).not.toHaveBeenCalled();
    expect(registrar).toHaveBeenCalledWith(
      expect.objectContaining({
        entidad: 't_plantilla_orden',
        entidadId: 90,
        accion: AccionAuditoria.CREAR,
      }),
      CLIENTE,
    );
  });

  it('con datos generales completos, una orden nueva nace Vigente y numera', async () => {
    const { servicio, asignarNumero, emitidas } = armar({
      datosGenerales: DATOS_GENERALES_LLENOS,
      operativoActual: operativo({
        personal: [
          {
            ...persona(101, 'BENAVIDES'),
            funcionario: {
              ...persona(101, 'BENAVIDES').funcionario,
              cargo: 'Agente de control metropolitano',
            },
          },
        ],
      }),
      siguienteSecuencial: 5572,
    });

    await servicio.emitir(500, DIRECTOR);

    expect(asignarNumero).toHaveBeenCalledWith(1, 2026, 5572, CLIENTE);
    // La orden guarda quién la generó y con qué plantilla y versión.
    expect(emitidas[0]).toEqual(
      expect.objectContaining({
        directorId: DIRECTOR.usuarioId,
        plantillaId: 77,
        plantillaVersion: 1,
      }),
    );
  });

  it('con datos generales VACÍOS, la orden nueva queda en BORRADOR y no consume número', async () => {
    const { servicio, emitidas, asignarNumero } = armar({
      datosGenerales: {
        direccionResponsable: '',
        firmante: '',
      },
      operativoActual: operativo({
        personal: [
          {
            ...persona(101, 'BENAVIDES'),
            funcionario: {
              ...persona(101, 'BENAVIDES').funcionario,
              cargo: 'Agente de control metropolitano',
            },
          },
        ],
      }),
    });

    await servicio.emitir(500, DIRECTOR);

    expect(emitidas[0].numeroSecuencial).toBeNull();
    expect(asignarNumero).not.toHaveBeenCalled();
  });
});

describe('Propiedad de la orden (2026-10-05)', () => {
  const ordenDe = (directorId: number) => ({
    id: 9,
    codigo: 'OS-ABC-101-1',
    vigente: true,
    firmante: { nombre: 'LIDER', cargo: 'C', dependencia: 'D' },
    directorId,
    plantillaId: 1,
    plantillaVersion: 1,
    editables: null,
    numeroSecuencial: null,
    numeroAnio: null,
    emitidaEn: new Date('2026-07-31T12:00:00Z'),
    funcionarioId: 101,
    funcionario: {
      nombres: 'NOMBRE',
      apellidos: 'BENAVIDES',
      cargo: null,
      direccion: RolDepartamental.DMIP_OPERATIVOS,
      telefono: null,
    },
    operativo: { cuadro: { fecha: JORNADA, estado: 'CERRADO' } },
  });

  it('otro Director NO puede completar los datos de la orden (403) y no se escribe nada', async () => {
    const { servicio, paraCompletar, actualizarEditables } = armar();
    paraCompletar.mockResolvedValueOnce(ordenDe(14));

    const fallo = await capturar(
      servicio.guardarEditables('OS-ABC-101-1', { numeroMemorando: 'M-1' }, 20),
    );

    expect(fallo).toBeInstanceOf(AutorizacionError);
    expect((fallo as AutorizacionError).message).toContain('solo lectura');
    expect(actualizarEditables).not.toHaveBeenCalled();
  });

  it('no se reemiten las órdenes vigentes que generó OTRO Director (403)', async () => {
    const { servicio, listarDeOperativo, crear } = armar();
    listarDeOperativo.mockResolvedValueOnce([ordenDe(14)]);

    const fallo = await capturar(
      servicio.emitir(500, { ...DIRECTOR, usuarioId: 20 }),
    );

    expect(fallo).toBeInstanceOf(AutorizacionError);
    expect(crear).not.toHaveBeenCalled();
  });

  it('la orden se resuelve con SU plantilla y versión, no con la del Director que la abre', async () => {
    const {
      servicio,
      buscarPorCodigo,
      versionesDePlantilla,
      plantillaDeDepartamento,
    } = armar();
    buscarPorCodigo.mockResolvedValueOnce({
      ...ordenDe(14),
      firmante: null,
    });
    versionesDePlantilla.mockResolvedValueOnce([
      {
        plantillaId: 1,
        version: 1,
        apartados: null,
        datosGenerales: {
          ...DATOS_GENERALES_LLENOS,
          firmante: 'Mgs. LIDER DE LA GUERRA',
        },
      },
    ]);

    const datos = await servicio.datosDeMemorando('OS-ABC-101-1');

    expect(versionesDePlantilla).toHaveBeenCalledWith(
      [{ plantillaId: 1, version: 1 }],
      undefined,
    );
    expect(datos.firmante.nombre).toBe('Mgs. LIDER DE LA GUERRA');
    // Nunca se consulta el formato vigente: la orden se resuelve con SU versión.
    expect(plantillaDeDepartamento).not.toHaveBeenCalled();
  });
});

describe('Paso automático a Vigente y numeración por año (2026-10-05)', () => {
  it('una orden vigente sin número y sin faltantes se numera al listarla', async () => {
    const { servicio, siguienteSecuencial, asignarNumero } = armar({
      siguienteSecuencial: 5580,
    });
    const orden = {
      id: 12,
      codigo: 'OS-X-1',
      vigente: true,
      numeroSecuencial: null as number | null,
      numeroAnio: null as number | null,
      emitidaEn: new Date('2026-07-31T12:00:00Z'),
    };

    await servicio.asegurarVigencia(
      [orden] as unknown as Parameters<typeof servicio.asegurarVigencia>[0],
      new Map([['OS-X-1', []]]),
    );

    expect(siguienteSecuencial).toHaveBeenCalledWith(2026, CLIENTE);
    expect(asignarNumero).toHaveBeenCalledWith(12, 2026, 5580, CLIENTE);
    expect(orden.numeroSecuencial).toBe(5580);
  });

  it('una orden con faltantes NO se numera al listarla (un borrador no consume número)', async () => {
    const { servicio, asignarNumero } = armar();

    await servicio.asegurarVigencia(
      [
        {
          id: 12,
          codigo: 'OS-X-1',
          vigente: true,
          numeroSecuencial: null,
          numeroAnio: null,
          emitidaEn: new Date('2026-07-31T12:00:00Z'),
        },
      ] as unknown as Parameters<typeof servicio.asegurarVigencia>[0],
      new Map([
        [
          'OS-X-1',
          [
            {
              token: 'elaboradoPor',
              etiqueta: 'Elaborado por',
              origen: 'plantilla',
            },
          ],
        ],
      ]),
    );

    expect(asignarNumero).not.toHaveBeenCalled();
  });

  it('el contador es POR AÑO: una orden de 2027 pide el secuencial de 2027 (reinicio anual)', async () => {
    const { servicio, siguienteSecuencial } = armar({ siguienteSecuencial: 1 });

    await servicio.asegurarVigencia(
      [
        {
          id: 13,
          codigo: 'OS-Y-1',
          vigente: true,
          numeroSecuencial: null,
          numeroAnio: null,
          emitidaEn: new Date('2027-01-02T12:00:00Z'),
        },
      ] as unknown as Parameters<typeof servicio.asegurarVigencia>[0],
      new Map([['OS-Y-1', []]]),
    );

    expect(siguienteSecuencial).toHaveBeenCalledWith(2027, CLIENTE);
  });
});

describe('OrdenServicioService · sugerencia del firmante (2026-10-05)', () => {
  it('propone el firmante con el nombre, el cargo y la dependencia de la ficha del Director en sesión', async () => {
    const { servicio, fichaFirmante } = armar();

    const sugerencia = await servicio.sugerenciaFirmante({
      funcionarioId: 101,
      nombre: 'Sesión',
    });

    expect(fichaFirmante).toHaveBeenCalledWith(101);
    expect(sugerencia).toEqual({
      nombre: 'LUIS ALBERTO CARRERA POZO',
      cargo: 'Funcionario Directivo 9',
      dependencia: expect.any(String) as string,
    });
    expect(sugerencia?.dependencia.trim()).not.toBe('');
  });

  it('sin ficha asociada a la sesión no hay sugerencia', async () => {
    const { servicio, fichaFirmante } = armar();

    expect(
      await servicio.sugerenciaFirmante({ funcionarioId: null, nombre: 'X' }),
    ).toBeNull();
    expect(fichaFirmante).not.toHaveBeenCalled();

    fichaFirmante.mockResolvedValueOnce(null);
    expect(
      await servicio.sugerenciaFirmante({ funcionarioId: 5, nombre: 'X' }),
    ).toBeNull();
  });
});

describe('OrdenServicioService · la vista previa no usa la fecha de hoy (2026-10-05)', () => {
  it('la fecha de emisión y «Ciudad, fecha» van vacías (marcador gris), no con la fecha de hoy', async () => {
    const { servicio } = armar();
    const espia = jest.spyOn(exportador, 'exportarOrdenMemorando');

    await servicio.previsualizarPlantilla(
      RolDepartamental.DMIP_OPERATIVOS,
      [
        {
          id: 'a',
          titulo: 'PRIMERO',
          tipo: 'campos',
          contenido: 'Fecha de emisión: {{fechaEmision}}',
        },
      ],
      undefined,
    );

    const datos = espia.mock.calls[0][0];
    expect(datos.modoVistaPrevia).toBe(true);
    expect(datos.fechaEmision).toBe('');
    expect(datos.ciudadFecha).toBe('');
    // El token de la orden dentro del apartado sale como marcador, no como una fecha.
    expect(datos.apartados[0].contenido).toBe(
      'Fecha de emisión: [Fecha de emisión]',
    );
    espia.mockRestore();
  });
});

describe('tokensDeTramites · el trámite de Inspección en la orden (2026-10-07)', () => {
  const copia = (codigoTramite: string, materia: string | null = null) => ({
    tramiteInspeccion: {
      codigoTramite,
      nroSitra: `SITRA-${codigoTramite}`,
      predio: null,
      zonal: 'Los Chillos',
      materia,
    },
  });

  it('une los trámites DISTINTOS del día; las copias del 8 no se repiten', () => {
    const tokens = tokensDeTramites([
      copia('DENUNCIA-26-3415', 'Espacio público'),
      copia('DENUNCIA-26-3415', 'Espacio público'),
      copia('ESCRITO-26-0489'),
      { tramiteInspeccion: null },
    ]);

    expect(tokens.tramiteCodigo).toBe('DENUNCIA-26-3415; ESCRITO-26-0489');
    expect(tokens.tramiteSitra).toBe(
      'SITRA-DENUNCIA-26-3415; SITRA-ESCRITO-26-0489',
    );
    // Los vacíos no dejan separadores colgando.
    expect(tokens.tramiteMateria).toBe('Espacio público');
    expect(tokens.tramitePredio).toBe('');
  });

  it('sin trámites, todo vacío', () => {
    expect(tokensDeTramites([]).tramiteCodigo).toBe('');
  });
});

/*
  TRÁMITE POR IDENTIFICADOR (2026-12-10): MEMORANDO U OFICIO y MOTIVO por id, solo en los
  formularios con la marca (D2 = A: con trámite, código y materia o tipo).
*/
describe('filasDeOperativos · trámite por identificador', () => {
  const asignacion = (
    identificador: string,
    marca: boolean,
    datos: {
      tramite?: {
        codigoTramite: string;
        materia: string | null;
        tipoTramite: string | null;
      };
      memorandoOficio?: string;
      motivoSinTramite?: string;
    },
  ) =>
    ({
      horaInicio: '08:00',
      horaFin: '16:30',
      tramiteInspeccion: datos.tramite ?? null,
      operativo: {
        identificador,
        horaInicio: '08:00',
        horaFin: '16:30',
        zonales: [{ zonal: { nombre: 'La Delicia' } }],
        instituciones: [],
        tiposControl: [],
        tipoControl: null,
        tipoLibre: null,
        puntoEncuentro: null,
        puntoLibre: null,
        conductor: null,
        vehiculo: null,
        tipoTransporte: 'COMPLETO',
        memorandoOficio: datos.memorandoOficio ?? null,
        motivoSinTramite: datos.motivoSinTramite ?? null,
        formulario: { tramitePorIdentificador: marca },
      },
    }) as unknown as AsignacionParaMemorando;

  it('con la marca: el trámite (código y tipo) o el memorando y el motivo', () => {
    const filas = filasDeOperativos([
      asignacion('IG-001-11-DIC-2026', true, {
        tramite: {
          codigoTramite: 'INS-2026-004512',
          materia: null,
          tipoTramite: 'Licencia de funcionamiento',
        },
      }),
      asignacion('IG-002-11-DIC-2026', true, {
        memorandoOficio: 'GADDMQ-AMC-DMIP-2026-0123-M',
        motivoSinTramite: 'Denuncia ciudadana',
      }),
    ]);

    expect(filas.map((f) => [f.memorando, f.motivo])).toEqual([
      ['INS-2026-004512', 'Licencia de funcionamiento'],
      ['GADDMQ-AMC-DMIP-2026-0123-M', 'Denuncia ciudadana'],
    ]);
  });

  it('sin la marca, las columnas no viajan (siguen en blanco)', () => {
    const [fila] = filasDeOperativos([
      asignacion('OCF-001-11-DIC-2026', false, {
        tramite: { codigoTramite: 'X', materia: 'Y', tipoTramite: null },
      }),
    ]);

    expect(fila.memorando).toBeUndefined();
    expect(fila.motivo).toBeUndefined();
  });
});
