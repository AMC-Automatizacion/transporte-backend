/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Transporte DAF · la patrulla 5/6 es UNA solicitud (registro agrupado)
 * Archivo: registro-agrupado-patrulla.integracion-spec.ts
 * Responsabilidad: Verificar de punta a punta que la DAF ve, asigna y quita la patrulla como UN
 *                  operativo, con UN conductor y UN vehículo para todos sus códigos.
 * Fecha: 2026-11-04
 *
 * Contra la base de pruebas, con la aplicación entera:
 *   · Inspecciones registra la patrulla con un General y un Técnico (dos códigos, un registro).
 *   · En «Planificar el día» es UNA solicitud con sus dos identificadores y 2 personas.
 *   · Una asignación deja a los dos códigos con el mismo conductor y la misma placa.
 *   · La hoja de ruta la muestra en UNA fila con «Personal 2», y un operativo suelto en otra.
 *   · El DMIT aporta Instrucción después de asignar: su código hereda conductor y placa, y la hoja
 *     de ruta dice «Personal 3».
 *   · Quitar la asignación libera a los tres códigos.
 *   · Con un vehículo de 2 asientos, las 3 personas no caben: 409.
 *
 * Datos propios con el prefijo PRUEBA_RAP y los formularios 5 y 1. Se borran antes y después.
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

const PREFIJO = 'PRUEBA_RAP';
const API = '/api/v1';
const INSPECCIONES = '2';
const INSTRUCCION = '3';
const DAF = '4';
/** Un miércoles lejano: no choca con datos reales ni con «hoy». */
const FECHA = '2031-05-14';
const DIA = new Date(`${FECHA}T00:00:00.000Z`);

interface Codigo {
  id: number;
  identificador: string;
  grupoRegistro: string;
}

interface FilaRuta {
  identificador: string | null;
  tipo: string;
  horaInicio: string;
  horaFin: string;
  personal: number;
  unidad: string | null;
}

describe('Registro agrupado · la patrulla es UNA solicitud para la DAF · integración', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let ventanasIniciales: VentanaCarga[] = [];
  let zona = 0;
  let punto = 0;
  let tipoControl = 0;
  let institucion = 0;
  let general = 0;
  let tecnico = 0;
  let instructor = 0;
  let conductor = 0;
  let vehiculo = 0;
  let vehiculoChico = 0;
  let suelto = 0;
  let codigos: Codigo[] = [];

  const servidor = (): Server => app.getHttpServer() as Server;

  /** Los tramos sujetan conductor y vehículo (Restrict): se borran antes que ellos. */
  const limpiar = async (): Promise<void> => {
    await prisma.tramoTransporte.deleteMany({ where: { fecha: DIA } });
    await prisma.operativo.deleteMany({
      where: { formulario: { codigo: { startsWith: PREFIJO } } },
    });
    await prisma.cuadroDiario.deleteMany({ where: { fecha: DIA } });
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

  const turno = (funcionarioId: number) => ({
    funcionarioId,
    horaInicio: '08:00',
    horaFin: '16:30',
  });

  const delRegistro = () =>
    prisma.operativo.findMany({
      where: { grupoRegistro: codigos[0].grupoRegistro, activo: true },
      select: {
        identificador: true,
        conductorId: true,
        vehiculoId: true,
        estadoTransporte: true,
      },
      orderBy: { identificador: 'asc' },
    });

  const hojaDeRuta = async (): Promise<FilaRuta[]> =>
    (
      (
        await request(servidor())
          .get(
            `${API}/transporte/movilizacion/${FECHA}/vehiculo/${vehiculo}/json`,
          )
          .set(como(DAF))
          .expect(200)
      ).body as { tramos: FilaRuta[] }
    ).tramos;

  const asignar = (operativoIds: number[], vehiculoId = vehiculo) =>
    request(servidor())
      .post(`${API}/transporte/tramos/asignar`)
      .set(como(DAF))
      .send({ fecha: FECHA, operativoIds, conductorId: conductor, vehiculoId });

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

    // La patrulla del 5: Inspecciones registra General y Técnico; el DMIT aporta Instrucción.
    const patrulla = await prisma.formulario.create({
      data: {
        numero: 5,
        codigo: `${PREFIJO}_PATRULLA`,
        nombre: 'PATRULLA AGRUPADA DE PRUEBA',
        colorFondo: '#EEEEEE',
        colorAcento: '#000000',
        colorNombre: 'gris',
        rolDueno: RolDepartamental.DMIP_INSPECCIONES,
        politicaVehiculo: PoliticaVehiculo.CONDICIONAL,
        esPatrulla: true,
        variosPorPersona: true,
        cantidadPorPersona: false,
        tipoTransporteDefecto: TipoTransporte.COMPLETO,
        orden: 5,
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
            { area: AreaPersonal.TECNICO, esCompartida: false },
            { area: AreaPersonal.INSTRUCCION, esCompartida: true },
          ],
        },
        prefijos: {
          create: [
            {
              prefijo: 'IGRAP',
              areaAplica: AreaPersonal.GENERAL,
              esAdicional: false,
              esPredeterminado: true,
            },
            {
              prefijo: 'ITRAP',
              areaAplica: AreaPersonal.TECNICO,
              esAdicional: false,
            },
            {
              prefijo: 'INRAP',
              areaAplica: AreaPersonal.INSTRUCCION,
              esAdicional: false,
            },
          ],
        },
        zonales: {
          create: [{ zonaId: zona, orden: 1 }],
        },
      },
    });
    punto = (
      await prisma.puntoEncuentro.create({
        data: {
          formularioId: patrulla.id,
          zonalId: zona,
          nombre: `${PREFIJO} PUNTO`,
        },
      })
    ).id;
    tipoControl = (
      await prisma.tipoControl.create({
        data: { formularioId: patrulla.id, nombre: `${PREFIJO} ALERTAS` },
      })
    ).id;
    institucion = (
      await prisma.institucion.create({
        data: {
          formularioId: patrulla.id,
          sigla: 'AMC',
          nombre: `${PREFIJO} AMC`,
        },
      })
    ).id;

    const persona = async (
      indice: number,
      area: AreaPersonal,
      direccion: RolDepartamental,
    ) =>
      (
        await prisma.funcionario.create({
          data: {
            cedula: `96${String(indice).padStart(8, '0')}`,
            apellidos: `${PREFIJO}_${area}`,
            nombres: String(indice),
            area,
            jornadaLaboralId: JORNADAS.total,
            direccion,
          },
        })
      ).id;
    general = await persona(
      1,
      AreaPersonal.GENERAL,
      RolDepartamental.DMIP_INSPECCIONES,
    );
    tecnico = await persona(
      2,
      AreaPersonal.TECNICO,
      RolDepartamental.DMIP_INSPECCIONES,
    );
    instructor = await persona(
      3,
      AreaPersonal.INSTRUCCION,
      RolDepartamental.DMIT_INSTRUCTOR,
    );

    vehiculo = (
      await prisma.vehiculo.create({
        data: {
          placa: 'RAP-7895',
          descripcion: `${PREFIJO} camioneta`,
          asientos: 4,
        },
      })
    ).id;
    vehiculoChico = (
      await prisma.vehiculo.create({
        data: {
          placa: 'RAP-0002',
          descripcion: `${PREFIJO} auto de dos asientos`,
          asientos: 2,
        },
      })
    ).id;
    conductor = (
      await prisma.conductor.create({
        data: {
          cedula: '9600000099',
          nombreCompleto: `${PREFIJO} ESCALERAS KEVIN`,
          licenciaTipo: 'E',
          jornadaLaboralId: JORNADAS.total,
          vehiculoHabitualId: vehiculo,
        },
      })
    ).id;

    const registro = await request(servidor())
      .post(`${API}/operativos`)
      .set(como(INSPECCIONES))
      .send({
        cuadroFecha: FECHA,
        formularioCodigo: `${PREFIJO}_PATRULLA`,
        zonalesIds: [zona],
        puntoEncuentroId: punto,
        tipoControlId: tipoControl,
        institucionesIds: [institucion],
        personal: [turno(general), turno(tecnico)],
        tipoTransporte: TipoTransporte.COMPLETO,
      })
      .expect(201);
    const creados = registro.body as Codigo | Codigo[];
    const primero = Array.isArray(creados) ? creados[0] : creados;
    codigos = await prisma.operativo.findMany({
      where: { grupoRegistro: primero.grupoRegistro },
      select: { id: true, identificador: true, grupoRegistro: true },
      orderBy: { id: 'asc' },
    });

    // Un operativo suelto (no es de lote) de dos personas, más tarde, en la misma unidad.
    const sencillo = await prisma.formulario.create({
      data: {
        numero: 1,
        codigo: `${PREFIJO}_SUELTO`,
        nombre: 'OPERATIVO SUELTO DE PRUEBA',
        colorFondo: '#EEEEEE',
        colorAcento: '#000000',
        colorNombre: 'gris',
        rolDueno: RolDepartamental.DMIP_OPERATIVOS,
        politicaVehiculo: PoliticaVehiculo.CONDICIONAL,
        orden: 1,
        prefijos: { create: [{ prefijo: 'OCRAP', esPredeterminado: true }] },
        areas: { create: [{ area: AreaPersonal.GENERAL }] },
      },
    });
    const cuadro = await prisma.cuadroDiario.findFirstOrThrow({
      where: { fecha: DIA },
    });
    const dos = [
      await persona(4, AreaPersonal.GENERAL, RolDepartamental.DMIP_OPERATIVOS),
      await persona(5, AreaPersonal.GENERAL, RolDepartamental.DMIP_OPERATIVOS),
    ];
    suelto = (
      await prisma.operativo.create({
        data: {
          cuadroId: cuadro.id,
          formularioId: sencillo.id,
          identificador: 'OCRAP-001-14-MAY-2031',
          secuencial: 1,
          horaInicio: '17:00',
          horaFin: '19:00',
          esNocturno: false,
          cruzaMedianoche: false,
          duracionHoras: 2,
          puntoLibre: 'Punto de prueba',
          tipoLibre: 'Tipo de prueba',
          tipoTransporte: TipoTransporte.COMPLETO,
          creadoPorRol: RolDepartamental.DMIP_OPERATIVOS,
          creadoPor: 1,
          modificadoPorRol: RolDepartamental.DMIP_OPERATIVOS,
          modificadoPor: 1,
          zonales: { create: [{ zonalId: zona, orden: 1 }] },
          personal: {
            create: dos.map((funcionarioId) => ({
              funcionarioId,
              asignadoPorRol: RolDepartamental.DMIP_OPERATIVOS,
              departamento: RolDepartamental.DMIP_OPERATIVOS,
              horaInicio: '17:00',
              horaFin: '19:00',
            })),
          },
        },
      })
    ).id;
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

  it('el registro de la patrulla tiene dos códigos', () => {
    expect(codigos.map((c) => c.identificador.split('-')[0]).sort()).toEqual([
      'IGRAP',
      'ITRAP',
    ]);
    expect(new Set(codigos.map((c) => c.grupoRegistro)).size).toBe(1);
  });

  it('en «Planificar el día» es UNA solicitud, con sus dos identificadores y 2 personas', async () => {
    const respuesta = await request(servidor())
      .get(`${API}/transporte/jornada-daf/${FECHA}`)
      .set(como(DAF))
      .expect(200);
    const operativos = (
      respuesta.body as {
        operativos: {
          id: number;
          personas: number;
          registro: {
            identificadores: string[];
            personas: number;
            avisos: string[];
          } | null;
        }[];
      }
    ).operativos.filter((op) => codigos.some((c) => c.id === op.id));

    expect(operativos).toHaveLength(1);
    expect(operativos[0].registro?.identificadores).toHaveLength(2);
    expect(operativos[0].registro?.personas).toBe(2);
    expect(operativos[0].personas).toBe(2);
    expect(operativos[0].registro?.avisos).toEqual([]);
  });

  it('una asignación deja a los dos códigos con el mismo conductor y la misma placa', async () => {
    // Se asigna por el código que NO representa: igual va al registro entero.
    const tecnicoId = codigos.find((c) => c.identificador.startsWith('ITRAP'))
      ?.id as number;
    await asignar([tecnicoId]).expect(200);
    await asignar([suelto]).expect(200);

    const estado = await delRegistro();
    expect(estado).toHaveLength(2);
    expect(estado.every((c) => c.conductorId === conductor)).toBe(true);
    expect(estado.every((c) => c.vehiculoId === vehiculo)).toBe(true);

    // Los tramos cuelgan solo del representante: un «completo» para el registro.
    const tramos = await prisma.tramoTransporte.findMany({
      where: { operativoId: { in: codigos.map((c) => c.id) } },
    });
    expect(tramos).toHaveLength(1);
  });

  it('la hoja de ruta lleva la patrulla en UNA fila con Personal 2, y el suelto en otra', async () => {
    const filas = await hojaDeRuta();
    expect(filas).toHaveLength(2);
    expect(filas[0]).toMatchObject({
      identificador: 'IGRAP-001 · ITRAP-001',
      tipo: 'COMPLETO',
      horaInicio: '08:00',
      horaFin: '16:30',
      personal: 2,
    });
    expect(filas[1]).toMatchObject({
      identificador: 'OCRAP-001-14-MAY-2031',
      personal: 2,
    });
  });

  it('el aporte del DMIT después de asignar hereda conductor y placa; la hoja dice Personal 3', async () => {
    await request(servidor())
      .put(`${API}/operativos/${codigos[0].id}/personal/lote`)
      .set(como(INSTRUCCION))
      .send({
        personal: [turno(general), turno(tecnico), turno(instructor)],
      })
      .expect(200);

    const estado = await delRegistro();
    expect(estado.map((c) => c.identificador.split('-')[0])).toEqual([
      'IGRAP',
      'INRAP',
      'ITRAP',
    ]);
    expect(estado.every((c) => c.conductorId === conductor)).toBe(true);
    expect(estado.every((c) => c.vehiculoId === vehiculo)).toBe(true);

    const filas = await hojaDeRuta();
    expect(filas).toHaveLength(2);
    expect(filas[0].personal).toBe(3);
    expect(filas[0].identificador).toBe('IGRAP-001 · INRAP-001 · ITRAP-001');
    expect(filas[0].unidad).toContain(' + ');
  });

  it('quitar la asignación libera a todos los códigos del registro', async () => {
    const [tramo] = await prisma.tramoTransporte.findMany({
      where: { operativoId: { in: codigos.map((c) => c.id) } },
    });
    await request(servidor())
      .delete(`${API}/transporte/tramos/${tramo.id}/asignacion`)
      .set(como(DAF))
      .expect(200);

    const estado = await delRegistro();
    expect(estado).toHaveLength(3);
    expect(estado.every((c) => c.conductorId === null)).toBe(true);
    expect(estado.every((c) => c.vehiculoId === null)).toBe(true);
  });

  it('con un vehículo de 2 asientos, las 3 personas no caben: 409', async () => {
    const respuesta = await asignar([codigos[0].id], vehiculoChico).expect(409);
    expect(JSON.stringify(respuesta.body)).toContain('asientos');

    const estado = await delRegistro();
    expect(estado.every((c) => c.conductorId === null)).toBe(true);
  });
});
