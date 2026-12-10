/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Jornada del día (P-13)
 * Archivo: jornada.service.spec.ts
 * Responsabilidad: Verificar qué secciones llegan editables y cuáles de solo lectura.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-08-26
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 * LO QUE ESTE ARCHIVO PROTEGE ES UNA FRONTERA, NO UN MAQUETADO.
 *
 * P-13 le muestra al DMIT los nueve formularios y le deja tocar el personal **solo en
 * aquellos donde su rol tiene fila en `t_formulario_rol`**. Si el marcado de secciones se
 * rompiera, la pantalla ofrecería botones que el servidor rechaza con 403 —molesto pero
 * inocuo— o, al revés, escondería los que sí puede usar.
 *
 * LA PRUEBA QUE DE VERDAD DISCRIMINA es «el rol decide, no el formulario»: compone la
 * misma jornada dos veces con roles distintos y exige que el marcado cambie. Sin ella, un
 * `acceso` devuelto siempre igual pasaría todas las demás.
 *
 * Y CONVIENE NO CONFUNDIRSE SOBRE EL ALCANCE: esto decide qué se pinta. Quien autoriza la
 * escritura es `exigirParticipacion` en `operativos.service.ts`, y tiene sus propias
 * pruebas. Falsear lo de aquí no da acceso a nada.
 * ═══════════════════════════════════════════════════════════════════════════════
 */

import * as ExcelJS from 'exceljs';
import { AreaPersonal, EstadoCuadro, RolDepartamental } from '@prisma/client';

import { RecursoNoEncontradoError } from '../../../common/errors/errores-dominio';
import type { LoggerService } from '../../../common/logger/logger.service';
import type { VentanaJornadaService } from '../../../common/auth/application/ventana-jornada.service';
import type { CuadroDiarioService } from '../../cuadro-diario/application/cuadro-diario.service';
import type {
  FormularioDeJornada,
  JornadaRepository,
  OperativoDeJornada,
} from '../infrastructure/jornada.repository';
import { JornadaController } from '../presentation/jornada.controller';
import { aJornadaResponse } from '../presentation/dto/jornada.dto';
import type {
  AprobacionJornadaService,
  EstadoAprobacionVista,
} from '../../aprobacion/application/aprobacion-jornada.service';
import { JornadaService, type SeccionJornada } from './jornada.service';

const JORNADA = new Date(Date.UTC(2026, 7, 26));

const CUADRO = {
  id: 9,
  fecha: JORNADA,
  ordenTrabajo: 'AMC-2026-AGO-26',
  nroSemana: 35,
  anioSemana: 2026,
  estado: EstadoCuadro.APROBADO,
};

/**
 * Un formulario con las filas de `t_formulario_rol` y `t_formulario_area` que se le den.
 *
 * Las áreas por omisión son `[]`, y eso hace que las pruebas de acceso —que no hablan de
 * personal— no tengan que declarar lo que no miran.
 */
const formulario = (
  numero: number,
  nombre: string,
  roles: {
    rol: RolDepartamental;
    acceso: 'ESCRITURA' | 'APORTA';
    /**
     * Si ese rol asigna personal DESDE P-13. Por omisión **no**, que es la postura de la
     * columna en la base: participar en un formulario no concede este camino.
     */
    editaDesdeJornada?: boolean;
  }[],
  areas: { area: AreaPersonal; esCompartida: boolean }[] = [],
): FormularioDeJornada =>
  ({
    id: numero,
    numero,
    codigo: `F${numero}`,
    nombre,
    colorFondo: '#EEEEEE',
    colorAcento: '#000000',
    colorNombre: 'gris',
    rolDueno: roles[0]?.rol ?? RolDepartamental.DMIP_OPERATIVOS,
    esPatrulla: false,
    orden: numero,
    activo: true,
    roles: roles.map((fila) => ({
      rol: fila.rol,
      acceso: fila.acceso,
      cupo: fila.acceso === 'APORTA' ? 1 : null,
      editaDesdeJornada: fila.editaDesdeJornada ?? false,
    })),
    areas,
  }) as unknown as FormularioDeJornada;

const operativo = (
  id: number,
  formularioId: number,
  personal: AreaPersonal[] = [],
): OperativoDeJornada =>
  ({
    id,
    formularioId,
    identificador: `OP-00${id}`,
    secuencial: id,
    origenId: null,
    origen: null,
    horaInicio: '08:00',
    horaFin: '12:00',
    esNocturno: false,
    estadoTransporte: 'PENDIENTE',
    observaciones: [],
    puntoLibre: null,
    tipoLibre: null,
    alertas: [],
    zonales: [],
    instituciones: [],
    personal: personal.map((area, indice) => ({
      funcionarioId: indice + 1,
      esResponsable: indice === 0,
      asignadoPorRol: RolDepartamental.DMIP_OPERATIVOS,
      funcionario: { area },
    })),
    conductor: null,
    vehiculo: null,
    puntoEncuentro: null,
    tipoControl: null,
  }) as unknown as OperativoDeJornada;

/**
 * Los cuatro formularios en los que el DMIT participa hoy, y uno en el que no.
 *
 * `editaDesdeJornada` reproduce la siembra del 2026-09-01: la lleva el departamento que
 * aporta en algún formulario, y en **todas** sus filas, no solo en las de aporte. Es lo
 * que hace que P-13 siga siendo su pantalla del día y no lo sea del resto.
 */
const ECU = formulario(4, 'PATRULLA ECU DIURNA', [
  { rol: RolDepartamental.DMIP_OPERATIVOS, acceso: 'ESCRITURA' },
  {
    rol: RolDepartamental.DMIT_INSTRUCTOR,
    acceso: 'ESCRITURA',
    editaDesdeJornada: true,
  },
]);

const REACN = formulario(6, 'PATRULLA REACCIÓN NOCTURNA', [
  { rol: RolDepartamental.DMIP_INSPECCIONES, acceso: 'ESCRITURA' },
  {
    rol: RolDepartamental.DMIT_INSTRUCTOR,
    acceso: 'APORTA',
    editaDesdeJornada: true,
  },
]);

const FIJOS = formulario(1, 'OPERATIVOS DE CONTROL FIJOS', [
  { rol: RolDepartamental.DMIP_OPERATIVOS, acceso: 'ESCRITURA' },
]);

const armar = (
  opciones: {
    formularios?: FormularioDeJornada[];
    operativos?: OperativoDeJornada[];
    ventana?: { activo: boolean; abierta: boolean; horaCierre: string | null };
    sinCuadro?: Error;
    /** La aprobación del departamento de quien consulta (2026-11-12). Sin ella, no hay flujo. */
    aprobacion?: Partial<EstadoAprobacionVista> | null;
    /** Los departamentos con Aprobador; por omisión, el de `aprobacion`. */
    alcance?: RolDepartamental[];
  } = {},
) => {
  const {
    formularios = [FIJOS, ECU, REACN],
    operativos = [],
    ventana = { activo: true, abierta: true, horaCierre: '15:00' },
    sinCuadro,
    aprobacion = null,
    alcance,
  } = opciones;
  const vista = jest.fn().mockResolvedValue(aprobacion);
  const resumenes = jest
    .fn()
    .mockImplementation((_fecha: Date, departamentos: RolDepartamental[]) =>
      Promise.resolve(departamentos.map((departamento) => ({ departamento }))),
    );

  const listarFormularios = jest.fn().mockResolvedValue(formularios);
  const listarOperativos = jest.fn().mockResolvedValue(operativos);
  const obtenerEstado = jest.fn().mockResolvedValue(ventana);
  const obtenerPorFecha = jest
    .fn()
    .mockImplementation(() =>
      sinCuadro ? Promise.reject(sinCuadro) : Promise.resolve(CUADRO),
    );
  const log = jest.fn();

  const servicio = new JornadaService(
    { listarFormularios, listarOperativos } as unknown as JornadaRepository,
    { obtenerPorFecha } as unknown as CuadroDiarioService,
    {
      // RN-56 por jornada (2026-12-01): el mismo doble de la ventana, visto como el registro de la fecha.
      estado: (rol: RolDepartamental) =>
        (obtenerEstado(rol) as Promise<typeof ventana>).then((v) => ({
          abierta: v.abierta,
          horaCierre: v.activo ? (v.horaCierre ?? '15:00') : null,
        })),
    } as unknown as VentanaJornadaService,
    { log } as unknown as LoggerService,
    {
      // Con una aprobación, su departamento tiene Aprobador (2026-11-18: `alcance`).
      alcance: jest
        .fn()
        .mockResolvedValue(
          new Set(
            alcance ??
              (aprobacion?.departamento ? [aprobacion.departamento] : []),
          ),
        ),
      vista,
      resumenes,
      // Sin estados: todos los departamentos requieren aprobación (2026-11-19).
      estadosDelCuadro: jest.fn().mockResolvedValue([]),
      jornadaAprobada: jest.fn().mockResolvedValue(true),
    } as unknown as AprobacionJornadaService,
  );

  return {
    servicio,
    listarFormularios,
    listarOperativos,
    obtenerEstado,
    log,
    vista,
    resumenes,
  };
};

const accesoPorNumero = (
  secciones: { formulario: { numero: number }; acceso: string }[],
) =>
  Object.fromEntries(
    secciones.map((seccion) => [seccion.formulario.numero, seccion.acceso]),
  );

describe('JornadaService · qué puede tocar quien consulta', () => {
  it('donde el rol registra, la sección llega como ESCRITURA', async () => {
    const { servicio } = armar();

    const jornada = await servicio.componer(JORNADA, [
      RolDepartamental.DMIT_INSTRUCTOR,
    ]);

    expect(accesoPorNumero(jornada.secciones)[4]).toBe('ESCRITURA');
  });

  it('donde solo aporta personal, llega como APORTA y no como ESCRITURA', async () => {
    // No se funden en un booleano: el cupo existe únicamente en `APORTA`, y el servidor
    // lo aplica al asignar. Perder la distinción perdería el motivo del rechazo.
    const { servicio } = armar();

    const jornada = await servicio.componer(JORNADA, [
      RolDepartamental.DMIT_INSTRUCTOR,
    ]);

    expect(accesoPorNumero(jornada.secciones)[6]).toBe('APORTA');
  });

  it('un formulario que el rol solo lee ya NO aparece en la jornada (2026-09-15)', async () => {
    const { servicio } = armar();

    const jornada = await servicio.componer(JORNADA, [
      RolDepartamental.DMIT_INSTRUCTOR,
    ]);

    // form 1 (FIJOS) es de OPERATIVOS; el DMIT no participa, así que su sección no viaja.
    expect(accesoPorNumero(jornada.secciones)[1]).toBeUndefined();
  });

  /**
   * ES LA PRUEBA QUE DISCRIMINA. Las anteriores pasarían si la jornada trajera siempre lo
   * mismo; esta exige que qué formularios aparecen dependa de **quién pregunta**.
   */
  it('el rol decide qué formularios ve: la misma jornada trae secciones distintas', async () => {
    const { servicio } = armar();

    const paraDmit = await servicio.componer(JORNADA, [
      RolDepartamental.DMIT_INSTRUCTOR,
    ]);
    const paraOperativos = await servicio.componer(JORNADA, [
      RolDepartamental.DMIP_OPERATIVOS,
    ]);

    // form 1: OPERATIVOS lo escribe (aparece); el DMIT no participa (ausente).
    expect(accesoPorNumero(paraOperativos.secciones)[1]).toBe('ESCRITURA');
    expect(accesoPorNumero(paraDmit.secciones)[1]).toBeUndefined();

    // form 6: el DMIT aporta (aparece); OPERATIVOS no participa (ausente).
    expect(accesoPorNumero(paraDmit.secciones)[6]).toBe('APORTA');
    expect(accesoPorNumero(paraOperativos.secciones)[6]).toBeUndefined();
  });

  it('con VARIOS roles, el acceso de cada sección es el MÁS FUERTE de todos (unión, 2026-09-14)', async () => {
    // Un usuario con todos sus roles. Antes se usaba uno solo y veía «No se publica» en los
    // formularios que escriben sus OTROS roles; ahora el acceso es la unión, como P-01/P-02.
    const { servicio } = armar();

    const jornada = await servicio.componer(JORNADA, [
      RolDepartamental.DMIT_INSTRUCTOR,
      RolDepartamental.DMIP_OPERATIVOS,
    ]);
    const acceso = accesoPorNumero(jornada.secciones);

    // form 1: el DMIT solo lee, pero OPERATIVOS escribe → ESCRITURA (antes salía LECTURA).
    expect(acceso[1]).toBe('ESCRITURA');
    // form 6: el DMIT aporta y OPERATIVOS lee → gana APORTA.
    expect(acceso[6]).toBe('APORTA');
    // form 4: el DMIT escribe → ESCRITURA.
    expect(acceso[4]).toBe('ESCRITURA');
  });

  it('los formularios ajenos ya NO se entregan (2026-09-15): ni la sección ni sus totales', async () => {
    // Giro respecto de 2026-08-26: el rol ya no ve el volumen ajeno. La sección del formulario
    // que solo leería no viaja, y sus operativos no cuentan en los totales.
    const { servicio } = armar({ operativos: [operativo(11, 1)] });

    const jornada = await servicio.componer(JORNADA, [
      RolDepartamental.DMIT_INSTRUCTOR,
    ]);
    const ajena = jornada.secciones.find(
      (seccion) => seccion.formulario.numero === 1,
    );

    expect(ajena).toBeUndefined();
    expect(jornada.totales.operativos).toBe(0);
  });

  it('nombra a los dos departamentos que responden por la ECU', async () => {
    const { servicio } = armar();

    const jornada = await servicio.componer(JORNADA, [
      RolDepartamental.DMIT_INSTRUCTOR,
    ]);
    const ecu = jornada.secciones.find(
      (seccion) => seccion.formulario.numero === 4,
    );

    expect(ecu?.responsable).toContain('+');
  });

  it('RN-53 · el formulario vacío con la ventana vencida lleva su evidencia', async () => {
    const { servicio } = armar({
      formularios: [FIJOS],
      ventana: { activo: true, abierta: false, horaCierre: '15:00' },
    });

    // El rol debe PARTICIPAR en el formulario para verlo (2026-09-15); FIJOS es de OPERATIVOS.
    const jornada = await servicio.componer(JORNADA, [
      RolDepartamental.DMIP_OPERATIVOS,
    ]);

    expect(jornada.secciones[0].evidencia).not.toBeNull();
    expect(jornada.totales.formulariosSinCarga).toBe(1);
  });

  it('una fecha sin jornada abierta no devuelve una jornada vacía', async () => {
    const { servicio } = armar({
      sinCuadro: new RecursoNoEncontradoError('No hay cuadro para esa fecha.'),
    });

    await expect(
      servicio.componer(JORNADA, [RolDepartamental.DMIT_INSTRUCTOR]),
    ).rejects.toBeInstanceOf(RecursoNoEncontradoError);
  });
});

/**
 * ═══════════════════════════════════════════════════════════════════════════════
 * LO QUE HACE QUE P-13 AVISE SIN QUE EXISTA UN SUBSISTEMA DE NOTIFICACIONES.
 *
 * El encargo era: cuando DMIP Operativos registra un operativo de la ECU, el DMIT debe
 * enterarse de que le toca poner a su gente. En vez de una campana, la propia jornada lo
 * dice, y lo dice **por operativo**.
 *
 * LA TRAMPA ESTÁ EN CONFUNDIR LAS ÁREAS DEL FORMULARIO CON LAS DEL ROL, y por eso los
 * fixtures de aquí llevan la configuración real: la 6 · Patrulla Reacción Nocturna admite
 * tres áreas y el DMIT solo pone una. Contar las tres le pediría gente que el servidor le
 * rechazaría al asignar.
 * ═══════════════════════════════════════════════════════════════════════════════
 */
describe('JornadaService · qué personal se espera de quien consulta', () => {
  /** 4 · ECU: DMIP registra, el DMIT aporta Instrucción. Configuración del 2026-08-27. */
  const ECU_APORTE = formulario(
    4,
    'PATRULLA ECU DIURNA',
    [
      { rol: RolDepartamental.DMIP_OPERATIVOS, acceso: 'ESCRITURA' },
      { rol: RolDepartamental.DMIT_INSTRUCTOR, acceso: 'APORTA' },
    ],
    [
      { area: AreaPersonal.OPERATIVOS, esCompartida: false },
      { area: AreaPersonal.INSTRUCCION, esCompartida: true },
    ],
  );

  /** 6 · REACN: tres áreas admitidas, y el DMIT solo aporta la tercera. */
  const REACN_TRES_AREAS = formulario(
    6,
    'PATRULLA REACCIÓN NOCTURNA',
    [
      { rol: RolDepartamental.DMIP_INSPECCIONES, acceso: 'ESCRITURA' },
      { rol: RolDepartamental.DMIT_INSTRUCTOR, acceso: 'APORTA' },
    ],
    [
      { area: AreaPersonal.GENERAL, esCompartida: false },
      { area: AreaPersonal.TECNICO, esCompartida: false },
      { area: AreaPersonal.INSTRUCCION, esCompartida: true },
    ],
  );

  /** 1 · FIJOS: el DMIT no participa. */
  const FIJOS_AJENO = formulario(
    1,
    'OPERATIVOS DE CONTROL FIJOS',
    [{ rol: RolDepartamental.DMIP_OPERATIVOS, acceso: 'ESCRITURA' }],
    [{ area: AreaPersonal.OPERATIVOS, esCompartida: false }],
  );

  const jornadaDelDmit = async (
    formularios: FormularioDeJornada[],
    operativos: OperativoDeJornada[],
  ) => {
    const { servicio } = armar({ formularios, operativos });

    return aJornadaResponse(
      await servicio.componer(JORNADA, [RolDepartamental.DMIT_INSTRUCTOR]),
    );
  };

  const pendientesDe = (
    respuesta: Awaited<ReturnType<typeof jornadaDelDmit>>,
    numero: number,
  ) =>
    respuesta.secciones.find((seccion) => seccion.numero === numero)?.filas[0]
      ?.areasPendientesDelRol;

  const informadoDe = (
    respuesta: Awaited<ReturnType<typeof jornadaDelDmit>>,
    numero: number,
  ) =>
    respuesta.secciones.find((seccion) => seccion.numero === numero)?.filas[0]
      ?.composicionPorInformar;

  it('el operativo que DMIP registró sin el DMIT lo reclama por su nombre', async () => {
    // Es el caso del encargo. DMIP puso a su gente de Operativos; falta la de Instrucción.
    const respuesta = await jornadaDelDmit(
      [ECU_APORTE],
      [operativo(1, 4, [AreaPersonal.OPERATIVOS])],
    );

    expect(pendientesDe(respuesta, 4)).toEqual([AreaPersonal.INSTRUCCION]);
  });

  it('en cuanto el DMIT asigna a su gente, deja de reclamarlo', async () => {
    const respuesta = await jornadaDelDmit(
      [ECU_APORTE],
      [operativo(1, 4, [AreaPersonal.OPERATIVOS, AreaPersonal.INSTRUCCION])],
    );

    expect(pendientesDe(respuesta, 4)).toEqual([]);
  });

  /**
   * ES LA PRUEBA QUE DISCRIMINA, y la que cae si alguien devuelve las áreas del
   * formulario en lugar de las del rol. El operativo no tiene a nadie: le faltan las
   * tres. Al DMIT solo le toca una.
   */
  it('de un operativo vacío solo reclama su parte, no la del otro departamento', async () => {
    const respuesta = await jornadaDelDmit(
      [REACN_TRES_AREAS],
      [operativo(1, 6)],
    );

    expect(pendientesDe(respuesta, 6)).toEqual([AreaPersonal.INSTRUCCION]);
  });

  it('un formulario ajeno ya no aparece: no está para reclamar nada (2026-09-15)', async () => {
    // Giro respecto de 2026-08-26: el rol ya no ve la sección ajena, así que no hay dónde
    // reclamarle —ni dejar de reclamarle— nada.
    const respuesta = await jornadaDelDmit([FIJOS_AJENO], [operativo(1, 1)]);

    expect(
      respuesta.secciones.find((seccion) => seccion.numero === 1),
    ).toBeUndefined();
  });

  /**
   * UN FORMULARIO DE APORTE SIN ÁREA COMPARTIDA NO RECLAMA NADA, Y ES CORRECTO.
   *
   * Sin esa fila el servidor rechaza cada asignación de ese rol con «participa con
   * personal de: ninguna área». Anunciarle trabajo pendiente sería mandarlo a una puerta
   * cerrada, y ya ocurrió una vez: es la lección de la migración del 25-AGO.
   */
  it('sin área compartida no se le pide nada al que solo aporta', async () => {
    const sinCompartir = formulario(
      4,
      'PATRULLA ECU DIURNA',
      [
        { rol: RolDepartamental.DMIP_OPERATIVOS, acceso: 'ESCRITURA' },
        { rol: RolDepartamental.DMIT_INSTRUCTOR, acceso: 'APORTA' },
      ],
      [
        { area: AreaPersonal.OPERATIVOS, esCompartida: false },
        { area: AreaPersonal.INSTRUCCION, esCompartida: false },
      ],
    );

    const respuesta = await jornadaDelDmit([sinCompartir], [operativo(1, 4)]);

    expect(pendientesDe(respuesta, 4)).toEqual([]);
  });

  /**
   * GIRO DEL 2026-10-22 (decisión del negocio). Donde registra ya NO se le reclama nada: se le
   * INFORMA en Observaciones (`composicionPorInformar`) y decide si agrega a esa persona. El
   * aviso de arriba queda para quien aporta.
   */
  it('donde registra, no se le reclama: se le informa lo que falta del formulario', async () => {
    const propio = formulario(
      7,
      'OPERATIVO DMIT',
      [{ rol: RolDepartamental.DMIT_INSTRUCTOR, acceso: 'ESCRITURA' }],
      [
        { area: AreaPersonal.INSTRUCCION, esCompartida: false },
        { area: AreaPersonal.OPERATIVOS, esCompartida: false },
      ],
    );

    const respuesta = await jornadaDelDmit(
      [propio],
      [operativo(1, 7, [AreaPersonal.INSTRUCCION])],
    );

    expect(pendientesDe(respuesta, 7)).toEqual([]);
    expect(informadoDe(respuesta, 7)).toEqual([AreaPersonal.OPERATIVOS]);
  });

  it('a quien solo aporta no se le informa nada: para eso tiene el aviso', async () => {
    const respuesta = await jornadaDelDmit(
      [ECU_APORTE],
      [operativo(1, 4, [AreaPersonal.OPERATIVOS])],
    );

    expect(informadoDe(respuesta, 4)).toEqual([]);
  });
});

/**
 * ═══════════════════════════════════════════════════════════════════════════════
 * LA COMPOSICIÓN ES DEL REGISTRO, NO DE CADA OPERATIVO (2026-10-22).
 *
 * Los formularios de «un operativo por persona» (5, 6 y 8) parten un registro en varios
 * operativos enlazados por `grupoRegistro`. Medidos uno por uno, el IGNECU reclamaba al
 * Técnico y a Instrucción de su propia patrulla: «9 operativos esperan personal» sobre
 * patrullas completas, que es lo que se reportó.
 * ═══════════════════════════════════════════════════════════════════════════════
 */
describe('JornadaService · composición por registro', () => {
  const REACN = formulario(
    6,
    'PATRULLA ECU NOCTURNA',
    [
      { rol: RolDepartamental.DMIP_INSPECCIONES, acceso: 'ESCRITURA' },
      { rol: RolDepartamental.DMIT_INSTRUCTOR, acceso: 'APORTA' },
    ],
    [
      { area: AreaPersonal.GENERAL, esCompartida: false },
      { area: AreaPersonal.TECNICO, esCompartida: false },
      { area: AreaPersonal.INSTRUCCION, esCompartida: true },
    ],
  );

  const INSPECCIONES = formulario(
    8,
    'INSPECCIONES TÉCNICAS Y GENERALES',
    [{ rol: RolDepartamental.DMIP_INSPECCIONES, acceso: 'ESCRITURA' }],
    [
      { area: AreaPersonal.GENERAL, esCompartida: false },
      { area: AreaPersonal.TECNICO, esCompartida: false },
    ],
  );

  const FIJOS = formulario(
    1,
    'OPERATIVOS DE CONTROL FIJOS',
    [{ rol: RolDepartamental.DMIP_OPERATIVOS, acceso: 'ESCRITURA' }],
    [{ area: AreaPersonal.OPERATIVOS, esCompartida: false }],
  );

  const enRegistro = (
    grupo: string,
    base: OperativoDeJornada,
  ): OperativoDeJornada => ({ ...base, grupoRegistro: grupo });

  const jornadaDe = async (
    roles: RolDepartamental[],
    formularios: FormularioDeJornada[],
    operativos: OperativoDeJornada[],
  ) => {
    const { servicio } = armar({ formularios, operativos });
    return aJornadaResponse(await servicio.componer(JORNADA, roles));
  };

  const filasDe = (
    respuesta: Awaited<ReturnType<typeof jornadaDe>>,
    numero: number,
  ) =>
    respuesta.secciones.find((seccion) => seccion.numero === numero)?.filas ??
    [];

  it('al DMIT la patrulla con General y Técnico le pide Instrucción, en cada código', async () => {
    const respuesta = await jornadaDe(
      [RolDepartamental.DMIT_INSTRUCTOR],
      [REACN],
      [
        enRegistro('P1', operativo(1, 6, [AreaPersonal.GENERAL])),
        enRegistro('P1', operativo(2, 6, [AreaPersonal.TECNICO])),
      ],
    );

    expect(
      filasDe(respuesta, 6).map((fila) => fila.areasPendientesDelRol),
    ).toEqual([[AreaPersonal.INSTRUCCION], [AreaPersonal.INSTRUCCION]]);
  });

  it('con el INECU en la patrulla, ningún código reclama nada', async () => {
    const respuesta = await jornadaDe(
      [RolDepartamental.DMIT_INSTRUCTOR],
      [REACN],
      [
        enRegistro('P1', operativo(1, 6, [AreaPersonal.GENERAL])),
        enRegistro('P1', operativo(2, 6, [AreaPersonal.TECNICO])),
        enRegistro('P1', operativo(3, 6, [AreaPersonal.INSTRUCCION])),
      ],
    );

    expect(
      filasDe(respuesta, 6).map((fila) => fila.areasPendientesDelRol),
    ).toEqual([[], [], []]);
  });

  it('dos patrullas del mismo día no se mezclan', async () => {
    const respuesta = await jornadaDe(
      [RolDepartamental.DMIT_INSTRUCTOR],
      [REACN],
      [
        enRegistro('P1', operativo(1, 6, [AreaPersonal.GENERAL])),
        enRegistro('P1', operativo(2, 6, [AreaPersonal.INSTRUCCION])),
        enRegistro('P2', operativo(3, 6, [AreaPersonal.GENERAL])),
      ],
    );

    expect(
      filasDe(respuesta, 6).map((fila) => fila.areasPendientesDelRol),
    ).toEqual([[], [], [AreaPersonal.INSTRUCCION]]);
  });

  it('a DMIP Inspecciones no le reclama la patrulla: le informa lo que falta', async () => {
    const respuesta = await jornadaDe(
      [RolDepartamental.DMIP_INSPECCIONES],
      [REACN],
      [
        enRegistro('P1', operativo(1, 6, [AreaPersonal.GENERAL])),
        enRegistro('P1', operativo(2, 6, [AreaPersonal.INSTRUCCION])),
      ],
    );

    const filas = filasDe(respuesta, 6);
    expect(filas.map((fila) => fila.areasPendientesDelRol)).toEqual([[], []]);
    expect(filas.map((fila) => fila.composicionPorInformar)).toEqual([
      [AreaPersonal.TECNICO],
      [AreaPersonal.TECNICO],
    ]);
  });

  it('en el 8, una inspección con solo el General informa que no lleva Técnico', async () => {
    const respuesta = await jornadaDe(
      [RolDepartamental.DMIP_INSPECCIONES],
      [INSPECCIONES],
      [enRegistro('I1', operativo(1, 8, [AreaPersonal.GENERAL]))],
    );

    expect(filasDe(respuesta, 8)[0].composicionPorInformar).toEqual([
      AreaPersonal.TECNICO,
    ]);
  });

  it('en el 8, General y Técnico del mismo registro no informan nada', async () => {
    const respuesta = await jornadaDe(
      [RolDepartamental.DMIP_INSPECCIONES],
      [INSPECCIONES],
      [
        enRegistro('I1', operativo(1, 8, [AreaPersonal.GENERAL])),
        enRegistro('I1', operativo(2, 8, [AreaPersonal.TECNICO])),
      ],
    );

    expect(
      filasDe(respuesta, 8).map((fila) => fila.composicionPorInformar),
    ).toEqual([[], []]);
  });

  it('un formulario de una sola área no informa composición, ni vacío', async () => {
    const respuesta = await jornadaDe(
      [RolDepartamental.DMIP_OPERATIVOS],
      [FIJOS],
      [operativo(1, 1)],
    );

    expect(filasDe(respuesta, 1)[0].composicionPorInformar).toEqual([]);
  });
});

describe('JornadaService · lo que la respuesta NO lleva', () => {
  it('sin indicador de flota: el DMIT no asigna transporte', async () => {
    const { servicio } = armar();

    const respuesta = aJornadaResponse(
      await servicio.componer(JORNADA, [RolDepartamental.DMIT_INSTRUCTOR]),
    );

    expect(respuesta.cabecera).not.toHaveProperty('flota');
  });

  it('sin admiteAdicionales: disponer adicionales es de la Dirección', async () => {
    const { servicio } = armar();

    const respuesta = aJornadaResponse(
      await servicio.componer(JORNADA, [RolDepartamental.DMIT_INSTRUCTOR]),
    );

    expect(respuesta.secciones[0]).not.toHaveProperty('admiteAdicionales');
  });

  /**
   * EL PDF ES DE LA DIRECCIÓN (RN-44 y RN-47): es el artefacto que circulaba por WhatsApp.
   * Que el DMIT vea la jornada en pantalla se decidió; que pueda llevársela en un archivo
   * firmable, no. El 2026-11-12 el usuario decidió el EXCEL con el alcance del rol
   * (`exportar`): esta prueba sigue cayendo si aparece otra ruta —un PDF, un cierre— o si la
   * exportación deja de ser solo Excel.
   */
  it('el controlador expone la consulta y el Excel, sin PDF ni cierre', async () => {
    const metodos = Object.getOwnPropertyNames(
      JornadaController.prototype,
    ).filter((nombre) => nombre !== 'constructor');

    expect(metodos).toEqual(['consultar', 'exportar']);

    const { servicio } = armar();
    const documento = await servicio.exportar(JORNADA, {
      nombre: 'X',
      rol: RolDepartamental.DMIT_INSTRUCTOR,
      roles: [RolDepartamental.DMIT_INSTRUCTOR],
    });
    expect(documento.tipo).toBe(
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
  });
});

/**
 * ═══════════════════════════════════════════════════════════════════════════════
 * LA SECCIÓN AJENA NO VIAJA. 2026-09-15 (antes: viajaba sin el personal, 2026-09-01).
 *
 * El rol ve la jornada SOLO de los formularios que escribe o aporta; el resto ni siquiera
 * aparece. Es la parte del cambio que protege el requisito que originó el encargo —el cuadro
 * circulaba por WhatsApp—: sin estas pruebas, un filtro mal escrito devolvería secciones
 * ajenas a quien no debe verlas, y no fallaría nada visible.
 * ═══════════════════════════════════════════════════════════════════════════════
 */
describe('JornadaService · la sección ajena no viaja', () => {
  const personalDe = (secciones: SeccionJornada[], numero: number): number =>
    secciones
      .filter((seccion) => seccion.formulario.numero === numero)
      .flatMap((seccion) => seccion.operativos)
      .flatMap((operativo) => operativo.personal).length;

  it('la sección donde el rol escribe conserva su personal', async () => {
    const { servicio } = armar({
      operativos: [operativo(11, 1, [AreaPersonal.OPERATIVOS])],
    });

    const jornada = await servicio.componer(JORNADA, [
      RolDepartamental.DMIP_OPERATIVOS,
    ]);

    expect(accesoPorNumero(jornada.secciones)[1]).toBe('ESCRITURA');
    expect(personalDe(jornada.secciones, 1)).toBeGreaterThan(0);
  });

  /**
   * ES LA QUE DISCRIMINA. La anterior pasaría con un filtro que no filtrara nada; esta exige
   * que la sección del formulario ajeno NO aparezca —y con ella, su personal—.
   */
  it('y la sección que el rol solo leería ya no aparece (2026-09-15)', async () => {
    const { servicio } = armar({
      operativos: [operativo(11, 1, [AreaPersonal.OPERATIVOS])],
    });

    const jornada = await servicio.componer(JORNADA, [
      RolDepartamental.DMIT_INSTRUCTOR,
    ]);

    // form 1 (FIJOS) es de OPERATIVOS; el DMIT no participa → ni la sección ni su personal.
    expect(accesoPorNumero(jornada.secciones)[1]).toBeUndefined();
    expect(personalDe(jornada.secciones, 1)).toBe(0);
  });

  /**
   * ALCANZA TAMBIÉN AL DMIT, y es deliberado. El 27-AGO se le añadió el teléfono del
   * personal ajeno «para que no viera una columna vacía en las secciones ajenas»; al
   * abrir la jornada a los tres, esa columna vacía pasó a ser justamente lo que se
   * quiere. La regla es una y no depende de qué rol pregunta.
   */
  it('el mismo operativo se entrega con personal a uno y sin él a otro', async () => {
    const { servicio } = armar({
      operativos: [operativo(11, 1, [AreaPersonal.OPERATIVOS])],
    });

    const paraDueno = await servicio.componer(JORNADA, [
      RolDepartamental.DMIP_OPERATIVOS,
    ]);
    const paraAjeno = await servicio.componer(JORNADA, [
      RolDepartamental.DMIP_INSPECCIONES,
    ]);

    expect(personalDe(paraDueno.secciones, 1)).toBeGreaterThan(0);
    expect(personalDe(paraAjeno.secciones, 1)).toBe(0);
  });
});

/**
 * ═══════════════════════════════════════════════════════════════════════════════
 * QUIÉN PUEDE ASIGNAR PERSONAL DESDE ESTA PANTALLA. 2026-09-01.
 *
 * EL DEFECTO QUE CIERRAN. P-13 se abrió esa mañana a los tres departamentos con la
 * decisión «solo en lectura y sin el personal ajeno». Se implementó el recorte del
 * personal y no la lectura: la pantalla ofrecía la acción donde `acceso <> LECTURA`, así
 * que los dos roles nuevos podían asignar desde aquí sobre sus propios formularios.
 *
 * LO QUE FIJAN ES QUE LAS DOS PREGUNTAS SON DISTINTAS. Un rol con ESCRITURA que no tenga
 * la columna mira y no toca; uno con APORTA que la tenga, toca. Si algún día alguien
 * volviera a derivar esto de `acceso`, la primera prueba de aquí caería.
 *
 * Y NINGUNA NOMBRA UN ROL PARA DECIDIR: describen filas de `t_formulario_rol`. El rol
 * aparece solo como sujeto de la consulta, que es lo que la petición lleva de verdad.
 * ═══════════════════════════════════════════════════════════════════════════════
 */
describe('JornadaService · quién asigna personal desde la jornada', () => {
  const puedePorNumero = (secciones: SeccionJornada[]) =>
    Object.fromEntries(
      secciones.map((seccion) => [
        seccion.formulario.numero,
        seccion.puedeEditarPersonal,
      ]),
    );

  it('con ESCRITURA pero sin la columna, la sección llega sin la acción', async () => {
    const { servicio } = armar();

    const jornada = await servicio.componer(JORNADA, [
      RolDepartamental.DMIP_OPERATIVOS,
    ]);

    // Registra el 1 y el 4, y en los dos tiene sus propias pantallas para hacerlo.
    expect(accesoPorNumero(jornada.secciones)[1]).toBe('ESCRITURA');
    expect(puedePorNumero(jornada.secciones)[1]).toBe(false);
    expect(puedePorNumero(jornada.secciones)[4]).toBe(false);
  });

  it('con la columna, llega con la acción tanto donde escribe como donde aporta', async () => {
    const { servicio } = armar();

    const jornada = await servicio.componer(JORNADA, [
      RolDepartamental.DMIT_INSTRUCTOR,
    ]);

    expect(accesoPorNumero(jornada.secciones)[4]).toBe('ESCRITURA');
    expect(puedePorNumero(jornada.secciones)[4]).toBe(true);

    expect(accesoPorNumero(jornada.secciones)[6]).toBe('APORTA');
    expect(puedePorNumero(jornada.secciones)[6]).toBe(true);
  });

  /**
   * Sin fila no hay ni sección ni acción: la tabla es la única fuente. Desde 2026-09-15 el
   * formulario ajeno ni siquiera aparece, así que la acción no existe por partida doble.
   */
  it('donde el rol no participa, no hay sección (ni acción) que ofrecer', async () => {
    const { servicio } = armar();

    const jornada = await servicio.componer(JORNADA, [
      RolDepartamental.DMIT_INSTRUCTOR,
    ]);

    expect(accesoPorNumero(jornada.secciones)[1]).toBeUndefined();
    expect(puedePorNumero(jornada.secciones)[1]).toBeUndefined();
  });
});

/**
 * ═══════════════════════════════════════════════════════════════════════════════
 * PROPIOS MEDIOS SE DICE CON PALABRAS (RN-41 y RN-42). 2026-09-21.
 *
 * Un formulario `NO_APLICA` no lleva conductor ni placa por definición. La celda quedaba en
 * blanco —indistinguible de «aún no asignado»—; ahora dice «Propios medios» / «No se activa»,
 * como en P-02. Solo cuando de verdad no hay conductor/placa asignados.
 * ═══════════════════════════════════════════════════════════════════════════════
 */
describe('JornadaService · propios medios (NO_APLICA)', () => {
  const FIJOS_PROPIOS = {
    ...formulario(1, 'OPERATIVOS DE CONTROL FIJOS', [
      { rol: RolDepartamental.DMIP_OPERATIVOS, acceso: 'ESCRITURA' },
    ]),
    politicaVehiculo: 'NO_APLICA',
  } as unknown as FormularioDeJornada;

  it('el conductor y la placa lo dicen con palabras, no dejan la celda en blanco', async () => {
    const { servicio } = armar({
      formularios: [FIJOS_PROPIOS],
      operativos: [operativo(1, 1, [AreaPersonal.OPERATIVOS])],
    });

    const respuesta = aJornadaResponse(
      await servicio.componer(JORNADA, [RolDepartamental.DMIP_OPERATIVOS]),
    );
    const fila = respuesta.secciones.find((seccion) => seccion.numero === 1)
      ?.filas[0];

    expect(fila?.conductor).toBe('Propios medios');
    expect(fila?.placa).toBe('No se activa');
  });
});

/*
  NOTAS EN LA JORNADA (2026-10-19, plan «notas-jornada-matriz»). Cada fila trae `notas` con el
  autor y la tarjeta COMPARTIDA. Y RN-48 (J3): si el anfitrión es de un formulario que este rol NO
  ve, la COMPARTIDA no lo nombra ni enlaza.
*/
describe('JornadaService · notas de la celda Observaciones', () => {
  const PMO = formulario(2, 'PMO', [
    { rol: RolDepartamental.DMIP_OPERATIVOS, acceso: 'ESCRITURA' },
  ]);
  const AJENO = formulario(5, 'PATRULLA ECU DIURNA (UIG - UIT)', [
    { rol: RolDepartamental.DMIP_INSPECCIONES, acceso: 'ESCRITURA' },
  ]);

  const conNotas = (
    id: number,
    formularioId: number,
    compartirCon: { id: number; identificador: string } | null,
  ): OperativoDeJornada =>
    ({
      ...operativo(id, formularioId),
      creadoPor: 14,
      creadoPorRol: RolDepartamental.DMIP_OPERATIVOS,
      creadoEn: new Date('2026-08-26T13:00:00.000Z'),
      compartirCon,
      compartirSolicitadoPor: 14,
      compartirSolicitadoEn: new Date('2026-08-26T13:41:00.000Z'),
      observaciones: [
        {
          id: id * 10,
          texto: 'Pruebas tecnicas 3',
          creadoPor: 14,
          creadoPorRol: RolDepartamental.DMIP_OPERATIVOS,
          creadoEn: new Date('2026-08-26T13:40:00.000Z'),
        },
      ],
      autores: { 14: 'De La Guerra Portugal Lider Franklin' },
    }) as unknown as OperativoDeJornada;

  const filasDe = async (operativos: OperativoDeJornada[]) => {
    const { servicio } = armar({ formularios: [PMO, AJENO], operativos });
    const respuesta = aJornadaResponse(
      await servicio.componer(JORNADA, [RolDepartamental.DMIP_OPERATIVOS]),
    );
    return respuesta.secciones.flatMap((seccion) => seccion.filas);
  };

  it('la fila trae la NOTA con su autor y la COMPARTIDA hacia un operativo visible, la más reciente primero', async () => {
    const filas = await filasDe([
      conNotas(1, 2, null),
      conNotas(2, 2, { id: 1, identificador: 'OP-001' }),
    ]);
    const segunda = filas.find((fila) => fila.id === 2);

    expect(segunda?.notas).toEqual([
      {
        id: 'compartida-2',
        tipo: 'COMPARTIDA',
        texto: 'Comparte con OP-001',
        autor: 'De La Guerra Portugal Lider Franklin',
        fecha: '2026-08-26T13:41:00.000Z',
        operativoRelacionadoId: 1,
      },
      {
        id: 'nota-20',
        tipo: 'NOTA',
        texto: 'Pruebas tecnicas 3',
        autor: 'De La Guerra Portugal Lider Franklin',
        fecha: '2026-08-26T13:40:00.000Z',
        operativoRelacionadoId: null,
      },
    ]);
    // `observaciones` sigue igual: los textos de la bitácora, sin la compartida.
    expect(segunda?.observaciones).toEqual(['Pruebas tecnicas 3']);
  });

  it('RN-48: si el anfitrión es de un formulario que el rol no ve, la COMPARTIDA no lo nombra', async () => {
    const filas = await filasDe([
      conNotas(3, 2, { id: 9, identificador: 'IGECU-001' }),
      conNotas(9, 5, null),
    ]);
    const visible = filas.find((fila) => fila.id === 3);

    // El formulario 5 no aparece para DMIP_OPERATIVOS.
    expect(filas.some((fila) => fila.id === 9)).toBe(false);
    const compartida = visible?.notas.find(
      (nota) => nota.tipo === 'COMPARTIDA',
    );
    expect(compartida?.texto).toBe(
      'Comparte unidad con un operativo de otro formulario',
    );
    expect(compartida?.operativoRelacionadoId).toBeNull();
    expect(JSON.stringify(visible?.notas)).not.toContain('IGECU-001');
  });
});

/**
 * VEHÍCULO DE OTRA INSTITUCIÓN (2026-10-23). La DAF no asigna conductor ni placa: la fila lo dice
 * con palabras en vez de quedar «Pendiente».
 */
describe('JornadaService · vehículo de otra institución', () => {
  it('el conductor dice «Otra institución» y la placa «No se activa»', async () => {
    const FIJOS = formulario(1, 'OPERATIVOS DE CONTROL FIJOS', [
      { rol: RolDepartamental.DMIP_OPERATIVOS, acceso: 'ESCRITURA' },
    ]);
    const { servicio } = armar({
      formularios: [FIJOS],
      operativos: [
        {
          ...operativo(1, 1),
          tipoTransporte: 'OTRA_INSTITUCION',
        } as unknown as OperativoDeJornada,
      ],
    });

    const respuesta = aJornadaResponse(
      await servicio.componer(JORNADA, [RolDepartamental.DMIP_OPERATIVOS]),
    );
    const [fila] = respuesta.secciones[0].filas;

    expect(fila).toEqual(
      expect.objectContaining({
        conductor: 'Otra institución',
        placa: 'No se activa',
        tipoTransporte: 'OTRA_INSTITUCION',
      }),
    );
  });
});

/*
  CARGO DEL MAESTRO (2026-10-27). Cada persona de la fila trae el cargo ACTUAL de su ficha,
  leído en cada respuesta; vacío llega como null.
*/
describe('JornadaService · cargo del personal', () => {
  const PMO = formulario(2, 'PMO', [
    { rol: RolDepartamental.DMIP_OPERATIVOS, acceso: 'ESCRITURA' },
  ]);

  const conPersona = (cargo: string | null): OperativoDeJornada =>
    ({
      ...operativo(1, 2),
      personal: [
        {
          funcionarioId: 100,
          esResponsable: true,
          asignadoPorRol: RolDepartamental.DMIP_OPERATIVOS,
          horaInicio: null,
          horaFin: null,
          funcionario: {
            area: AreaPersonal.OPERATIVOS,
            apellidos: 'ABAD MOLINA',
            nombres: 'VERONICA GABRIELA',
            telefono: '0991234567',
            cargo,
          },
        },
      ],
    }) as unknown as OperativoDeJornada;

  const personaDe = async (cargo: string | null) => {
    const { servicio } = armar({
      formularios: [PMO],
      operativos: [conPersona(cargo)],
    });
    const respuesta = aJornadaResponse(
      await servicio.componer(JORNADA, [RolDepartamental.DMIP_OPERATIVOS]),
    );
    return respuesta.secciones.flatMap((seccion) => seccion.filas)[0]
      .personal[0];
  };

  it('trae el cargo de la ficha, junto al nombre y el teléfono', async () => {
    expect(await personaDe('Agente de control')).toEqual(
      expect.objectContaining({
        nombre: 'ABAD MOLINA VERONICA GABRIELA',
        cargo: 'Agente de control',
        telefono: '0991234567',
      }),
    );
  });

  it('sin cargo, o con solo espacios, llega como null', async () => {
    expect((await personaDe(null)).cargo).toBeNull();
    expect((await personaDe('  ')).cargo).toBeNull();
  });
});

/*
  EXCEL DE LA JORNADA (2026-11-12). El libro de la Matriz con el alcance del rol: solo las
  secciones que `componer` le deja, el filtro de formulario de la pantalla y un 400 que no
  confirma formularios ajenos.
*/
describe('JornadaService · exportar a Excel', () => {
  const DMIT = {
    nombre: 'Lider Franklin',
    rol: RolDepartamental.DMIT_INSTRUCTOR,
    roles: [RolDepartamental.DMIT_INSTRUCTOR],
  };
  const conFila = (id: number, formularioId: number) =>
    ({
      ...operativo(id, formularioId),
      grupoRegistro: `registro-${id}`,
      creadoPor: 1,
      creadoPorRol: RolDepartamental.DMIP_OPERATIVOS,
      creadoEn: new Date('2026-08-26T13:00:00.000Z'),
      compartirCon: null,
      compartirSolicitadoPor: null,
      compartirSolicitadoEn: null,
      tiposControl: [],
    }) as unknown as OperativoDeJornada;
  const leer = async (contenido: Buffer) => {
    const libro = new ExcelJS.Workbook();
    await libro.xlsx.load(contenido as unknown as ArrayBuffer);
    return libro;
  };

  it('lleva solo los formularios del rol, con su perfil, ventana y alcance', async () => {
    const { servicio } = armar({
      operativos: [conFila(11, 1), conFila(12, 4), conFila(13, 6)],
    });

    const documento = await servicio.exportar(JORNADA, DMIT);
    const libro = await leer(documento.contenido);

    expect(documento.nombre).toBe(
      `Jornada_del_Dia_${CUADRO.ordenTrabajo}.xlsx`,
    );
    const resumen = libro.getWorksheet('Resumen');
    expect(resumen?.getCell('A4').text).toBe('4. PATRULLA ECU DIURNA');
    expect(resumen?.getCell('A5').text).toBe('6. PATRULLA REACCIÓN NOCTURNA');
    // El 1 (FIJOS) es de OPERATIVOS: no viaja, ni su operativo.
    const datos = libro.getWorksheet('Datos');
    expect(datos?.rowCount).toBe(3);
    expect(datos?.getCell('F2').text).toBe('OP-0012');
    const hoja = libro.getWorksheet('Jornada');
    expect(hoja?.getCell('B4').text).toBe('DMIT · Instrucción');
    expect(hoja?.getCell('F4').text).toContain('ventana activa hasta 15H00');
    expect(hoja?.getCell('J4').text).toBe('2 de 2 formularios editables');
    expect(hoja?.getCell('B5').text).toBe('Lider Franklin');
  });

  it('con el filtro de la pantalla, solo ese formulario', async () => {
    const { servicio } = armar({
      operativos: [conFila(12, 4), conFila(13, 6)],
    });

    const libro = await leer(
      (await servicio.exportar(JORNADA, DMIT, 'F6')).contenido,
    );

    expect(libro.getWorksheet('Resumen')?.getCell('A4').text).toBe(
      '6. PATRULLA REACCIÓN NOCTURNA',
    );
    expect(libro.getWorksheet('Resumen')?.getCell('A5').text).not.toBe(
      '4. PATRULLA ECU DIURNA',
    );
    expect(libro.getWorksheet('Datos')?.rowCount).toBe(2);
  });

  it('un formulario fuera de su jornada es un 400 que no dice si existe (RN-48)', async () => {
    const { servicio } = armar();

    await expect(servicio.exportar(JORNADA, DMIT, 'F1')).rejects.toThrow(
      'El formulario «F1» no está en su Jornada del Día.',
    );
  });

  it('el controlador pasa el usuario y el filtro, y responde con el nombre del servidor', async () => {
    const exportar = jest.fn().mockResolvedValue({
      contenido: Buffer.from('PK'),
      nombre: 'Jornada_del_Dia_AMC-2026-08-26.xlsx',
      tipo: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    const cabeceras: Record<string, string> = {};
    const controlador = new JornadaController({
      exportar,
    } as unknown as JornadaService);

    await controlador.exportar(
      '2026-08-26',
      ' F4 ',
      undefined,
      DMIT as never,
      {
        setHeader: (nombre: string, valor: string) => {
          cabeceras[nombre] = valor;
        },
      } as never,
    );

    expect(exportar).toHaveBeenCalledWith(JORNADA, DMIT, 'F4', undefined, null);
    expect(cabeceras['Content-Disposition']).toBe(
      'attachment; filename="Jornada_del_Dia_AMC-2026-08-26.xlsx"',
    );
  });
});

/*
  APROBACIÓN EN LA JORNADA (2026-11-12). En revisión o aprobada nada es editable desde P-13; el
  Aprobador la ve con el alcance de su departamento y sin editar; cada fila trae las
  observaciones del Aprobador sobre ese operativo.
*/
describe('JornadaService · aprobación de la jornada', () => {
  const OPERATIVOS = {
    nombre: 'Lider Franklin',
    rol: RolDepartamental.DMIP_OPERATIVOS,
    roles: [RolDepartamental.DMIP_OPERATIVOS],
  };
  const DMIT = {
    nombre: 'Instructor',
    rol: RolDepartamental.DMIT_INSTRUCTOR,
    roles: [RolDepartamental.DMIT_INSTRUCTOR],
  };
  const APROBADOR = {
    nombre: 'Pablo Osorio',
    rol: RolDepartamental.APROBADOR_DMIP_OPERATIVOS,
    roles: [RolDepartamental.APROBADOR_DMIP_OPERATIVOS],
  };
  const vista = (estado: string, motivoBloqueo: string | null) => ({
    departamento: RolDepartamental.DMIP_OPERATIVOS,
    estado,
    motivoBloqueo,
    observaciones: [
      {
        id: 7,
        operativoId: 11,
        texto: 'El punto no corresponde',
        autor: 'Pablo Osorio',
        creadaEn: '2026-08-26T14:00:00.000Z',
        resuelta: false,
      },
    ],
  });

  it('en BORRADOR conserva lo editable', async () => {
    const { servicio } = armar({
      aprobacion: vista('BORRADOR', null) as never,
    });

    const { jornada } = await servicio.componerPara(JORNADA, DMIT);

    expect(jornada.secciones.some((s) => s.puedeEditarPersonal)).toBe(true);
  });

  it('EN_REVISION bloquea la edición de toda la jornada en la pantalla', async () => {
    const { servicio } = armar({
      aprobacion: vista(
        'EN_REVISION',
        'En revisión: use «Retirar envío» para editar.',
      ) as never,
      alcance: [RolDepartamental.DMIT_INSTRUCTOR],
    });

    const { jornada, aprobacion } = await servicio.componerPara(JORNADA, DMIT);

    expect(aprobacion?.estado).toBe('EN_REVISION');
    expect(jornada.secciones.every((s) => !s.puedeEditarPersonal)).toBe(true);
  });

  it('el Aprobador ve solo los formularios de su departamento y en lectura', async () => {
    const { servicio } = armar({
      aprobacion: vista('EN_REVISION', null) as never,
    });

    const { jornada } = await servicio.componerPara(JORNADA, APROBADOR);

    // FIJOS (1) y ECU (4) son de DMIP Operativos; REACN (6) no.
    expect(jornada.secciones.map((s) => s.formulario.numero).sort()).toEqual([
      1, 4,
    ]);
    expect(jornada.secciones.every((s) => !s.puedeEditarPersonal)).toBe(true);
  });

  it('cada fila trae las observaciones del Aprobador sobre su operativo', async () => {
    const { servicio } = armar({
      operativos: [operativo(11, 1), operativo(12, 1)],
      aprobacion: vista('DEVUELTO', null) as never,
    });

    const { jornada, aprobacion } = await servicio.componerPara(
      JORNADA,
      OPERATIVOS,
    );
    const respuesta = aJornadaResponse(jornada, aprobacion);
    const filas = respuesta.secciones.flatMap((s) => s.filas);

    expect(respuesta.aprobacion?.estado).toBe('DEVUELTO');
    expect(filas.find((f) => f.id === 11)?.observacionesRevision).toHaveLength(
      1,
    );
    expect(filas.find((f) => f.id === 12)?.observacionesRevision).toEqual([]);
  });
});

/*
  APROBADORES POR DEPARTAMENTO (2026-11-13). En los formularios compartidos (4: DMIP Operativos +
  DMIT; 6: DMIP Inspecciones + DMIT) cada Aprobador ve solo los operativos que registró su
  departamento, y quien aprueba dos departamentos elige cuál mira.
*/
describe('JornadaService · Aprobador por departamento y formularios compartidos', () => {
  // Por persona desde el 2026-11-19: cada asignación es del departamento del área de la persona.
  const de = (
    id: number,
    formularioId: number,
    rol: RolDepartamental,
    personal: RolDepartamental[] = [rol],
  ) =>
    ({
      ...operativo(id, formularioId),
      grupoRegistro: `registro-${id}`,
      creadoPorRol: rol,
      personal: personal.map((departamento, i) => ({
        id: id * 10 + i,
        funcionarioId: id * 10 + i,
        departamento,
        asignadoPorRol: departamento,
        esResponsable: i === 0,
        horaInicio: null,
        horaFin: null,
        aprobacionParte: null,
        funcionario: {
          apellidos: `PERSONA`,
          nombres: `${id}-${i}`,
          telefono: null,
          cargo: null,
          area:
            departamento === RolDepartamental.DMIT_INSTRUCTOR
              ? 'INSTRUCCION'
              : 'OPERATIVOS',
        },
      })),
    }) as unknown as OperativoDeJornada;
  const OPS = RolDepartamental.DMIP_OPERATIVOS;
  const INS = RolDepartamental.DMIP_INSPECCIONES;
  const DMIT = RolDepartamental.DMIT_INSTRUCTOR;
  const operativos = [
    de(1, 1, OPS),
    // OCECU-001-20-NOV-2026: lo registró Operativos, con Bolaños (Operativos) y Camila (Instrucción).
    de(2, 4, OPS, [OPS, DMIT]),
    de(3, 4, DMIT),
    de(4, 6, INS),
    de(5, 6, DMIT),
  ];
  const aprobador = (...roles: RolDepartamental[]) => ({
    nombre: 'Aprobador',
    rol: roles[0],
    roles,
  });
  const ids = (jornada: {
    secciones: {
      formulario: { numero: number };
      operativos: { id: number }[];
    }[];
  }) =>
    Object.fromEntries(
      jornada.secciones.map((s) => [
        s.formulario.numero,
        s.operativos.map((o) => o.id),
      ]),
    );

  it('el Aprobador de Instrucción ve en el 4 y el 6 los operativos con personal suyo, también el que registró Operativos', async () => {
    const { servicio } = armar({
      operativos,
      aprobacion: { departamento: DMIT, estado: 'EN_REVISION' } as never,
    });

    const { jornada } = await servicio.componerPara(
      JORNADA,
      aprobador(RolDepartamental.APROBADOR_DMIT_INSTRUCCION),
    );

    expect(ids(jornada)).toEqual({ 4: [2, 3], 6: [5] });
    expect(jornada.totales.operativos).toBe(3);
  });

  it('el de Unidad de Operativos ve el 1 entero y en el 4 solo donde tiene personal', async () => {
    const { servicio } = armar({
      operativos,
      aprobacion: { departamento: OPS, estado: 'EN_REVISION' } as never,
    });

    const { jornada } = await servicio.componerPara(
      JORNADA,
      aprobador(RolDepartamental.APROBADOR_DMIP_OPERATIVOS),
    );

    expect(ids(jornada)).toEqual({ 1: [1], 4: [2] });
  });

  it('con dos departamentos, el pedido decide cuál: dos vistas independientes', async () => {
    const { servicio } = armar({
      operativos,
      aprobacion: { departamento: INS, estado: 'EN_REVISION' } as never,
    });
    const doble = aprobador(
      RolDepartamental.APROBADOR_DMIP_INSPECCIONES,
      RolDepartamental.APROBADOR_DMIT_INSTRUCCION,
    );

    const inspecciones = await servicio.componerPara(JORNADA, doble, INS);
    const instruccion = await servicio.componerPara(JORNADA, doble, DMIT);

    expect(ids(inspecciones.jornada)).toEqual({ 6: [4] });
    expect(inspecciones.perspectiva.comoAprobador).toBe(true);
    expect(ids(instruccion.jornada)).toEqual({ 4: [2, 3], 6: [5] });
  });

  it('quien llena el departamento además de aprobarlo lo ve entero y lo edita', async () => {
    const { servicio } = armar({
      operativos,
      aprobacion: { departamento: OPS, estado: 'BORRADOR' } as never,
    });

    const { jornada, perspectiva } = await servicio.componerPara(
      JORNADA,
      aprobador(OPS, RolDepartamental.APROBADOR_DMIP_OPERATIVOS),
    );

    expect(perspectiva.comoAprobador).toBe(false);
    expect(ids(jornada)).toEqual({ 1: [1], 4: [2, 3] });
  });

  it('el Excel del Aprobador lleva su rol con el departamento en el perfil', async () => {
    const { servicio } = armar({
      operativos,
      aprobacion: { departamento: DMIT, estado: 'EN_REVISION' } as never,
    });

    const documento = await servicio.exportar(
      JORNADA,
      aprobador(RolDepartamental.APROBADOR_DMIT_INSTRUCCION),
    );
    const libro = new ExcelJS.Workbook();
    await libro.xlsx.load(documento.contenido as unknown as ArrayBuffer);

    expect(libro.getWorksheet('Jornada')?.getCell('B4').text).toBe(
      'Aprobador · DMIT · Instrucción',
    );
  });
});

/*
  LA DIRECCIÓN EN LA JORNADA (2026-11-13): ve los nueve formularios, en lectura, sin barra de
  aprobación. Quien tiene además un rol que llena edita lo suyo y ve el resto en lectura.
*/
describe('JornadaService · la Dirección', () => {
  it('ve todos los formularios y no edita ninguno', async () => {
    const { servicio } = armar({
      operativos: [operativo(1, 1), operativo(2, 6)],
    });

    const { jornada, aprobacion } = await servicio.componerPara(JORNADA, {
      roles: [RolDepartamental.DIRECTOR],
    });

    expect(jornada.secciones.map((s) => s.formulario.numero)).toEqual([
      1, 4, 6,
    ]);
    expect(jornada.secciones.every((s) => s.acceso === 'LECTURA')).toBe(true);
    expect(jornada.secciones.some((s) => s.puedeEditarPersonal)).toBe(false);
    expect(jornada.totales.operativos).toBe(2);
    expect(aprobacion).toBeNull();
  });

  it('con un rol que llena, ve solo la jornada de ese departamento (2026-11-18)', async () => {
    const { servicio } = armar();

    const { jornada, perspectiva } = await servicio.componerPara(JORNADA, {
      roles: [RolDepartamental.DIRECTOR, RolDepartamental.DMIT_INSTRUCTOR],
    });

    // Antes veía los nueve (el 1 en lectura). La vista completa de la Dirección es la Matriz.
    expect(perspectiva.departamento).toBe(RolDepartamental.DMIT_INSTRUCTOR);
    expect(
      Object.fromEntries(
        jornada.secciones.map((s) => [s.formulario.numero, s.acceso]),
      ),
    ).toEqual({ 4: 'ESCRITURA', 6: 'APORTA' });
  });

  it('un Aprobador sigue viendo solo su departamento', async () => {
    const { servicio } = armar({
      aprobacion: { departamento: RolDepartamental.DMIP_INSPECCIONES } as never,
    });

    const { jornada } = await servicio.componerPara(JORNADA, {
      roles: [RolDepartamental.APROBADOR_DMIP_INSPECCIONES],
    });

    expect(jornada.secciones.map((s) => s.formulario.numero)).toEqual([6]);
  });
});

/*
  EL EXCEL DEL APROBADOR (2026-11-13): solo los formularios y operativos de su departamento. Lo
  decide el servidor —la misma vista recortada de la pantalla—, no un filtro del navegador.
*/
describe('JornadaService · el Excel del Aprobador', () => {
  const completo = (id: number, formularioId: number, rol: RolDepartamental) =>
    ({
      ...operativo(id, formularioId),
      identificador: `OP-${id}`,
      grupoRegistro: `registro-${id}`,
      creadoPor: 1,
      creadoPorRol: rol,
      creadoEn: new Date('2026-08-26T13:00:00.000Z'),
      compartirCon: null,
      compartirSolicitadoPor: null,
      compartirSolicitadoEn: null,
      tiposControl: [],
    }) as unknown as OperativoDeJornada;

  it('el de Instrucción se lleva solo lo que registró el DMIT en el 4 y el 6', async () => {
    const { servicio } = armar({
      operativos: [
        completo(1, 1, RolDepartamental.DMIP_OPERATIVOS),
        completo(2, 4, RolDepartamental.DMIP_OPERATIVOS),
        completo(3, 4, RolDepartamental.DMIT_INSTRUCTOR),
        completo(4, 6, RolDepartamental.DMIP_INSPECCIONES),
        completo(5, 6, RolDepartamental.DMIT_INSTRUCTOR),
      ],
      aprobacion: {
        departamento: RolDepartamental.DMIT_INSTRUCTOR,
        estado: 'EN_REVISION',
      } as never,
    });

    const documento = await servicio.exportar(JORNADA, {
      nombre: 'Aprobador',
      rol: RolDepartamental.APROBADOR_DMIT_INSTRUCCION,
      roles: [RolDepartamental.APROBADOR_DMIT_INSTRUCCION],
    });
    const libro = new ExcelJS.Workbook();
    await libro.xlsx.load(documento.contenido as unknown as ArrayBuffer);
    const datos = libro.getWorksheet('Datos');
    const identificadores: string[] = [];
    datos?.eachRow((fila, numero) => {
      if (numero > 1) identificadores.push(fila.getCell(6).text);
    });

    expect(identificadores.sort()).toEqual(['OP-3', 'OP-5']);
  });
});

/*
  MULTIROL: TODO SIGUE AL DEPARTAMENTO ELEGIDO (2026-11-18). Caso real: ldelaguerra llena Unidad
  de Operativos, Inspecciones e Instrucción y además es Dirección. Con «DMIT · Instrucción» elegido
  la jornada mostraba el 1 editable (la unión de sus roles); ahora solo lo de Instrucción.
*/
describe('JornadaService · multirol: todo sigue al departamento elegido', () => {
  const MULTIROL = {
    roles: [
      RolDepartamental.DMIP_OPERATIVOS,
      RolDepartamental.DMIP_INSPECCIONES,
      RolDepartamental.DMIT_INSTRUCTOR,
      RolDepartamental.DIRECTOR,
    ],
  };
  const conAlcance = () =>
    armar({
      aprobacion: { departamento: RolDepartamental.DMIT_INSTRUCTOR } as never,
      alcance: [
        RolDepartamental.DMIP_OPERATIVOS,
        RolDepartamental.DMIT_INSTRUCTOR,
      ],
    });
  const numeros = (secciones: { formulario: { numero: number } }[]) =>
    secciones.map((s) => s.formulario.numero);

  it('con Instrucción elegida: solo sus formularios propios y los que aporta', async () => {
    const { servicio, vista } = conAlcance();

    const { jornada, perspectiva } = await servicio.componerPara(
      JORNADA,
      MULTIROL,
      RolDepartamental.DMIT_INSTRUCTOR,
    );

    expect(numeros(jornada.secciones)).toEqual([4, 6]);
    expect(perspectiva.roles).toEqual([RolDepartamental.DMIT_INSTRUCTOR]);
    expect(vista).toHaveBeenCalledWith(
      JORNADA,
      RolDepartamental.DMIT_INSTRUCTOR,
    );
  });

  it('con Unidad de Operativos elegida: el 1 y el 4, sin el 6', async () => {
    const { servicio, vista } = conAlcance();

    const { jornada } = await servicio.componerPara(
      JORNADA,
      MULTIROL,
      RolDepartamental.DMIP_OPERATIVOS,
    );

    expect(numeros(jornada.secciones)).toEqual([1, 4]);
    expect(vista).toHaveBeenCalledWith(
      JORNADA,
      RolDepartamental.DMIP_OPERATIVOS,
    );
  });

  it('las pestañas: los tres departamentos que llena, también el que no tiene Aprobador', async () => {
    const { servicio, resumenes } = conAlcance();

    const { perspectiva } = await servicio.componerPara(JORNADA, MULTIROL);

    expect(perspectiva.departamentos).toEqual([
      RolDepartamental.DMIP_OPERATIVOS,
      RolDepartamental.DMIP_INSPECCIONES,
      RolDepartamental.DMIT_INSTRUCTOR,
    ]);
    expect(resumenes).toHaveBeenCalledWith(JORNADA, perspectiva.departamentos);
    // Sin pedirlo, el primero con Aprobador.
    expect(perspectiva.departamento).toBe(RolDepartamental.DMIP_OPERATIVOS);
  });

  it('un departamento sin Aprobador se ve y se edita, sin barra de aprobación', async () => {
    const { servicio, vista } = conAlcance();

    const { jornada, aprobacion, perspectiva } = await servicio.componerPara(
      JORNADA,
      MULTIROL,
      RolDepartamental.DMIP_INSPECCIONES,
    );

    expect(numeros(jornada.secciones)).toEqual([6]);
    expect(perspectiva.conAprobador).toBe(false);
    expect(aprobacion).toBeNull();
    expect(vista).not.toHaveBeenCalled();
  });

  it('un pedido ajeno no amplía el alcance: se ignora', async () => {
    const { servicio } = conAlcance();

    const { jornada, perspectiva } = await servicio.componerPara(
      JORNADA,
      { roles: [RolDepartamental.DMIP_OPERATIVOS] },
      RolDepartamental.DMIT_INSTRUCTOR,
    );

    expect(perspectiva.departamento).toBe(RolDepartamental.DMIP_OPERATIVOS);
    expect(perspectiva.departamentos).toEqual([
      RolDepartamental.DMIP_OPERATIVOS,
    ]);
    expect(numeros(jornada.secciones)).toEqual([1, 4]);
  });
});
