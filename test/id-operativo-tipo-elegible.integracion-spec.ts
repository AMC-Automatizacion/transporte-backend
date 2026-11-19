/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Id Operativo con tipo elegible
 * Archivo: id-operativo-tipo-elegible.integracion-spec.ts
 * Responsabilidad: Verificar de punta a punta el Id OC/IC del formulario de tipo elegible.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-18
 *
 * Con la aplicación entera y la base real (`transportedb_pruebas`), lo que protege:
 *
 *   · regla 1: OC e IC con contadores separados, por formulario, prefijo y fecha del operativo;
 *     cada fecha vuelve a 001;
 *   · el formulario de tipo elegible no comparte numeración con uno de prefijo fijo, y el de
 *     prefijo fijo sigue numerando exactamente como antes (incluido que borrar su último operativo
 *     libere el número);
 *   · dos registros simultáneos no duplican el Id (contador atómico en la transacción del alta);
 *   · un número eliminado del tipo elegible no se reutiliza;
 *   · editar no cambia el tipo ni el Id, y el intento explícito responde 400;
 *   · los operativos anteriores conservan su Id y el contador sigue desde el máximo;
 *   · la configuración del Id es solo de Administración.
 *
 * Fechas de 2031: no chocan con datos reales ni con «hoy». Los formularios llevan números (41, 42)
 * que ninguna otra suite usa.
 */

import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import {
  AccesoFormulario,
  AreaPersonal,
  PoliticaVehiculo,
  RolDepartamental,
  TipoTransporte,
  type VentanaCarga,
} from '@prisma/client';
import type { Server } from 'node:http';
import cookieParser from 'cookie-parser';
import request from 'supertest';

import { AppModule } from '../src/app.module';
import { AllExceptionsFilter } from '../src/common/filters/http-exception.filter';
import { correlacionMiddleware } from '../src/common/interceptors/correlacion.middleware';
import { LoggerService } from '../src/common/logger/logger.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { como } from './identidad-de-prueba';
import { cargarJornadas } from './jornadas-de-prueba';

const PREFIJO = 'PRUEBA_IDOP';
const API = '/api/v1';
const OPERATIVOS = '1';
const INSTRUCCION = '3';
const ADMINISTRADOR = '6';
const ELEGIBLE = `${PREFIJO}_DMIT`;
const FIJO = `${PREFIJO}_FIJOS`;
/** Tres jornadas: la principal, la del reinicio diario y la de los datos «anteriores». */
const FECHA = '2031-06-11';
const FECHA_SIGUIENTE = '2031-06-12';
const FECHA_HEREDADA = '2031-06-13';
const FECHAS = [FECHA, FECHA_SIGUIENTE, FECHA_HEREDADA].map(
  (fecha) => new Date(`${fecha}T00:00:00.000Z`),
);

interface OperativoRespuesta {
  id: number;
  identificador: string;
  tipoCodigo: string | null;
  version: number;
}

describe('Id Operativo con tipo elegible (OC/IC) · integración', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let ventanasIniciales: VentanaCarga[] = [];
  const catalogo: Record<
    string,
    {
      id: number;
      zona: number;
      punto: number;
      tipo: number;
      amc: number;
      ppnn: number;
    }
  > = {};

  const servidor = (): Server => app.getHttpServer() as Server;

  const limpiar = async (): Promise<void> => {
    await prisma.operativo.deleteMany({
      where: { formulario: { codigo: { startsWith: PREFIJO } } },
    });
    await prisma.cuadroDiario.deleteMany({ where: { fecha: { in: FECHAS } } });
    await prisma.formulario.deleteMany({
      where: { codigo: { startsWith: PREFIJO } },
    });
  };

  /** Un formulario con su zonal, punto, tipo de control y dos instituciones (AMC y PPNN). */
  const crearFormulario = async (datos: {
    numero: number;
    codigo: string;
    rol: RolDepartamental;
    prefijo: string;
    tipoElegible: boolean;
    zona: number;
  }): Promise<void> => {
    const formulario = await prisma.formulario.create({
      data: {
        numero: datos.numero,
        codigo: datos.codigo,
        nombre: `FORMULARIO ${datos.codigo}`,
        colorFondo: '#EEEEEE',
        colorAcento: '#000000',
        colorNombre: 'gris',
        rolDueno: datos.rol,
        politicaVehiculo: PoliticaVehiculo.CONDICIONAL,
        tipoTransporteDefecto: TipoTransporte.PROPIOS_MEDIOS,
        orden: datos.numero,
        modoIdOperativo: datos.tipoElegible ? 'TIPO_ELEGIBLE' : 'PREFIJO_FIJO',
        roles: {
          create: [{ rol: datos.rol, acceso: AccesoFormulario.ESCRITURA }],
        },
        areas: { create: [{ area: AreaPersonal.INSTRUCCION }] },
        prefijos: {
          create: [{ prefijo: datos.prefijo, esPredeterminado: true }],
        },
        zonales: { create: [{ zonaId: datos.zona, orden: 1 }] },
        ...(datos.tipoElegible
          ? {
              tiposOperativo: {
                create: [
                  { codigo: 'OC', nombre: 'Operativo de Control', orden: 1 },
                  { codigo: 'IC', nombre: 'Intervención de Control', orden: 2 },
                ],
              },
            }
          : {}),
      },
    });
    const [punto, tipo, amc, ppnn] = await Promise.all([
      prisma.puntoEncuentro.create({
        data: {
          formularioId: formulario.id,
          zonalId: datos.zona,
          nombre: `${datos.codigo} PUNTO`,
        },
      }),
      prisma.tipoControl.create({
        data: {
          formularioId: formulario.id,
          nombre: `${datos.codigo} CONTROL`,
        },
      }),
      prisma.institucion.create({
        data: { formularioId: formulario.id, sigla: 'AMC', nombre: 'AMC' },
      }),
      prisma.institucion.create({
        data: { formularioId: formulario.id, sigla: 'PPNN', nombre: 'PPNN' },
      }),
    ]);
    catalogo[datos.codigo] = {
      id: formulario.id,
      zona: datos.zona,
      punto: punto.id,
      tipo: tipo.id,
      amc: amc.id,
      ppnn: ppnn.id,
    };
  };

  /** Un registro en modo clásico (el operativo trae su horario), sin personal. */
  const registrar = (
    codigo: string,
    extra: Record<string, unknown> = {},
    fecha = FECHA,
    quien = codigo === ELEGIBLE ? INSTRUCCION : OPERATIVOS,
  ) => {
    const c = catalogo[codigo];
    return request(servidor())
      .post(`${API}/operativos`)
      .set(como(quien))
      .send({
        cuadroFecha: fecha,
        formularioCodigo: codigo,
        horaInicio: '08:00',
        horaFin: '10:00',
        zonalesIds: [c.zona],
        puntoEncuentroId: c.punto,
        tipoControlId: c.tipo,
        institucionesIds: [c.amc],
        tipoTransporte: TipoTransporte.PROPIOS_MEDIOS,
        ...extra,
      });
  };

  const registrarElegible = async (
    tipoCodigo: string,
    fecha = FECHA,
  ): Promise<OperativoRespuesta> =>
    (await registrar(ELEGIBLE, { tipoCodigo }, fecha).expect(201))
      .body as OperativoRespuesta;

  const retirar = (operativo: OperativoRespuesta, quien: string) =>
    request(servidor())
      .delete(`${API}/operativos/${operativo.id}`)
      .query({ version: operativo.version })
      .set(como(quien))
      .expect(200);

  beforeAll(async () => {
    const modulo = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = modulo.createNestApplication({ bufferLogs: true });
    app.use(correlacionMiddleware);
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
    await cargarJornadas(prisma);
    await limpiar();
    // Sin ventanas activas la carga queda abierta: la ventana no es lo que se prueba aquí.
    ventanasIniciales = await prisma.ventanaCarga.findMany();
    await prisma.ventanaCarga.updateMany({ data: { activo: false } });

    const zona = (
      await prisma.zonal.findFirstOrThrow({
        where: { activo: true },
        orderBy: { orden: 'asc' },
      })
    ).id;
    await crearFormulario({
      numero: 41,
      codigo: ELEGIBLE,
      rol: RolDepartamental.DMIT_INSTRUCTOR,
      prefijo: 'OC',
      tipoElegible: true,
      zona,
    });
    await crearFormulario({
      numero: 42,
      codigo: FIJO,
      rol: RolDepartamental.DMIP_OPERATIVOS,
      prefijo: 'OCFIDOP',
      tipoElegible: false,
      zona,
    });
  });

  afterAll(async () => {
    try {
      await limpiar();
      for (const original of ventanasIniciales) {
        await prisma.ventanaCarga.update({
          where: { id: original.id },
          data: { activo: original.activo },
        });
      }
    } finally {
      await app.close();
    }
  });

  it('la vista previa anuncia el Id con el tipo y la fecha del operativo, sin reservarlo', async () => {
    const vista = await request(servidor())
      .get(`${API}/operativos/proximo-identificador`)
      .query({ fecha: FECHA, formulario: ELEGIBLE, tipo: 'IC' })
      .set(como(INSTRUCCION))
      .expect(200);

    expect(vista.body).toEqual({
      prefijo: 'IC',
      siguiente: 1,
      identificador: 'IC-001-11-JUN-2031',
    });
  });

  it('regla 1: OC e IC con contadores separados en la misma fecha', async () => {
    const ids: string[] = [];
    for (const tipo of ['OC', 'OC', 'IC', 'OC']) {
      const operativo = await registrarElegible(tipo);
      expect(operativo.tipoCodigo).toBe(tipo);
      ids.push(operativo.identificador);
    }
    expect(ids).toEqual([
      'OC-001-11-JUN-2031',
      'OC-002-11-JUN-2031',
      'IC-001-11-JUN-2031',
      'OC-003-11-JUN-2031',
    ]);

    // La vista previa refleja el contador sin consumirlo.
    const vista = await request(servidor())
      .get(`${API}/operativos/proximo-identificador`)
      .query({ fecha: FECHA, formulario: ELEGIBLE, tipo: 'OC' })
      .set(como(INSTRUCCION))
      .expect(200);
    expect(vista.body.identificador).toBe('OC-004-11-JUN-2031');
  });

  it('cada fecha vuelve a 001 para cada tipo', async () => {
    expect((await registrarElegible('IC', FECHA_SIGUIENTE)).identificador).toBe(
      'IC-001-12-JUN-2031',
    );
    expect((await registrarElegible('OC', FECHA_SIGUIENTE)).identificador).toBe(
      'OC-001-12-JUN-2031',
    );
  });

  it('el formulario de prefijo fijo no comparte numeración y sigue igual que antes', async () => {
    const primero = (await registrar(FIJO).expect(201))
      .body as OperativoRespuesta;
    expect(primero.identificador).toBe('OCFIDOP-001-11-JUN-2031');
    expect(primero.tipoCodigo).toBeNull();

    // Como siempre: borrar el ÚLTIMO de un formulario de prefijo fijo libera su número.
    await retirar(primero, OPERATIVOS);
    const otraVez = (await registrar(FIJO).expect(201))
      .body as OperativoRespuesta;
    expect(otraVez.identificador).toBe('OCFIDOP-001-11-JUN-2031');

    // Y en él no se elige tipo.
    const conTipo = await registrar(FIJO, { tipoCodigo: 'OC' }).expect(400);
    expect(conTipo.body.mensaje).toContain('prefijo fijo');
  });

  it('en el formulario de tipo elegible el tipo es obligatorio y debe estar activo', async () => {
    const sinTipo = await registrar(ELEGIBLE).expect(400);
    expect(sinTipo.body.mensaje).toContain('Elija el tipo de operativo');

    await registrar(ELEGIBLE, { tipoCodigo: 'XX' }).expect(400);
    await registrar(ELEGIBLE, { tipoCodigo: 'oc' }).expect(400);
  });

  it('dos (y cinco) registros simultáneos no duplican el Id', async () => {
    const respuestas = await Promise.all(
      Array.from({ length: 5 }, () =>
        registrar(ELEGIBLE, { tipoCodigo: 'IC' }),
      ),
    );
    respuestas.forEach((respuesta) => expect(respuesta.status).toBe(201));
    const ids = respuestas
      .map((respuesta) => (respuesta.body as OperativoRespuesta).identificador)
      .sort();

    expect(new Set(ids).size).toBe(5);
    // Ya había IC-001: los cinco simultáneos toman del 002 al 006, sin huecos ni repetidos.
    expect(ids).toEqual([
      'IC-002-11-JUN-2031',
      'IC-003-11-JUN-2031',
      'IC-004-11-JUN-2031',
      'IC-005-11-JUN-2031',
      'IC-006-11-JUN-2031',
    ]);
  });

  it('un número eliminado no se reutiliza', async () => {
    const ultimo = await registrarElegible('OC');
    expect(ultimo.identificador).toBe('OC-004-11-JUN-2031');

    const baja = await retirar(ultimo, INSTRUCCION);
    expect(baja.body.eliminado).toBe(true);

    expect((await registrarElegible('OC')).identificador).toBe(
      'OC-005-11-JUN-2031',
    );
  });

  it('editar no cambia el tipo ni el Id, y el intento explícito responde 400', async () => {
    const operativo = await registrarElegible('IC', FECHA_SIGUIENTE);
    const c = catalogo[ELEGIBLE];

    const intento = await request(servidor())
      .patch(`${API}/operativos/${operativo.id}`)
      .set(como(INSTRUCCION))
      .send({ version: operativo.version, tipoCodigo: 'OC' })
      .expect(400);
    expect(JSON.stringify(intento.body)).toContain(
      'El tipo y el Id Operativo no cambian al editar',
    );
    await request(servidor())
      .patch(`${API}/operativos/${operativo.id}`)
      .set(como(INSTRUCCION))
      .send({ version: operativo.version, identificador: 'OC-999-12-JUN-2031' })
      .expect(400);

    // Cambiar las instituciones (AMC → AMC + PPNN) no recalcula nada.
    const editado = await request(servidor())
      .patch(`${API}/operativos/${operativo.id}`)
      .set(como(INSTRUCCION))
      .send({ version: operativo.version, institucionesIds: [c.amc, c.ppnn] })
      .expect(200);
    expect(editado.body.identificador).toBe(operativo.identificador);
    expect(editado.body.tipoCodigo).toBe('IC');
  });

  it('los operativos anteriores conservan su Id y el contador sigue desde el máximo', async () => {
    // Un operativo emitido antes de existir el contador (como los que relleno la migración).
    const cuadro = await prisma.cuadroDiario.create({
      data: {
        fecha: new Date(`${FECHA_HEREDADA}T00:00:00.000Z`),
        ordenTrabajo: `${PREFIJO}-OT`,
        nroSemana: 24,
        anioSemana: 2031,
      },
    });
    const c = catalogo[ELEGIBLE];
    await prisma.operativo.create({
      data: {
        cuadroId: cuadro.id,
        formularioId: c.id,
        identificador: 'OC-007-13-JUN-2031',
        secuencial: 7,
        prefijoUsado: 'OC',
        tipoCodigo: 'OC',
        horaInicio: '06:00',
        horaFin: '07:00',
        duracionHoras: 1,
        puntoEncuentroId: c.punto,
        tipoControlId: c.tipo,
        creadoPorRol: RolDepartamental.DMIT_INSTRUCTOR,
        creadoPor: 3,
        modificadoPorRol: RolDepartamental.DMIT_INSTRUCTOR,
        modificadoPor: 3,
      },
    });

    expect((await registrarElegible('OC', FECHA_HEREDADA)).identificador).toBe(
      'OC-008-13-JUN-2031',
    );
    expect(
      await prisma.operativo.count({
        where: { identificador: 'OC-007-13-JUN-2031' },
      }),
    ).toBe(1);
  });

  it('la configuración del Id es solo de Administración', async () => {
    const cuerpo = {
      modo: 'TIPO_ELEGIBLE',
      tipos: [
        {
          codigo: 'OC',
          nombre: 'Operativo de Control',
          orden: 1,
          activo: true,
        },
        {
          codigo: 'IC',
          nombre: 'Intervención de Control',
          orden: 2,
          activo: true,
        },
      ],
      regla: {
        criterio: 'INSTITUCIONES_EXACTAS',
        institucionIds: [catalogo[ELEGIBLE].amc],
        tipoSiCumple: 'IC',
        tipoEnOtroCaso: 'OC',
      },
    };

    await request(servidor())
      .put(`${API}/administracion/formularios/${ELEGIBLE}/id-operativo`)
      .set(como(INSTRUCCION))
      .send(cuerpo)
      .expect(403);

    const guardado = await request(servidor())
      .put(`${API}/administracion/formularios/${ELEGIBLE}/id-operativo`)
      .set(como(ADMINISTRADOR))
      .send(cuerpo)
      .expect(200);
    expect(guardado.body.idOperativo).toEqual(
      expect.objectContaining({
        modo: 'TIPO_ELEGIBLE',
        regla: expect.objectContaining({ tipoSiCumple: 'IC' }),
      }),
    );

    // El registro recibe la configuración con sus catálogos.
    const catalogos = await request(servidor())
      .get(`${API}/formularios/${ELEGIBLE}/catalogos`)
      .set(como(INSTRUCCION))
      .expect(200);
    expect(catalogos.body.idOperativo.modo).toBe('TIPO_ELEGIBLE');
    expect(
      catalogos.body.idOperativo.tipos.map(
        (tipo: { codigo: string }) => tipo.codigo,
      ),
    ).toEqual(['OC', 'IC']);
  });
});
