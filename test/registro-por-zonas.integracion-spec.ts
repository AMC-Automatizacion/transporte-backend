/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Registro por zonas del formulario 8 (2026-10-28)
 * Archivo: registro-por-zonas.integracion-spec.ts
 *
 * Contra la base de pruebas: una persona, varias zonas con su cantidad, un transporte común.
 *   · 13 y 1 dan 14 identificadores correlativos en el mismo registro, cada uno con su zona.
 *   · Dos registros simultáneos no duplican números (candado de la serie).
 *   · La DAF ve el registro como UNA solicitud.
 *   · El back rechaza dos personas.
 *
 * Datos propios con el prefijo PRUEBA_ZONAS y el formulario número 4. Se borran antes y después.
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
import { cargarJornadas, JORNADAS } from './jornadas-de-prueba';

const PREFIJO = 'PRUEBA_ZONAS';
const API = '/api/v1';
const INSPECCIONES = '2';
const DAF = '4';
// Miércoles: la jornada L-V de las personas de prueba lo admite.
const FECHA = '2026-11-04';

interface Identificador {
  identificador: string;
  secuencial: number;
  grupoRegistro: string;
  zonales: { id: number }[];
  puntoEncuentro: { id: number } | null;
  tipoTransporte: string;
}

describe('Registro por zonas del formulario 8 · integración', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let ventanasIniciales: VentanaCarga[] = [];
  let formularioId = 0;
  let zonaDelicia = 0;
  let zonaCalderon = 0;
  let puntoDelicia = 0;
  let puntoCalderon = 0;
  let tipoControl = 0;
  let institucion = 0;
  const inspectores: number[] = [];

  const servidor = (): Server => app.getHttpServer() as Server;

  const limpiar = async (): Promise<void> => {
    await prisma.registroOperativo.deleteMany({
      where: { formulario: { codigo: { startsWith: PREFIJO } } },
    });
    await prisma.operativo.deleteMany({
      where: { formulario: { codigo: { startsWith: PREFIJO } } },
    });
    await prisma.cuadroDiario.deleteMany({
      where: {
        fecha: new Date(`${FECHA}T00:00:00.000Z`),
        operativos: { none: {} },
      },
    });
    await prisma.formulario.deleteMany({
      where: { codigo: { startsWith: PREFIJO } },
    });
    await prisma.funcionario.deleteMany({
      where: { apellidos: { startsWith: PREFIJO } },
    });
  };

  const registrarPorZonas = (cuerpo: Record<string, unknown>) =>
    request(servidor())
      .post(`${API}/operativos/por-zonas`)
      .set(como(INSPECCIONES))
      .send(cuerpo);

  const cuerpo = (funcionarioId: number, delicia = 13, calderon = 1) => ({
    cuadroFecha: FECHA,
    formularioCodigo: `${PREFIJO}_INSP`,
    personal: [{ funcionarioId, horaInicio: '08:00', horaFin: '16:00' }],
    tipoTransporte: TipoTransporte.COMPLETO,
    zonas: [
      {
        zonalId: zonaDelicia,
        puntoId: puntoDelicia,
        cantidad: delicia,
        institucionIds: [institucion],
        tipoControlIds: [tipoControl],
      },
      {
        zonalId: zonaCalderon,
        puntoId: puntoCalderon,
        cantidad: calderon,
        institucionIds: [institucion],
        tipoControlIds: [tipoControl],
      },
    ],
  });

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

    ventanasIniciales = await prisma.ventanaCarga.findMany();
    await prisma.ventanaCarga.updateMany({ data: { activo: false } });

    const zonas = await prisma.zonal.findMany({
      where: { activo: true },
      orderBy: { orden: 'asc' },
      take: 2,
    });
    [zonaDelicia, zonaCalderon] = zonas.map((zona) => zona.id);

    const formulario = await prisma.formulario.create({
      data: {
        numero: 4,
        codigo: `${PREFIJO}_INSP`,
        nombre: 'INSPECCIONES POR ZONAS (PRUEBA)',
        colorFondo: '#EEEEEE',
        colorAcento: '#000000',
        colorNombre: 'gris',
        rolDueno: RolDepartamental.DMIP_INSPECCIONES,
        politicaVehiculo: PoliticaVehiculo.CONDICIONAL,
        tipoControlMultiple: true,
        variosPorPersona: true,
        cantidadPorPersona: true,
        maxPersonas: 1,
        elegirUnaArea: true,
        cantidadPorZona: true,
        tipoTransporteDefecto: TipoTransporte.COMPLETO,
        orden: 4,
        roles: {
          create: [
            {
              rol: RolDepartamental.DMIP_INSPECCIONES,
              acceso: AccesoFormulario.ESCRITURA,
            },
          ],
        },
        areas: {
          create: [
            { area: AreaPersonal.GENERAL, esCompartida: false },
            { area: AreaPersonal.TECNICO, esCompartida: false },
          ],
        },
        prefijos: {
          create: [
            {
              prefijo: 'IG',
              areaAplica: AreaPersonal.GENERAL,
              esAdicional: false,
            },
            {
              prefijo: 'IT',
              areaAplica: AreaPersonal.TECNICO,
              esAdicional: false,
            },
          ],
        },
        zonales: {
          create: zonas.map((zona, indice) => ({
            zonaId: zona.id,
            nombre: `${PREFIJO} ${zona.nombre}`,
            orden: indice + 1,
          })),
        },
      },
    });
    formularioId = formulario.id;

    const crearPunto = async (zonalId: number, nombre: string) =>
      (
        await prisma.puntoEncuentro.create({
          data: { formularioId, zonalId, nombre: `${PREFIJO} ${nombre}` },
        })
      ).id;
    puntoDelicia = await crearPunto(zonaDelicia, 'AMC LA DELICIA');
    puntoCalderon = await crearPunto(zonaCalderon, 'AMC CALDERON');
    tipoControl = (
      await prisma.tipoControl.create({
        data: { formularioId, nombre: `${PREFIJO} CCF / ITCC` },
      })
    ).id;
    institucion = (
      await prisma.institucion.create({
        data: { formularioId, sigla: 'AMC', nombre: `${PREFIJO} AMC` },
      })
    ).id;

    for (const [indice, sufijo] of ['NICOLE', 'BRYAN', 'ALEX'].entries()) {
      const funcionario = await prisma.funcionario.create({
        data: {
          cedula: `98${String(indice).padStart(8, '0')}`,
          apellidos: `${PREFIJO}_${sufijo}`,
          nombres: 'INSPECTOR',
          area: AreaPersonal.GENERAL,
          jornadaLaboralId: JORNADAS.lv,
          direccion: RolDepartamental.DMIP_INSPECCIONES,
          // NICOLE tiene su zonal en el Maestro; las demás, no.
          zonalId: indice === 0 ? zonaDelicia : null,
        },
      });
      inspectores.push(funcionario.id);
    }
  });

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

  it('13 y 1 generan 14 identificadores correlativos en el mismo registro, cada uno con su zona y el mismo transporte', async () => {
    const respuesta = await registrarPorZonas(cuerpo(inspectores[0])).expect(
      201,
    );
    const creados = respuesta.body as Identificador[];

    expect(creados).toHaveLength(14);
    const secuenciales = creados.map((op) => op.secuencial);
    expect(secuenciales).toEqual(
      Array.from({ length: 14 }, (_, i) => secuenciales[0] + i),
    );
    expect(new Set(creados.map((op) => op.grupoRegistro)).size).toBe(1);
    expect(creados.every((op) => op.identificador.startsWith('IG-'))).toBe(
      true,
    );
    expect(new Set(creados.map((op) => op.tipoTransporte))).toEqual(
      new Set([TipoTransporte.COMPLETO]),
    );
    expect(
      creados.slice(0, 13).every((op) => op.zonales[0].id === zonaDelicia),
    ).toBe(true);
    expect(creados[13].zonales[0].id).toBe(zonaCalderon);
    expect(creados[13].puntoEncuentro?.id).toBe(puntoCalderon);

    // La zona principal es la del Maestro de NICOLE.
    const principal = await prisma.registroOperativo.findUniqueOrThrow({
      where: { grupoRegistro: creados[0].grupoRegistro },
    });
    expect(principal).toMatchObject({
      zonaId: zonaDelicia,
      puntoId: puntoDelicia,
    });
  });

  it('la DAF ve el registro como UNA solicitud, con las demás zonas en «También atiende»', async () => {
    const respuesta = await request(servidor())
      .get(`${API}/transporte/jornada-daf/${FECHA}`)
      .set(como(DAF))
      .expect(200);
    const delRegistro = (
      respuesta.body as {
        operativos: {
          registro: {
            identificadores: string[];
            tambienAtiende: { zonal: string }[];
          } | null;
        }[];
      }
    ).operativos.filter((op) => op.registro?.identificadores.length === 14);

    expect(delRegistro).toHaveLength(1);
    expect(delRegistro[0].registro?.tambienAtiende).toHaveLength(1);
  });

  it('dos registros simultáneos no duplican números', async () => {
    const [uno, otro] = await Promise.all([
      registrarPorZonas(cuerpo(inspectores[1], 5, 2)),
      registrarPorZonas(cuerpo(inspectores[2], 4, 3)),
    ]);
    expect(uno.status).toBe(201);
    expect(otro.status).toBe(201);

    const todos = await prisma.operativo.findMany({
      where: { formularioId },
      select: { secuencial: true, identificador: true },
    });
    const secuenciales = todos.map((op) => op.secuencial).sort((a, b) => a - b);
    expect(new Set(secuenciales).size).toBe(secuenciales.length);
    // Sin saltos: 14 + 7 + 7 números seguidos.
    expect(secuenciales).toEqual(
      Array.from({ length: 28 }, (_, i) => secuenciales[0] + i),
    );
  });

  it('rechaza dos personas con 400', async () => {
    const respuesta = await registrarPorZonas({
      ...cuerpo(inspectores[0]),
      personal: [
        {
          funcionarioId: inspectores[1],
          horaInicio: '18:00',
          horaFin: '20:00',
        },
        {
          funcionarioId: inspectores[2],
          horaInicio: '18:00',
          horaFin: '20:00',
        },
      ],
    }).expect(400);

    expect(JSON.stringify(respuesta.body)).toContain(
      'admite una sola persona por operativo',
    );
  });
});
