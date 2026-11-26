/**
 * Microservicio: transporte
 * Módulo: Transporte (DAF)
 * Feature: Flota y garajes
 * Archivo: flota-eliminar.integracion-spec.ts
 * Responsabilidad: Verificar contra la base el borrado de conductores, vehículos y garajes sin
 *                  historial (plan `docs/PLAN-flota-acciones-eliminar.md`).
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-25
 *
 * EXIGE LA BASE LEVANTADA. Se ejecuta con `npm run test:integracion`.
 *
 *   - recién creados: el listado los trae con `eliminable: true` y `…/permanente` los borra, con la
 *     traza ELIMINAR;
 *   - con historial (un turno publicado; una guarda del vehículo en el garaje): `eliminable: false`
 *     con su motivo y 409 `FLOTA_CON_HISTORIAL`, sin borrar nada;
 *   - sin el permiso de la flota: 403.
 *
 * Los registros llevan el prefijo `PRUEBA_ELIMFLOTA` (o la placa `ZZE-…`) y se borran al terminar.
 */

import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { AccionAuditoria } from '@prisma/client';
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

const OPERATIVOS = '1';
const ADMIN_DAF = '9';
const API = '/api/v1/administracion';
const PREFIJO = 'PRUEBA_ELIMFLOTA';
const PLACAS = ['ZZE-9001', 'ZZE-9002'];

interface FilaEliminable {
  id: number;
  eliminable: boolean;
  motivoNoEliminable: string | null;
}

describe('Eliminar de la flota · integración', () => {
  let app: INestApplication;
  let prisma: PrismaService;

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
  });

  afterAll(async () => {
    await limpiar();
    await app.close();
  });

  /** Las guardas caen con el vehículo (CASCADE); el garaje va después, ya sin guardas. */
  const limpiar = async (): Promise<void> => {
    await prisma.conductor.deleteMany({
      where: { nombreCompleto: { startsWith: PREFIJO } },
    });
    await prisma.vehiculo.deleteMany({ where: { placa: { in: PLACAS } } });
    await prisma.ubicacionFlota.deleteMany({
      where: { nombre: { startsWith: PREFIJO } },
    });
  };

  const servidor = (): Server => app.getHttpServer() as Server;

  const filaDe = async (
    ruta: string,
    id: number,
  ): Promise<FilaEliminable | undefined> => {
    const respuesta = await request(servidor())
      .get(`${API}/${ruta}`)
      .query(
        ruta === 'ubicaciones-flota'
          ? { incluirInactivas: 'true' }
          : { incluirInactivos: 'true' },
      )
      .set(como(ADMIN_DAF))
      .expect(200);
    return (respuesta.body as FilaEliminable[]).find((f) => f.id === id);
  };

  it('conductor sin historial: eliminable, se borra y deja la traza ELIMINAR', async () => {
    const conductor = await prisma.conductor.create({
      data: {
        cedula: '7777777101',
        nombreCompleto: `${PREFIJO} LIMPIO`,
        licenciaTipo: 'E',
        jornadaLaboralId: JORNADAS.total,
      },
    });

    expect(await filaDe('conductores', conductor.id)).toMatchObject({
      eliminable: true,
      motivoNoEliminable: null,
    });

    await request(servidor())
      .delete(`${API}/conductores/${conductor.id}/permanente`)
      .set(como(OPERATIVOS))
      .expect(403);

    await request(servidor())
      .delete(`${API}/conductores/${conductor.id}/permanente`)
      .set(como(ADMIN_DAF))
      .expect(200);

    expect(
      await prisma.conductor.findUnique({ where: { id: conductor.id } }),
    ).toBeNull();
    const traza = await prisma.auditoria.findFirst({
      where: {
        entidad: 't_conductor',
        entidadId: conductor.id,
        accion: AccionAuditoria.ELIMINAR,
      },
    });
    expect(traza).not.toBeNull();
  });

  it('conductor con un turno publicado: no eliminable y 409 con el motivo', async () => {
    const conductor = await prisma.conductor.create({
      data: {
        cedula: '7777777102',
        nombreCompleto: `${PREFIJO} CON TURNO`,
        licenciaTipo: 'E',
        jornadaLaboralId: JORNADAS.total,
        turnosPublicados: {
          create: { fecha: new Date('2031-04-01T00:00:00.000Z'), turno: 'DIA' },
        },
      },
    });

    expect(await filaDe('conductores', conductor.id)).toMatchObject({
      eliminable: false,
      motivoNoEliminable: 'Tiene 1 turno publicado. Use «Dar de baja».',
    });

    const rechazo = await request(servidor())
      .delete(`${API}/conductores/${conductor.id}/permanente`)
      .set(como(ADMIN_DAF))
      .expect(409);
    expect(JSON.stringify(rechazo.body)).toContain('FLOTA_CON_HISTORIAL');
    expect(
      await prisma.conductor.findUnique({ where: { id: conductor.id } }),
    ).not.toBeNull();
  });

  it('vehículo y garaje: limpios se borran; con una guarda en el garaje, los dos dan 409', async () => {
    const limpio = await prisma.vehiculo.create({ data: { placa: PLACAS[0] } });
    expect(await filaDe('vehiculos', limpio.id)).toMatchObject({
      eliminable: true,
    });
    await request(servidor())
      .delete(`${API}/vehiculos/${limpio.id}/permanente`)
      .set(como(ADMIN_DAF))
      .expect(200);
    expect(
      await prisma.vehiculo.findUnique({ where: { id: limpio.id } }),
    ).toBeNull();

    const garaje = await prisma.ubicacionFlota.create({
      data: { nombre: `${PREFIJO} GARAJE`, garajeAutorizado: true },
    });
    const usado = await prisma.vehiculo.create({ data: { placa: PLACAS[1] } });
    await prisma.destinoVehiculo.create({
      data: {
        vehiculoId: usado.id,
        fecha: new Date('2031-04-01T00:00:00.000Z'),
        ubicacionId: garaje.id,
        tipo: 'GARAJE',
        registradoPor: 0,
      },
    });

    expect(await filaDe('vehiculos', usado.id)).toMatchObject({
      eliminable: false,
      motivoNoEliminable: 'Tiene 1 uso de garaje. Use «Dar de baja».',
    });
    expect(await filaDe('ubicaciones-flota', garaje.id)).toMatchObject({
      eliminable: false,
      motivoNoEliminable: 'Tiene 1 uso registrado. Use «Dar de baja».',
    });
    await request(servidor())
      .delete(`${API}/vehiculos/${usado.id}/permanente`)
      .set(como(ADMIN_DAF))
      .expect(409);
    await request(servidor())
      .delete(`${API}/ubicaciones-flota/${garaje.id}/permanente`)
      .set(como(ADMIN_DAF))
      .expect(409);

    // Sin la guarda, el garaje ya no tiene historial y se borra.
    await prisma.vehiculo.delete({ where: { id: usado.id } });
    await request(servidor())
      .delete(`${API}/ubicaciones-flota/${garaje.id}/permanente`)
      .set(como(ADMIN_DAF))
      .expect(200);
  });
});
