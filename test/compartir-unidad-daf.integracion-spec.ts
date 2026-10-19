/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Transporte DAF · compartir unidad
 * Archivo: compartir-unidad-daf.integracion-spec.ts
 * Responsabilidad: Verificar de punta a punta que la DAF comparte una unidad y que quitar al
 *                  anfitrión libera a su invitado.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-10-19
 *
 * Con la aplicación entera y la base de pruebas: dos operativos «solo dejar» del mismo punto y
 * hora; el primero se asigna por la API, el segundo comparte su unidad, la política deja de verlo
 * como un choque y quitar al primero suelta al segundo. Las ventanas de carga se apagan mientras
 * corre y se reponen enteras al terminar; los datos llevan prefijo y se borran.
 */

import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import {
  AccesoFormulario,
  AreaPersonal,
  PoliticaVehiculo,
  RolDepartamental,
  TipoContrato,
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

const DAF = '4';
const API = '/api/v1';
const PREFIJO = 'PRUEBA_CMPD';
const PLACA = 'PCD';
/** Un miércoles lejano: no choca con datos reales ni con «hoy». */
const DIA = '2031-04-16';

describe('Compartir unidad · la DAF · integración', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let ventanasIniciales: VentanaCarga[] = [];
  let formularioId = 0;
  let zonaId = 0;
  let puntoId = 0;
  let cuadroId = 0;
  let vehiculoId = 0;
  let conductorId = 0;
  let anfitrionId = 0;
  let invitadoId = 0;
  let secuencial = 0;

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
    await limpiar();
    ventanasIniciales = await prisma.ventanaCarga.findMany();
    await prisma.ventanaCarga.updateMany({ data: { activo: false } });

    zonaId = (await prisma.zonal.findFirstOrThrow({ where: { activo: true } }))
      .id;
    formularioId = (
      await prisma.formulario.create({
        data: {
          numero: 2,
          codigo: `${PREFIJO}_PMO`,
          nombre: 'FORMULARIO COMPARTIR DAF',
          colorFondo: '#EEEEEE',
          colorAcento: '#000000',
          colorNombre: 'gris',
          rolDueno: RolDepartamental.DMIP_OPERATIVOS,
          politicaVehiculo: PoliticaVehiculo.CONDICIONAL,
          orden: 2,
          prefijos: { create: [{ prefijo: 'CMD', esPredeterminado: true }] },
          areas: { create: [{ area: AreaPersonal.GENERAL }] },
          roles: {
            create: [
              {
                rol: RolDepartamental.DMIP_OPERATIVOS,
                acceso: AccesoFormulario.ESCRITURA,
              },
            ],
          },
        },
      })
    ).id;
    await prisma.zonalFormulario.create({
      data: { formularioId, zonaId, nombre: 'Zonal de prueba', orden: 1 },
    });
    puntoId = (
      await prisma.puntoEncuentro.create({
        data: { formularioId, zonalId: zonaId, nombre: `${PREFIJO} Plaza` },
      })
    ).id;
    cuadroId = (
      await prisma.cuadroDiario.create({
        data: {
          fecha: new Date(`${DIA}T00:00:00.000Z`),
          ordenTrabajo: `${PREFIJO}-OT-001`,
          nroSemana: 16,
          anioSemana: 2031,
        },
      })
    ).id;
    vehiculoId = (
      await prisma.vehiculo.create({
        data: {
          placa: `${PLACA}-0001`,
          descripcion: `${PREFIJO} camioneta`,
          asientos: 8,
        },
      })
    ).id;
    conductorId = (
      await prisma.conductor.create({
        data: {
          cedula: '8888880801',
          nombreCompleto: `${PREFIJO} CONDUCTOR`,
          licenciaTipo: 'E',
          vehiculoHabitualId: vehiculoId,
        },
      })
    ).id;

    anfitrionId = await crearOperativo('8888880811');
    invitadoId = await crearOperativo('8888880812');
  });

  afterAll(async () => {
    await limpiar();
    for (const original of ventanasIniciales) {
      await prisma.ventanaCarga.update({
        where: { rol: original.rol },
        data: {
          tipo: original.tipo,
          diaApertura: original.diaApertura,
          horaApertura: original.horaApertura,
          diaCierre: original.diaCierre,
          horaCierre: original.horaCierre,
          mensajeCierre: original.mensajeCierre,
          activo: original.activo,
        },
      });
    }
    await app.close();
  });

  /** Los tramos sujetan conductor y vehículo (Restrict): se borran antes que ellos. */
  const limpiar = async (): Promise<void> => {
    await prisma.tramoTransporte.deleteMany({
      where: { fecha: new Date(`${DIA}T00:00:00.000Z`) },
    });
    await prisma.cuadroDiario.deleteMany({
      where: { ordenTrabajo: { startsWith: PREFIJO } },
    });
    await prisma.conductor.deleteMany({
      where: { nombreCompleto: { startsWith: PREFIJO } },
    });
    await prisma.vehiculo.deleteMany({
      where: { descripcion: { startsWith: PREFIJO } },
    });
    await prisma.formulario.deleteMany({
      where: { codigo: { startsWith: PREFIJO } },
    });
    await prisma.funcionario.deleteMany({
      where: { apellidos: { startsWith: PREFIJO } },
    });
  };

  /** Un operativo «solo dejar» de 08:00 a 12:00 en el punto, con una persona propia. */
  const crearOperativo = async (cedula: string): Promise<number> => {
    secuencial += 1;
    const funcionario = await prisma.funcionario.create({
      data: {
        cedula,
        apellidos: `${PREFIJO}_PERSONA`,
        nombres: String(secuencial),
        area: AreaPersonal.GENERAL,
        tipoContrato: TipoContrato.NOMBRAMIENTO,
        direccion: RolDepartamental.DMIP_OPERATIVOS,
      },
    });
    const operativo = await prisma.operativo.create({
      data: {
        cuadroId,
        formularioId,
        identificador: `${PREFIJO}-${String(secuencial).padStart(3, '0')}`,
        secuencial,
        horaInicio: '08:00',
        horaFin: '12:00',
        esNocturno: false,
        cruzaMedianoche: false,
        duracionHoras: 4,
        puntoEncuentroId: puntoId,
        tipoLibre: 'Tipo de prueba',
        tipoTransporte: TipoTransporte.SOLO_INICIO,
        creadoPorRol: RolDepartamental.DMIP_OPERATIVOS,
        creadoPor: 1,
        modificadoPorRol: RolDepartamental.DMIP_OPERATIVOS,
        modificadoPor: 1,
        zonales: { create: [{ zonalId: zonaId, orden: 1 }] },
        personal: {
          create: [
            {
              funcionarioId: funcionario.id,
              asignadoPorRol: RolDepartamental.DMIP_OPERATIVOS,
              horaInicio: '08:00',
              horaFin: '12:00',
            },
          ],
        },
      },
    });
    return operativo.id;
  };

  const servidor = (): Server => app.getHttpServer() as Server;
  const tramosDe = (operativoId: number) =>
    prisma.tramoTransporte.findMany({ where: { operativoId } });

  it('el anfitrión se asigna y el invitado, por su cuenta, chocaría con él (SOLAPAMIENTO)', async () => {
    await request(servidor())
      .post(`${API}/transporte/tramos/asignar`)
      .set(como(DAF))
      .send({
        fecha: DIA,
        operativoIds: [anfitrionId],
        conductorId,
        vehiculoId,
      })
      .expect(200);

    const respuesta = await request(servidor())
      .post(`${API}/transporte/tramos/asignar`)
      .set(como(DAF))
      .send({ fecha: DIA, operativoIds: [invitadoId], conductorId, vehiculoId })
      .expect(409);
    expect((respuesta.body as { mensaje: string }).mensaje).toContain(
      'Se pisa',
    );
  });

  it('compartibles ofrece al anfitrión, compatible y con sus asientos libres', async () => {
    const respuesta = await request(servidor())
      .get(`${API}/transporte/tramos/${invitadoId}/compartibles`)
      .set(como(DAF))
      .expect(200);
    const cuerpo = respuesta.body as {
      anfitriones: {
        operativoId: number;
        compatible: boolean;
        asientosLibres: number;
      }[];
    };
    expect(cuerpo.anfitriones).toEqual([
      expect.objectContaining({
        operativoId: anfitrionId,
        compatible: true,
        asientosLibres: 7,
      }),
    ]);
  });

  it('compartir: el invitado viaja con el conductor y la placa del anfitrión', async () => {
    await request(servidor())
      .post(`${API}/transporte/tramos/compartir`)
      .set(como(DAF))
      .send({ operativoId: invitadoId, anfitrionOperativoId: anfitrionId })
      .expect(200);

    const [anfitrion] = await tramosDe(anfitrionId);
    const [invitado] = await tramosDe(invitadoId);
    expect(invitado).toMatchObject({
      conductorId,
      vehiculoId,
      compartidoConTramoId: anfitrion.id,
    });
    const operativo = await prisma.operativo.findUniqueOrThrow({
      where: { id: invitadoId },
    });
    expect(operativo.estadoTransporte).toBe('ASIGNADO');
  });

  it('quitar al anfitrión suelta al invitado y lo avisa', async () => {
    const [anfitrion] = await tramosDe(anfitrionId);

    const respuesta = await request(servidor())
      .delete(`${API}/transporte/tramos/${anfitrion.id}/asignacion`)
      .set(como(DAF))
      .expect(200);

    expect(
      (respuesta.body as { liberados: { operativoId: number }[] }).liberados,
    ).toEqual([expect.objectContaining({ operativoId: invitadoId })]);
    const [invitado] = await tramosDe(invitadoId);
    expect(invitado).toMatchObject({
      conductorId: null,
      vehiculoId: null,
      compartidoConTramoId: null,
    });
    const operativo = await prisma.operativo.findUniqueOrThrow({
      where: { id: invitadoId },
    });
    expect(operativo.estadoTransporte).toBe('PENDIENTE');
  });
});
