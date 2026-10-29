/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Aporte de personal a la patrulla con «Guardar cambios» (2026-10-29)
 * Archivo: aporte-patrulla-lote.integracion-spec.ts
 *
 * Contra la base de pruebas: el DMIT guarda el personal de una patrulla (Form 5/6) en UNA llamada
 * a `PUT /operativos/:id/personal/lote`.
 *   · Dos personas nuevas crean dos códigos de Instrucción, numerados por su prefijo, en el mismo
 *     registro; quitar a una retira su código.
 *   · Un rechazo de una persona deja el registro intacto y la nombra en `detalles.funcionarioId`.
 *
 * Datos propios con el prefijo PRUEBA_APORTE_PAT y el formulario número 4. Se borran antes y
 * después.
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

const PREFIJO = 'PRUEBA_APORTE_PAT';
const API = '/api/v1';
const INSPECCIONES = '2';
const INSTRUCCION = '3';
// Miércoles: la jornada L-V de las personas de prueba lo admite.
const FECHA = '2026-11-11';

interface Codigo {
  id: number;
  identificador: string;
  grupoRegistro: string;
  identificadoresDelRegistro?: string[];
}

describe('Aporte de personal a la patrulla por lote · integración', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let ventanasIniciales: VentanaCarga[] = [];
  let formularioId = 0;
  let zona = 0;
  let punto = 0;
  let tipoControl = 0;
  let institucion = 0;
  let inspector = 0;
  let otroGeneral = 0;
  const instructores: number[] = [];
  let cabeza: Codigo;

  const servidor = (): Server => app.getHttpServer() as Server;

  const limpiar = async (): Promise<void> => {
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

  const turno = (funcionarioId: number) => ({
    funcionarioId,
    horaInicio: '08:00',
    horaFin: '12:00',
  });

  const guardar = (personal: ReturnType<typeof turno>[]) =>
    request(servidor())
      .put(`${API}/operativos/${cabeza.id}/personal/lote`)
      .set(como(INSTRUCCION))
      .send({ personal });

  const codigosDelRegistro = () =>
    prisma.operativo.findMany({
      where: { grupoRegistro: cabeza.grupoRegistro, activo: true },
      select: {
        identificador: true,
        creadoPorRol: true,
        personal: { select: { funcionarioId: true } },
      },
      orderBy: { identificador: 'asc' },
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

    const laZona = await prisma.zonal.findFirstOrThrow({
      where: { activo: true },
      orderBy: { orden: 'asc' },
    });
    zona = laZona.id;

    // El Form 6 del negocio: Inspecciones registra; el DMIT aporta Instrucción.
    const formulario = await prisma.formulario.create({
      data: {
        numero: 4,
        codigo: `${PREFIJO}_REAC`,
        nombre: 'PATRULLA DE PRUEBA POR LOTE',
        colorFondo: '#EEEEEE',
        colorAcento: '#000000',
        colorNombre: 'gris',
        rolDueno: RolDepartamental.DMIP_INSPECCIONES,
        politicaVehiculo: PoliticaVehiculo.CONDICIONAL,
        esPatrulla: true,
        variosPorPersona: true,
        cantidadPorPersona: false,
        tipoTransporteDefecto: TipoTransporte.COMPLETO,
        orden: 4,
        roles: {
          create: [
            {
              rol: RolDepartamental.DMIP_INSPECCIONES,
              acceso: AccesoFormulario.ESCRITURA,
            },
            {
              rol: RolDepartamental.DMIT_INSTRUCTOR,
              acceso: AccesoFormulario.APORTA,
              cupo: 1,
            },
          ],
        },
        areas: {
          create: [
            { area: AreaPersonal.GENERAL, esCompartida: false },
            { area: AreaPersonal.INSTRUCCION, esCompartida: true },
          ],
        },
        prefijos: {
          create: [
            {
              prefijo: 'IGPL',
              areaAplica: AreaPersonal.GENERAL,
              esAdicional: false,
              esPredeterminado: true,
            },
            {
              prefijo: 'INPL',
              areaAplica: AreaPersonal.INSTRUCCION,
              esAdicional: false,
            },
          ],
        },
        zonales: {
          create: [
            { zonaId: zona, nombre: `${PREFIJO} ${laZona.nombre}`, orden: 1 },
          ],
        },
      },
    });
    formularioId = formulario.id;

    punto = (
      await prisma.puntoEncuentro.create({
        data: { formularioId, zonalId: zona, nombre: `${PREFIJO} PUNTO` },
      })
    ).id;
    tipoControl = (
      await prisma.tipoControl.create({
        data: { formularioId, nombre: `${PREFIJO} ALERTAS` },
      })
    ).id;
    institucion = (
      await prisma.institucion.create({
        data: { formularioId, sigla: 'AMC', nombre: `${PREFIJO} AMC` },
      })
    ).id;

    const persona = async (
      sufijo: string,
      indice: number,
      area: AreaPersonal,
      direccion: RolDepartamental,
    ) =>
      (
        await prisma.funcionario.create({
          data: {
            cedula: `97${String(indice).padStart(8, '0')}`,
            apellidos: `${PREFIJO}_${sufijo}`,
            nombres: 'PRUEBA',
            area,
            jornadaLaboralId: JORNADAS.lv,
            direccion,
          },
        })
      ).id;
    inspector = await persona(
      'INSPECTOR',
      0,
      AreaPersonal.GENERAL,
      RolDepartamental.DMIP_INSPECCIONES,
    );
    otroGeneral = await persona(
      'GENERAL',
      1,
      AreaPersonal.GENERAL,
      RolDepartamental.DMIP_INSPECCIONES,
    );
    for (const indice of [2, 3, 4]) {
      instructores.push(
        await persona(
          `INSTRUCTOR_${indice}`,
          indice,
          AreaPersonal.INSTRUCCION,
          RolDepartamental.DMIT_INSTRUCTOR,
        ),
      );
    }

    // Inspecciones registra la patrulla con su inspector: el primer código del registro.
    const registro = await request(servidor())
      .post(`${API}/operativos`)
      .set(como(INSPECCIONES))
      .send({
        cuadroFecha: FECHA,
        formularioCodigo: `${PREFIJO}_REAC`,
        zonalesIds: [zona],
        puntoEncuentroId: punto,
        tipoControlId: tipoControl,
        institucionesIds: [institucion],
        personal: [turno(inspector)],
        tipoTransporte: TipoTransporte.COMPLETO,
      })
      .expect(201);
    const creados = registro.body as Codigo | Codigo[];
    cabeza = Array.isArray(creados) ? creados[0] : creados;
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

  it('dos personas nuevas crean dos códigos de Instrucción en UNA llamada; quitar una retira su código', async () => {
    const alta = await guardar([
      turno(inspector),
      turno(instructores[0]),
      turno(instructores[1]),
    ]).expect(200);

    let codigos = await codigosDelRegistro();
    expect(codigos.map((codigo) => codigo.identificador.split('-')[0])).toEqual(
      ['IGPL', 'INPL', 'INPL'],
    );
    expect(
      codigos
        .filter((codigo) => codigo.identificador.startsWith('INPL'))
        .map((codigo) => codigo.identificador.split('-')[1]),
    ).toEqual(['001', '002']);
    expect(
      codigos
        .filter((codigo) => codigo.identificador.startsWith('INPL'))
        .every(
          (codigo) => codigo.creadoPorRol === RolDepartamental.DMIT_INSTRUCTOR,
        ),
    ).toBe(true);
    expect((alta.body as Codigo).identificadoresDelRegistro).toHaveLength(3);

    await guardar([turno(inspector), turno(instructores[1])]).expect(200);

    codigos = await codigosDelRegistro();
    expect(codigos).toHaveLength(2);
    expect(codigos.flatMap((codigo) => codigo.personal)).toEqual(
      expect.arrayContaining([
        { funcionarioId: inspector },
        { funcionarioId: instructores[1] },
      ]),
    );
  });

  it('un rechazo de una persona deja el registro intacto y la nombra', async () => {
    const antes = await codigosDelRegistro();

    // Quien aporta solo pone Instrucción: el General nuevo se rechaza, y con él el lote.
    const respuesta = await guardar([
      turno(inspector),
      turno(instructores[1]),
      turno(instructores[2]),
      turno(otroGeneral),
    ]);

    expect(respuesta.status).toBeGreaterThanOrEqual(400);
    expect(JSON.stringify(respuesta.body)).toContain(
      `"funcionarioId":${otroGeneral}`,
    );
    expect(await codigosDelRegistro()).toEqual(antes);
  });
});
