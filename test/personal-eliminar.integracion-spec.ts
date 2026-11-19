/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Maestro de personal
 * Archivo: personal-eliminar.integracion-spec.ts
 * Responsabilidad: Verificar contra la base el borrado de una ficha sin relaciones.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-06
 *
 * EXIGE LA BASE LEVANTADA. Se ejecuta con `npm run test:integracion`.
 *
 * Fija los casos del 2026-11-06:
 *   - recién creada, sin operativos: «Eliminar» activo y se borra con sus ausencias;
 *   - con un operativo (aunque esté retirado): apagado con «Tiene 1 operativo…» y 409;
 *   - con cuenta de usuario: apagado con su motivo;
 *   - el Administrador DMIT sobre personal de otra dirección: 403;
 *   - el listado calcula `puedeEliminar` en UNA consulta.
 *
 * Las fichas llevan el prefijo `PRUEBA_ELIM` y se borran al terminar. No son datos de nadie.
 */

import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import {
  AccionAuditoria,
  AreaPersonal,
  PoliticaVehiculo,
  RolDepartamental,
} from '@prisma/client';
import type { Server } from 'node:http';
import cookieParser from 'cookie-parser';
import request from 'supertest';

import { AppModule } from '../src/app.module';
import { AllExceptionsFilter } from '../src/common/filters/http-exception.filter';
import { correlacionMiddleware } from '../src/common/interceptors/correlacion.middleware';
import { LoggerService } from '../src/common/logger/logger.service';
import { FuncionariosRepository } from '../src/modules/talento-operativo/infrastructure/funcionarios.repository';
import { PrismaService } from '../src/prisma/prisma.service';
import { como } from './identidad-de-prueba';
import { cargarJornadas, JORNADAS } from './jornadas-de-prueba';

const ADMINISTRADOR_DMIP = '6';
const ADMIN_DMIT = '8';
const API = '/api/v1';
const PREFIJO = 'PRUEBA_ELIM';

/** Compuesta con el algoritmo de módulo 10, para el alta por la API. No es de nadie. */
const CEDULA_ALTA = '1710034065';

/** Una fecha lejana: su cuadro es solo de esta prueba. */
const FECHA_CUADRO = new Date('2031-03-03T00:00:00.000Z');

interface FilaDelMaestro {
  id: number;
  apellidos: string;
  puedeEliminar: boolean;
  motivoNoEliminable: string | null;
}

interface Rechazo {
  codigo: string;
  mensaje: string;
  detalles: Record<string, unknown>;
}

describe('Eliminar una ficha de personal · integración', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let formularioId = 0;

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

    const formulario = await prisma.formulario.create({
      data: {
        numero: 9,
        codigo: `${PREFIJO}_FORM`,
        nombre: 'FORMULARIO DE PRUEBA ELIMINAR',
        colorFondo: '#EEEEEE',
        colorAcento: '#000000',
        colorNombre: 'gris',
        rolDueno: RolDepartamental.DMIP_INSPECCIONES,
        politicaVehiculo: PoliticaVehiculo.CONDICIONAL,
        condicionanteNoct: false,
        esPatrulla: false,
        orden: 9,
      },
    });
    formularioId = formulario.id;
  });

  afterAll(async () => {
    await limpiar();
    await app.close();
  });

  /** El orden importa: el operativo (y su asignación) caen con el cuadro; la cuenta, antes que la ficha. */
  const limpiar = async (): Promise<void> => {
    await prisma.cuadroDiario.deleteMany({
      where: { ordenTrabajo: { startsWith: PREFIJO } },
    });
    await prisma.usuario.deleteMany({
      where: { correo: { startsWith: PREFIJO.toLowerCase() } },
    });
    await prisma.funcionario.deleteMany({
      where: { apellidos: { startsWith: PREFIJO } },
    });
    await prisma.formulario.deleteMany({
      where: { codigo: { startsWith: PREFIJO } },
    });
  };

  const servidor = (): Server => app.getHttpServer() as Server;

  let correlativo = 0;

  /** Una ficha creada directo en la base (sin validar la cédula: no pasa por la API). */
  const crearFicha = async (
    sufijo: string,
    area: AreaPersonal = AreaPersonal.GENERAL,
    direccion: RolDepartamental = RolDepartamental.DMIP_INSPECCIONES,
  ): Promise<number> => {
    correlativo += 1;
    const ficha = await prisma.funcionario.create({
      data: {
        // «99» no es un código de provincia: nunca coincide con una cédula real.
        cedula: `99${String(correlativo).padStart(8, '0')}`,
        apellidos: `${PREFIJO}_${sufijo}`,
        nombres: 'PERSONA',
        area,
        direccion,
        jornadaLaboralId: JORNADAS.lv,
      },
    });
    return ficha.id;
  };

  const filaDe = async (id: number): Promise<FilaDelMaestro | undefined> => {
    const respuesta = await request(servidor())
      .get(`${API}/administracion/personal?incluirInactivos=true`)
      .set(como(ADMINISTRADOR_DMIP))
      .expect(200);
    return (respuesta.body as FilaDelMaestro[]).find((fila) => fila.id === id);
  };

  it('recién creada y sin operativos: «Eliminar» activo, se borra con sus ausencias y deja la traza', async () => {
    const alta = await request(servidor())
      .post(`${API}/administracion/personal`)
      .set(como(ADMINISTRADOR_DMIP))
      .send({
        cedula: CEDULA_ALTA,
        apellidos: `${PREFIJO}_NUEVA`,
        nombres: 'PERSONA',
        telefono: '098 514 4231',
        area: AreaPersonal.GENERAL,
        jornadaLaboralId: JORNADAS.lv,
      })
      .expect(201);
    const id = (alta.body as { id: number }).id;

    await request(servidor())
      .post(`${API}/administracion/personal/${id}/disponibilidad`)
      .set(como(ADMINISTRADOR_DMIP))
      .send({ estado: 'VACACIONES', desde: '2031-01-05', hasta: '2031-01-09' })
      .expect(201);

    expect(await filaDe(id)).toMatchObject({
      puedeEliminar: true,
      motivoNoEliminable: null,
    });

    const respuesta = await request(servidor())
      .delete(`${API}/administracion/personal/${id}/permanente`)
      .set(como(ADMINISTRADOR_DMIP))
      .expect(200);

    expect((respuesta.body as { mensaje: string }).mensaje).toBe(
      `Se eliminó la ficha de ${PREFIJO}_NUEVA PERSONA.`,
    );
    expect(await prisma.funcionario.findUnique({ where: { id } })).toBeNull();
    expect(
      await prisma.disponibilidad.count({ where: { funcionarioId: id } }),
    ).toBe(0);

    const traza = await prisma.auditoria.findMany({
      where: {
        entidad: 't_funcionario',
        entidadId: id,
        accion: AccionAuditoria.ELIMINAR,
      },
    });
    const valor = (campo: string) =>
      traza.find((fila) => fila.campo === campo)?.valorAnterior;
    expect(valor('func_apellidos')).toBe(`${PREFIJO}_NUEVA`);
    expect(valor('ausencias_borradas')).toBe('1');
    expect(valor('func_cedula')).toBe('[dato personal]');
    expect(traza.some((fila) => fila.valorAnterior === CEDULA_ALTA)).toBe(
      false,
    );
  });

  it('con un operativo, aunque esté retirado: apagado con su motivo y el DELETE da 409', async () => {
    const id = await crearFicha('CON_OPERATIVO');
    const cuadro = await prisma.cuadroDiario.create({
      data: {
        fecha: FECHA_CUADRO,
        ordenTrabajo: `${PREFIJO}-CUADRO`,
        nroSemana: 10,
        anioSemana: 2031,
      },
    });
    await prisma.operativo.create({
      data: {
        cuadroId: cuadro.id,
        formularioId,
        identificador: `${PREFIJO}-001`,
        secuencial: 1,
        horaInicio: '08:00',
        horaFin: '16:00',
        esNocturno: false,
        duracionHoras: 8,
        puntoLibre: 'Punto de prueba',
        tipoLibre: 'Tipo de prueba',
        creadoPorRol: RolDepartamental.DMIP_INSPECCIONES,
        creadoPor: 2,
        modificadoPorRol: RolDepartamental.DMIP_INSPECCIONES,
        modificadoPor: 2,
        // Retirado: también cuenta.
        activo: false,
        personal: {
          create: [
            {
              funcionarioId: id,
              asignadoPorRol: RolDepartamental.DMIP_INSPECCIONES,
              departamento: RolDepartamental.DMIP_INSPECCIONES,
            },
          ],
        },
      },
    });

    expect(await filaDe(id)).toMatchObject({
      puedeEliminar: false,
      motivoNoEliminable: 'Tiene 1 operativo. Desactívelo en su lugar.',
    });

    const respuesta = await request(servidor())
      .delete(`${API}/administracion/personal/${id}/permanente`)
      .set(como(ADMINISTRADOR_DMIP))
      .expect(409);

    const rechazo = respuesta.body as Rechazo;
    expect(rechazo.codigo).toBe('PERSONAL_CON_REGISTROS');
    expect(rechazo.mensaje).toBe('Tiene 1 operativo. Desactívelo en su lugar.');
    expect(rechazo.detalles).toMatchObject({
      funcionarioId: id,
      operativos: 1,
    });
    expect(
      await prisma.funcionario.findUnique({ where: { id } }),
    ).not.toBeNull();
  });

  it('con cuenta de usuario vinculada: apagado con su motivo y el DELETE da 409', async () => {
    const id = await crearFicha('CON_CUENTA');
    await prisma.usuario.create({
      data: {
        correo: `${PREFIJO.toLowerCase()}@prueba.local`,
        nombre: 'Cuenta de prueba',
        funcionarioId: id,
      },
    });

    expect(await filaDe(id)).toMatchObject({
      puedeEliminar: false,
      motivoNoEliminable:
        'Tiene una cuenta de usuario vinculada. Desactívelo en su lugar.',
    });

    await request(servidor())
      .delete(`${API}/administracion/personal/${id}/permanente`)
      .set(como(ADMINISTRADOR_DMIP))
      .expect(409);
  });

  it('el Administrador DMIT sobre personal de otra dirección recibe 403', async () => {
    const id = await crearFicha('OTRA_DIRECCION');

    await request(servidor())
      .delete(`${API}/administracion/personal/${id}/permanente`)
      .set(como(ADMIN_DMIT))
      .expect(403);

    expect(
      await prisma.funcionario.findUnique({ where: { id } }),
    ).not.toBeNull();
  });

  it('el listado de 33 personas calcula `puedeEliminar` en una sola consulta', async () => {
    for (let i = 0; i < 33; i += 1) {
      await crearFicha(`LOTE_${String(i).padStart(2, '0')}`);
    }
    const repositorio = app.get(FuncionariosRepository);
    const espia = jest.spyOn(repositorio, 'relacionesDe');

    const respuesta = await request(servidor())
      .get(`${API}/administracion/personal`)
      .set(como(ADMINISTRADOR_DMIP))
      .expect(200);

    const lote = (respuesta.body as FilaDelMaestro[]).filter((fila) =>
      fila.apellidos.startsWith(`${PREFIJO}_LOTE_`),
    );
    expect(lote).toHaveLength(33);
    expect(lote.every((fila) => fila.puedeEliminar)).toBe(true);
    expect(espia).toHaveBeenCalledTimes(1);
    espia.mockRestore();
  });
});
