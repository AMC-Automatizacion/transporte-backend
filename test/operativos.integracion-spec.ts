/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Operativos
 * Archivo: operativos.integracion-spec.ts
 * Responsabilidad: Verificar los trece casos del plan contra la base real.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-08-06
 *
 * EXIGE LA BASE LEVANTADA. Se ejecuta con `npm run test:integracion`.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * SOBRE LAS VENTANAS DE CARGA. `VentanaCargaGuard` protege las tres escrituras de este
 * controlador, así que la suite **desactiva las ventanas mientras corre** y las restituye
 * al terminar: una ventana inactiva significa «sin restricción horaria» y deja escribir a
 * cualquier hora. Sin esto, la prueba pasaría por la mañana y fallaría a las 15H01.
 *
 * Es el mismo criterio de M-08 y M-13: el momento se controla, no se espera.
 *
 * SOBRE LOS DATOS. Los catálogos institucionales no están sembrados —PV-01, PV-03,
 * PV-25, PV-26— así que la suite crea los suyos con el prefijo `PRUEBA_M14` y los borra
 * al terminar. Ninguno es un dato aprobado y ninguno queda en la base.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import {
  AreaPersonal,
  EstadoCuadro,
  EstadoTransporte,
  PoliticaVehiculo,
  RolDepartamental,
  TipoContrato,
  type VentanaCarga,
} from '@prisma/client';
import type { Server } from 'node:http';
import cookieParser from 'cookie-parser';
import request from 'supertest';

import { AppModule } from '../src/app.module';
import { AllExceptionsFilter } from '../src/common/filters/http-exception.filter';
import { correlacionMiddleware } from '../src/common/interceptors/correlacion.middleware';
import { LoggerService } from '../src/common/logger/logger.service';
import { OperativosRepository } from '../src/modules/operativos/infrastructure/operativos.repository';
import { PrismaService } from '../src/prisma/prisma.service';
import { como } from './identidad-de-prueba';

const PREFIJO = 'PRUEBA_M14';
const API = '/api/v1';

const INSPECCIONES = '2';
const OPERATIVOS = '1';
const INSTRUCTOR = '3';
const DIRECTOR = '5';
const DAF = '4';

const FECHA = '2026-09-15';
const OTRA_FECHA = '2026-09-16';

interface OperativoRespuesta {
  id: number;
  identificador: string;
  secuencial: number;
  cuadroFecha: string;
  estadoTransporte: string;
  esNocturno: boolean;
  cruzaMedianoche: boolean;
  duracionHoras: number;
  alertaActiva: boolean;
  version: number;
  zonales: { id: number }[];
  instituciones: { id: number }[];
  puntoEncuentro: { id: number } | null;
  puntoLibre: string | null;
  tipoControl: { id: number } | null;
  tipoLibre: string | null;
  formulario: { codigo: string; colorFondo: string };
  observaciones: string | null;
}

describe('Operativos · integración', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let repositorio: OperativosRepository;
  let ventanasIniciales: VentanaCarga[] = [];

  /** Catálogos de la prueba. */
  let formularioInspecciones = 0;
  let formularioOperativos = 0;
  let zonalA = 0;
  let zonalB = 0;
  let puntoDeA = 0;
  let puntoDeB = 0;
  let tipoControl = 0;
  let institucion = 0;
  let cuadroId = 0;

  beforeAll(async () => {
    const modulo = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = modulo.createNestApplication({ bufferLogs: true });
    app.use(correlacionMiddleware);
    // La identidad viaja en la cookie de sesion: sin esto `request.cookies` es indefinido
    // y toda peticion recibe 401. Lo registra tambien `main.ts`.
    app.use(cookieParser());
    app.setGlobalPrefix('api/v1');
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    app.useGlobalFilters(new AllExceptionsFilter(app.get(LoggerService)));
    await app.init();

    prisma = app.get(PrismaService);
    repositorio = app.get(OperativosRepository);

    await limpiar();

    ventanasIniciales = await prisma.ventanaCarga.findMany();
    await prisma.ventanaCarga.updateMany({ data: { activo: false } });

    // `ck_formulario_numero` acota el número al rango 1 a 9 y `uq_formulario_numero` lo
    // hace único: la prueba solo puede crear los suyos si la tabla está vacía. Lo está
    // por PV-25 y PV-26. Si deja de estarlo, esto lo dice con claridad.
    const institucionales = await prisma.formulario.count({
      where: { codigo: { not: { startsWith: PREFIJO } } },
    });
    if (institucionales > 0) {
      throw new Error(
        't_formulario ya tiene formularios institucionales. Esta prueba crea los suyos con los números 3 y 4 y chocaría con ellos: revise la estrategia de datos de prueba antes de continuar.',
      );
    }

    formularioInspecciones = await crearFormulario(
      3,
      'INSP',
      RolDepartamental.DMIP_INSPECCIONES,
      RolDepartamental.DMIT_INSTRUCTOR,
      true,
    );
    formularioOperativos = await crearFormulario(
      4,
      'PMO',
      RolDepartamental.DMIP_OPERATIVOS,
      null,
      false,
    );

    const zonales = await prisma.zonal.findMany({ orderBy: { orden: 'asc' } });
    zonalA = zonales[0].id;
    zonalB = zonales[1].id;

    puntoDeA = await crearPunto('PUNTO A', zonalA);
    puntoDeB = await crearPunto('PUNTO B', zonalB);

    const tipo = await prisma.tipoControl.create({
      data: { nombre: `${PREFIJO} CONTROL DE VENTAS` },
    });
    tipoControl = tipo.id;

    const entidad = await prisma.institucion.create({
      data: { sigla: `${PREFIJO}AMT`, nombre: 'Agencia de Tránsito de prueba' },
    });
    institucion = entidad.id;

    // El tipo y la institución se delimitan a los DOS formularios; los puntos también.
    for (const formularioId of [formularioInspecciones, formularioOperativos]) {
      await prisma.formularioTipoControl.create({
        data: { formularioId, tipoId: tipoControl },
      });
      await prisma.formularioInstitucion.create({
        data: { formularioId, institucionId: institucion },
      });
      await prisma.formularioPunto.createMany({
        data: [
          { formularioId, puntoId: puntoDeA },
          { formularioId, puntoId: puntoDeB },
        ],
      });
    }

    const cuadro = await prisma.cuadroDiario.create({
      data: {
        fecha: comoFecha(FECHA),
        ordenTrabajo: `${PREFIJO}-OT-001`,
        nroSemana: 38,
        anioSemana: 2026,
      },
    });
    cuadroId = cuadro.id;

    await prisma.cuadroDiario.create({
      data: {
        fecha: comoFecha(OTRA_FECHA),
        ordenTrabajo: `${PREFIJO}-OT-002`,
        nroSemana: 38,
        anioSemana: 2026,
      },
    });
  });

  /**
   * LA RESTAURACIÓN VA EN `finally`, Y NO ES UN DETALLE DE ESTILO.
   *
   * Estaba después de `limpiar()` sin protección: el día que `limpiar()` falló —por una
   * orden de servicio con `RESTRICT`— las ventanas quedaron desactivadas en
   * `transportedb_pruebas`, y **la suite de ventanas empezó a fallar sin haber cambiado**.
   * Una suite que puede dejar la base peor de como la encontró contamina a las demás.
   */
  afterAll(async () => {
    try {
      await limpiar();
    } finally {
      for (const original of ventanasIniciales) {
        await prisma.ventanaCarga.update({
          where: { rol: original.rol },
          data: { activo: original.activo },
        });
      }
      await app.close();
    }
  });

  const limpiar = async (): Promise<void> => {
    // Antes que nada las órdenes: `fk_orden_operativo` es `RESTRICT`, y sin esto el
    // borrado en cascada del cuadro se detiene y la suite queda inservible para la
    // siguiente ejecución. Lo descubrió la prueba de la baja con orden emitida.
    await prisma.ordenServicio.deleteMany({
      where: { codigo: { startsWith: 'ORD-BAJA-' } },
    });
    await prisma.funcionario.deleteMany({
      where: { apellidos: 'PRUEBA BAJA' },
    });
    await prisma.cuadroDiario.deleteMany({
      where: { ordenTrabajo: { startsWith: PREFIJO } },
    });
    await prisma.formulario.deleteMany({
      where: { codigo: { startsWith: PREFIJO } },
    });
    await prisma.puntoEncuentro.deleteMany({
      where: { nombre: { startsWith: PREFIJO } },
    });
    await prisma.tipoControl.deleteMany({
      where: { nombre: { startsWith: PREFIJO } },
    });
    await prisma.institucion.deleteMany({
      where: { sigla: { startsWith: PREFIJO } },
    });
  };

  const crearFormulario = async (
    numero: number,
    sufijo: string,
    rolDueno: RolDepartamental,
    rolCompartido: RolDepartamental | null,
    capturaLibreTipo: boolean,
  ): Promise<number> => {
    const formulario = await prisma.formulario.create({
      data: {
        numero,
        codigo: `${PREFIJO}_${sufijo}`,
        nombre: `FORMULARIO DE PRUEBA ${sufijo}`,
        colorFondo: '#EEEEEE',
        colorAcento: '#000000',
        colorNombre: 'gris',
        rolDueno,
        rolCompartido,
        cupoCompartido: rolCompartido ? 1 : null,
        politicaVehiculo: PoliticaVehiculo.CONDICIONAL,
        // RN-20, separada por catálogo el 2026-08-11. Solo el tipo de control ofrece
        // ADICIONALES; el punto no lo hace en ninguno de los nueve del insumo.
        capturaLibrePunto: false,
        capturaLibreTipo,
        orden: numero,
        // Un solo prefijo: la elección entre varios es PV-27 y se prueba aparte.
        prefijos: {
          create: [{ prefijo: sufijo, esPredeterminado: true }],
        },
      },
    });

    return formulario.id;
  };

  const crearPunto = async (nombre: string, zonalId: number): Promise<number> => {
    const punto = await prisma.puntoEncuentro.create({
      data: { nombre: `${PREFIJO} ${nombre}`, zonalId },
    });
    return punto.id;
  };

  const servidor = (): Server => app.getHttpServer() as Server;

  /** Registro válido de Inspecciones. Cada prueba ajusta lo que necesita. */
  const registroValido = (cambios: Record<string, unknown> = {}) => ({
    cuadroFecha: FECHA,
    formularioCodigo: `${PREFIJO}_INSP`,
    horaInicio: '08:00',
    horaFin: '12:00',
    zonalesIds: [zonalA],
    puntoEncuentroId: puntoDeA,
    tipoControlId: tipoControl,
    institucionesIds: [institucion],
    ...cambios,
  });

  const registrar = (usuario: string, cuerpo: Record<string, unknown>) =>
    request(servidor())
      .post(`${API}/operativos`)
      .set(como(usuario))
      .send(cuerpo);

  describe('registro', () => {
    it('caso 1 · registra en el formulario propio con identificador generado', async () => {
      const respuesta = await registrar(INSPECCIONES, registroValido()).expect(
        201,
      );

      const operativo = respuesta.body as OperativoRespuesta;
      expect(operativo.identificador).toBe('INSP-001-15-SEP-2026');
      expect(operativo.secuencial).toBe(1);
      expect(operativo.cuadroFecha).toBe(FECHA);
      expect(operativo.duracionHoras).toBe(4);
    });

    it('caso 6 · nace PENDIENTE, sin conductor ni vehículo y con alerta activa', async () => {
      const respuesta = await registrar(
        INSPECCIONES,
        registroValido({ horaInicio: '13:00', horaFin: '17:00' }),
      ).expect(201);

      const operativo = respuesta.body as OperativoRespuesta;
      expect(operativo.estadoTransporte).toBe(EstadoTransporte.PENDIENTE);
      expect(operativo.alertaActiva).toBe(true);

      const guardado = await prisma.operativo.findUnique({
        where: { id: operativo.id },
      });
      expect(guardado?.conductorId).toBeNull();
      expect(guardado?.vehiculoId).toBeNull();
    });

    it('el secuencial continúa dentro del mismo formulario y jornada', async () => {
      const respuesta = await registrar(
        INSPECCIONES,
        registroValido({ horaInicio: '06:00', horaFin: '07:00' }),
      ).expect(201);

      expect((respuesta.body as OperativoRespuesta).secuencial).toBe(3);
    });

    it('caso 4 · otra fecha vuelve a empezar en 001', async () => {
      const respuesta = await registrar(
        INSPECCIONES,
        registroValido({ cuadroFecha: OTRA_FECHA }),
      ).expect(201);

      const operativo = respuesta.body as OperativoRespuesta;
      expect(operativo.secuencial).toBe(1);
      expect(operativo.identificador).toBe('INSP-001-16-SEP-2026');
    });

    it('caso 5 · dos registros concurrentes reciben secuenciales distintos', async () => {
      const [una, otra] = await Promise.all([
        registrar(INSPECCIONES, registroValido({ horaInicio: '20:00', horaFin: '22:00' })),
        registrar(INSPECCIONES, registroValido({ horaInicio: '21:00', horaFin: '23:00' })),
      ]);

      expect(una.status).toBe(201);
      expect(otra.status).toBe(201);

      const primera = una.body as OperativoRespuesta;
      const segunda = otra.body as OperativoRespuesta;

      expect(primera.secuencial).not.toBe(segunda.secuencial);
      expect(primera.identificador).not.toBe(segunda.identificador);
    });

    it('el horario nocturno se deriva de la franja configurada', async () => {
      const respuesta = await registrar(
        INSPECCIONES,
        registroValido({ horaInicio: '22:00', horaFin: '02:00' }),
      ).expect(201);

      const operativo = respuesta.body as OperativoRespuesta;
      expect(operativo.esNocturno).toBe(true);
      expect(operativo.cruzaMedianoche).toBe(true);
      expect(operativo.duracionHoras).toBe(4);
    });

    it('RN-20 · acepta el tipo adicional cuando el formulario lo ofrece', async () => {
      const respuesta = await registrar(
        INSPECCIONES,
        registroValido({
          horaInicio: '05:00',
          horaFin: '05:30',
          tipoControlId: undefined,
          tipoLibre: 'Control de escombros',
        }),
      ).expect(201);

      const operativo = respuesta.body as OperativoRespuesta;
      expect(operativo.tipoControl).toBeNull();
      expect(operativo.tipoLibre).toBe('Control de escombros');
    });

    it('la respuesta trae los colores del formulario', async () => {
      const respuesta = await registrar(
        INSPECCIONES,
        registroValido({ horaInicio: '04:00', horaFin: '05:00' }),
      ).expect(201);

      expect((respuesta.body as OperativoRespuesta).formulario.colorFondo).toBe(
        '#EEEEEE',
      );
    });
  });

  describe('autorización', () => {
    it('caso 2 · registrar en formulario ajeno responde 403', async () => {
      const respuesta = await registrar(
        INSPECCIONES,
        registroValido({ formularioCodigo: `${PREFIJO}_PMO` }),
      ).expect(403);

      expect((respuesta.body as { codigo: string }).codigo).toBe(
        'FORMULARIO_NO_AUTORIZADO',
      );
    });

    it('caso 11 · el DIRECTOR no registra operativos', async () => {
      const respuesta = await registrar(DIRECTOR, registroValido()).expect(403);

      expect((respuesta.body as { codigo: string }).codigo).toBe(
        'ROL_NO_AUTORIZADO',
      );
    });

    it('PER-03 · la DAF tampoco', async () => {
      await registrar(DAF, registroValido()).expect(403);
    });

    it('sin identidad responde 401', async () => {
      await request(servidor())
        .post(`${API}/operativos`)
        .send(registroValido())
        .expect(401);
    });

    it('el rol COMPARTIDO no es dueño: no puede registrar en el formulario', async () => {
      // El DMIT comparte cupo de personal en el formulario, no la propiedad del
      // operativo. La guarda lo deja pasar —para ella compartir es acceso— y el
      // servicio no: registrar es del dueño. PER-06.
      const respuesta = await registrar(INSTRUCTOR, registroValido()).expect(
        403,
      );

      const cuerpo = respuesta.body as { codigo: string; mensaje: string };
      expect(cuerpo.codigo).toBe('FORMULARIO_NO_AUTORIZADO');
      expect(cuerpo.mensaje).toContain('cupo de personal');
    });
  });

  describe('validación del contrato', () => {
    it('caso 3 · enviar conductorId responde 400 nombrando el campo', async () => {
      const respuesta = await registrar(
        INSPECCIONES,
        registroValido({ conductorId: 7 }),
      ).expect(400);

      const cuerpo = respuesta.body as { codigo: string; mensaje: string };
      expect(cuerpo.codigo).toBe('CAMPOS_NO_PERMITIDOS');
      expect(cuerpo.mensaje).toContain('conductorId');
    });

    it('enviar el identificador o el secuencial también se rechaza', async () => {
      const respuesta = await registrar(
        INSPECCIONES,
        registroValido({ identificador: 'INVENTADO-001', secuencial: 99 }),
      ).expect(400);

      const cuerpo = respuesta.body as { codigo: string; mensaje: string };
      expect(cuerpo.codigo).toBe('CAMPOS_NO_PERMITIDOS');
      expect(cuerpo.mensaje).toContain('identificador');
    });

    it('caso 7 · la hora 08:15 se rechaza', async () => {
      const respuesta = await registrar(
        INSPECCIONES,
        registroValido({ horaInicio: '08:15' }),
      ).expect(400);

      expect((respuesta.body as { mensaje: string }).mensaje).toContain(
        'hora en punto o y media',
      );
    });

    it('caso 8 · sin ninguna zonal se rechaza', async () => {
      const respuesta = await registrar(
        INSPECCIONES,
        registroValido({ zonalesIds: [] }),
      ).expect(400);

      expect((respuesta.body as { mensaje: string }).mensaje).toContain(
        'zonal',
      );
    });

    it('caso 9 · punto del catálogo y punto libre a la vez se rechaza', async () => {
      const respuesta = await registrar(
        INSPECCIONES,
        registroValido({ puntoLibre: 'Frente al mercado' }),
      ).expect(400);

      expect((respuesta.body as { mensaje: string }).mensaje).toContain(
        'no las dos cosas',
      );
    });

    it('sin ninguna institución se rechaza', async () => {
      await registrar(
        INSPECCIONES,
        registroValido({ institucionesIds: [] }),
      ).expect(400);
    });

    it('INV-07 · un punto de otra zonal se rechaza nombrando ambas', async () => {
      const respuesta = await registrar(
        INSPECCIONES,
        registroValido({ zonalesIds: [zonalA], puntoEncuentroId: puntoDeB }),
      ).expect(400);

      expect((respuesta.body as { mensaje: string }).mensaje).toContain(
        'PUNTO B',
      );
    });

    it('RN-20 · el formulario que NO ofrece ADICIONALES rechaza el tipo libre', async () => {
      const respuesta = await registrar(
        OPERATIVOS,
        registroValido({
          formularioCodigo: `${PREFIJO}_PMO`,
          tipoControlId: undefined,
          tipoLibre: 'Lo que sea',
        }),
      ).expect(400);

      expect((respuesta.body as { mensaje: string }).mensaje).toContain(
        'ADICIONALES',
      );
    });

    /**
     * REGLA DEL 2026-08-11 · LA JORNADA SE ABRE SOLA AL REGISTRAR.
     *
     * Hasta esa fecha esta prueba afirmaba lo contrario —«una jornada que nadie abrió no
     * admite registro», con `404`—, porque la apertura era un acto previo del
     * `ADMINISTRADOR`. Se conserva el caso, invertido, para que quede constancia de que
     * el cambio fue deliberado y no una regresión.
     */
    it('registrar abre la jornada que todavía no existe', async () => {
      const fecha = '2030-01-01';
      const orden = `AMC-${fecha}`;

      try {
        const respuesta = await registrar(
          INSPECCIONES,
          registroValido({ cuadroFecha: fecha }),
        ).expect(201);

        expect((respuesta.body as { cuadroFecha: string }).cuadroFecha).toBe(
          fecha,
        );

        const abierta = await prisma.cuadroDiario.findFirst({
          where: { ordenTrabajo: orden },
        });
        expect(abierta?.estado).toBe(EstadoCuadro.BORRADOR);
      } finally {
        // `limpiar()` no la alcanza: la orden de trabajo la compone el servidor a partir
        // de la fecha y no lleva el prefijo de las pruebas. Los operativos van primero
        // porque `fk_operativo_cuadro` no es en cascada.
        await prisma.operativo.deleteMany({
          where: { cuadro: { ordenTrabajo: orden } },
        });
        await prisma.cuadroDiario.deleteMany({
          where: { ordenTrabajo: orden },
        });
      }
    });

    it('no abre una jornada que ya pasó', async () => {
      // El único límite de la apertura automática. Sin él, un error en el selector de
      // fecha dejaría jornadas de días ya ocurridos, con su matriz y todo.
      const respuesta = await registrar(
        INSPECCIONES,
        registroValido({ cuadroFecha: '2020-01-01' }),
      ).expect(400);

      expect((respuesta.body as { mensaje: string }).mensaje).toContain(
        '2020-01-01',
      );
    });
  });

  describe('consulta (PER-02)', () => {
    it('caso 12 · un rol departamental recibe solo sus filas', async () => {
      await registrar(
        OPERATIVOS,
        registroValido({ formularioCodigo: `${PREFIJO}_PMO` }),
      ).expect(201);

      const respuesta = await request(servidor())
        .get(`${API}/operativos?fecha=${FECHA}`)
        .set(como(INSPECCIONES))
        .expect(200);

      const cuerpo = respuesta.body as {
        datos: OperativoRespuesta[];
        meta: { total: number };
      };

      expect(cuerpo.datos.length).toBeGreaterThan(0);
      expect(
        cuerpo.datos.every(
          (operativo) => operativo.formulario.codigo === `${PREFIJO}_INSP`,
        ),
      ).toBe(true);
    });

    it('la Dirección ve los dos formularios de la jornada', async () => {
      const respuesta = await request(servidor())
        .get(`${API}/operativos?fecha=${FECHA}&tamanio=200`)
        .set(como(DIRECTOR))
        .expect(200);

      const codigos = new Set(
        (respuesta.body as { datos: OperativoRespuesta[] }).datos.map(
          (operativo) => operativo.formulario.codigo,
        ),
      );

      expect(codigos.has(`${PREFIJO}_INSP`)).toBe(true);
      expect(codigos.has(`${PREFIJO}_PMO`)).toBe(true);
    });

    it('el rol compartido ve los operativos del formulario que comparte, no los demás', async () => {
      // El DMIT tiene cupo de una persona en el formulario de Inspecciones: necesita
      // encontrar esos operativos para asignarla en M-15. Los del formulario de
      // Operativos, en cambio, no le corresponden.
      const respuesta = await request(servidor())
        .get(`${API}/operativos?fecha=${FECHA}&tamanio=200`)
        .set(como(INSTRUCTOR))
        .expect(200);

      const datos = (respuesta.body as { datos: OperativoRespuesta[] }).datos;
      expect(datos.length).toBeGreaterThan(0);
      expect(
        datos.every(
          (operativo) => operativo.formulario.codigo === `${PREFIJO}_INSP`,
        ),
      ).toBe(true);

      // Y el listado no discrepa de la consulta directa.
      await request(servidor())
        .get(`${API}/operativos/${datos[0].id}`)
        .set(como(INSTRUCTOR))
        .expect(200);
    });

    it('un operativo de otro departamento no se abre por su identificador', async () => {
      const ajeno = await prisma.operativo.findFirst({
        where: { formularioId: formularioOperativos, activo: true },
      });

      const respuesta = await request(servidor())
        .get(`${API}/operativos/${ajeno?.id ?? 0}`)
        .set(como(INSPECCIONES))
        .expect(403);

      expect((respuesta.body as { codigo: string }).codigo).toBe(
        'FORMULARIO_NO_AUTORIZADO',
      );
    });

    it('un identificador inexistente responde 404', async () => {
      await request(servidor())
        .get(`${API}/operativos/999999`)
        .set(como(INSPECCIONES))
        .expect(404);
    });
  });

  describe('edición', () => {
    it('modifica el horario y sube la versión, sin tocar el identificador', async () => {
      const creado = await registrar(
        INSPECCIONES,
        registroValido({ horaInicio: '09:00', horaFin: '10:00' }),
      ).expect(201);

      const original = creado.body as OperativoRespuesta;

      const respuesta = await request(servidor())
        .patch(`${API}/operativos/${original.id}`)
        .set(como(INSPECCIONES))
        .send({ version: original.version, horaFin: '14:00' })
        .expect(200);

      const editado = respuesta.body as OperativoRespuesta;
      expect(editado.identificador).toBe(original.identificador);
      expect(editado.horaFin ?? editado).toBeDefined();
      expect(editado.duracionHoras).toBe(5);
      expect(editado.version).toBe(original.version + 1);
    });

    it('caso 10 · una versión desactualizada responde 409', async () => {
      const creado = await registrar(
        INSPECCIONES,
        registroValido({ horaInicio: '03:00', horaFin: '04:00' }),
      ).expect(201);

      const original = creado.body as OperativoRespuesta;

      await request(servidor())
        .patch(`${API}/operativos/${original.id}`)
        .set(como(INSPECCIONES))
        .send({ version: original.version, horaFin: '05:00' })
        .expect(200);

      const respuesta = await request(servidor())
        .patch(`${API}/operativos/${original.id}`)
        .set(como(INSPECCIONES))
        .send({ version: original.version, horaFin: '06:00' })
        .expect(409);

      const cuerpo = respuesta.body as { codigo: string; mensaje: string };
      expect(cuerpo.codigo).toBe('CONFLICTO_CONCURRENCIA');
      expect(cuerpo.mensaje).toContain('otra persona');
    });

    it('sin la versión no se puede editar', async () => {
      const alguno = await prisma.operativo.findFirst({
        where: { formularioId: formularioInspecciones, activo: true },
      });

      await request(servidor())
        .patch(`${API}/operativos/${alguno?.id ?? 0}`)
        .set(como(INSPECCIONES))
        .send({ horaFin: '18:00' })
        .expect(400);
    });

    it('cambiar las zonales reemplaza las filas puente', async () => {
      const creado = await registrar(
        INSPECCIONES,
        registroValido({ horaInicio: '02:00', horaFin: '03:00' }),
      ).expect(201);

      const original = creado.body as OperativoRespuesta;

      const respuesta = await request(servidor())
        .patch(`${API}/operativos/${original.id}`)
        .set(como(INSPECCIONES))
        .send({ version: original.version, zonalesIds: [zonalA, zonalB] })
        .expect(200);

      expect((respuesta.body as OperativoRespuesta).zonales).toHaveLength(2);
    });

    it('un departamento ajeno no puede editar, aunque conozca el identificador', async () => {
      const alguno = await prisma.operativo.findFirst({
        where: { formularioId: formularioInspecciones, activo: true },
      });

      const respuesta = await request(servidor())
        .patch(`${API}/operativos/${alguno?.id ?? 0}`)
        .set(como(OPERATIVOS))
        .send({ version: 1, horaFin: '18:00' })
        .expect(403);

      expect((respuesta.body as { codigo: string }).codigo).toBe(
        'FORMULARIO_NO_AUTORIZADO',
      );
    });
  });

  /**
   * PV-10 cambió el 2026-08-07: la baja BORRA la fila mientras no haya órdenes emitidas.
   * Estas dos pruebas afirmaban lo contrario y se reescribieron con la regla nueva.
   */
  describe('baja (PV-10)', () => {
    it('sin órdenes emitidas, el operativo desaparece de la base', async () => {
      const creado = await registrar(
        INSPECCIONES,
        registroValido({ horaInicio: '01:00', horaFin: '02:00' }),
      ).expect(201);

      const original = creado.body as OperativoRespuesta;

      const baja = await request(servidor())
        .delete(`${API}/operativos/${original.id}?version=${original.version}`)
        .set(como(INSPECCIONES))
        .expect(200);

      expect((baja.body as { eliminado: boolean }).eliminado).toBe(true);

      // No queda fila.
      const guardado = await prisma.operativo.findUnique({
        where: { id: original.id },
      });
      expect(guardado).toBeNull();

      await request(servidor())
        .get(`${API}/operativos/${original.id}`)
        .set(como(INSPECCIONES))
        .expect(404);
    });

    /** Lo que cayó con él: sin `CASCADE` quedarían filas apuntando a un operativo ausente. */
    it('arrastra sus zonales, instituciones y personal', async () => {
      const creado = await registrar(
        INSPECCIONES,
        registroValido({ horaInicio: '03:00', horaFin: '04:00' }),
      ).expect(201);

      const operativo = creado.body as OperativoRespuesta;

      await request(servidor())
        .delete(`${API}/operativos/${operativo.id}?version=${operativo.version}`)
        .set(como(INSPECCIONES))
        .expect(200);

      expect(
        await prisma.operativoZonal.count({
          where: { operativoId: operativo.id },
        }),
      ).toBe(0);
      expect(
        await prisma.operativoInstitucion.count({
          where: { operativoId: operativo.id },
        }),
      ).toBe(0);
      expect(
        await prisma.asignacionPersonal.count({
          where: { operativoId: operativo.id },
        }),
      ).toBe(0);
    });

    it('el secuencial del operativo eliminado SÍ se reutiliza', async () => {
      const creado = await registrar(
        INSPECCIONES,
        registroValido({ horaInicio: '00:00', horaFin: '01:00' }),
      ).expect(201);

      const eliminado = creado.body as OperativoRespuesta;

      await request(servidor())
        .delete(`${API}/operativos/${eliminado.id}?version=${eliminado.version}`)
        .set(como(INSPECCIONES))
        .expect(200);

      const siguiente = await registrar(
        INSPECCIONES,
        registroValido({ horaInicio: '23:00', horaFin: '23:30' }),
      ).expect(201);

      // Mismo número y mismo identificador: la numeración del día no deja huecos.
      expect((siguiente.body as OperativoRespuesta).secuencial).toBe(
        eliminado.secuencial,
      );
      expect((siguiente.body as OperativoRespuesta).identificador).toBe(
        eliminado.identificador,
      );
    });

    /**
     * La otra mitad de la decisión: con una orden emitida la fila **se conserva**.
     *
     * No es una preferencia sino la base: `fk_orden_operativo` es `RESTRICT`. Si el
     * servicio intentara borrar, la transacción entera fallaría y la baja no ocurriría
     * en absoluto; se comprueba que responde `200` y que la fila queda desactivada.
     */
    it('con una orden emitida, el operativo se conserva desactivado', async () => {
      const creado = await registrar(
        INSPECCIONES,
        registroValido({ horaInicio: '05:00', horaFin: '06:00' }),
      ).expect(201);

      const operativo = creado.body as OperativoRespuesta;

      const funcionario = await prisma.funcionario.create({
        data: {
          cedula: `${Date.now()}`.slice(-10),
          apellidos: 'PRUEBA BAJA',
          nombres: 'ORDEN EMITIDA',
          area: AreaPersonal.OPERATIVOS,
          tipoContrato: TipoContrato.NOMBRAMIENTO,
          direccion: RolDepartamental.DMIP_INSPECCIONES,
        },
      });

      await prisma.ordenServicio.create({
        data: {
          operativoId: operativo.id,
          funcionarioId: funcionario.id,
          codigo: `ORD-BAJA-${operativo.id}`,
          datoAislado: {},
          emitidaPor: 2,
        },
      });

      const baja = await request(servidor())
        .delete(`${API}/operativos/${operativo.id}?version=${operativo.version}`)
        .set(como(INSPECCIONES))
        .expect(200);

      const cuerpo = baja.body as {
        eliminado: boolean;
        ordenesEmitidas: number;
      };
      expect(cuerpo.eliminado).toBe(false);
      expect(cuerpo.ordenesEmitidas).toBe(1);

      const guardado = await prisma.operativo.findUnique({
        where: { id: operativo.id },
      });
      expect(guardado?.activo).toBe(false);
      expect(guardado?.identificador).toBe(operativo.identificador);
    });

    it('la baja queda auditada como ELIMINAR', async () => {
      const creado = await registrar(
        INSPECCIONES,
        registroValido({ horaInicio: '15:00', horaFin: '16:00' }),
      ).expect(201);

      const operativo = creado.body as OperativoRespuesta;

      await request(servidor())
        .delete(`${API}/operativos/${operativo.id}?version=${operativo.version}`)
        .set(como(INSPECCIONES))
        .expect(200);

      const trazas = await prisma.auditoria.findMany({
        where: { entidad: 't_operativo', entidadId: operativo.id },
        orderBy: { id: 'asc' },
      });

      expect(trazas.map((traza) => traza.accion)).toEqual(['CREAR', 'ELIMINAR']);
      expect(trazas[1].rol).toBe(RolDepartamental.DMIP_INSPECCIONES);
    });
  });

  describe('caso 13 · atomicidad de la escritura multitabla', () => {
    it('un fallo a mitad no deja ni operativo, ni zonales, ni instituciones', async () => {
      const antes = await prisma.operativo.count({ where: { cuadroId } });

      const fallo = new Error('fallo simulado a mitad de la transacción');

      await expect(
        repositorio.ejecutarEnTransaccion(async (cliente) => {
          await repositorio.crear(
            {
              cuadroId,
              formularioId: formularioInspecciones,
              identificador: 'INSP-900-15-SEP-2026',
              secuencial: 900,
              horaInicio: '08:00',
              horaFin: '09:00',
              esNocturno: false,
              cruzaMedianoche: false,
              duracionHoras: 1,
              puntoEncuentroId: puntoDeA,
              puntoLibre: null,
              tipoControlId: tipoControl,
              tipoLibre: null,
              observaciones: null,
              zonalIds: [zonalA],
              institucionIds: [institucion],
              origenId: null,
              // Un operativo nace sin transporte: los dos campos son de la DAF (RN-40).
              // Solo un adicional los recibe al nacer, heredados de su origen.
              transporte: null,
              rol: RolDepartamental.DMIP_INSPECCIONES,
              usuarioId: 2,
            },
            cliente,
          );

          // El operativo YA está insertado en esta transacción. Aquí se simula el fallo
          // posterior —la auditoría, por ejemplo— que debe deshacerlo todo.
          throw fallo;
        }),
      ).rejects.toBe(fallo);

      expect(await prisma.operativo.count({ where: { cuadroId } })).toBe(antes);
      expect(
        await prisma.operativo.count({
          where: { identificador: 'INSP-900-15-SEP-2026' },
        }),
      ).toBe(0);
      expect(
        await prisma.operativoZonal.count({
          where: { operativo: { secuencial: 900 } },
        }),
      ).toBe(0);
    });
  });
});

function comoFecha(texto: string): Date {
  return new Date(`${texto}T00:00:00.000Z`);
}
