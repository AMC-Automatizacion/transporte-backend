/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Parámetros de política
 * Archivo: parametros-lote.integracion-spec.ts
 * Responsabilidad: Verificar el guardado de varios parámetros a la vez contra la base real.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-10-24
 *
 * EXIGE LA BASE LEVANTADA. Se ejecuta con `npm run test:integracion`.
 *
 * Modifica parámetros reales, así que guarda los valores iniciales y los restituye al terminar,
 * como la prueba de las ventanas.
 */

import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { ParametroPolitica } from '@prisma/client';
import type { Server } from 'node:http';
import cookieParser from 'cookie-parser';
import request from 'supertest';

import { AppModule } from '../src/app.module';
import { AllExceptionsFilter } from '../src/common/filters/http-exception.filter';
import { correlacionMiddleware } from '../src/common/interceptors/correlacion.middleware';
import { LoggerService } from '../src/common/logger/logger.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { como } from './identidad-de-prueba';

const ADMINISTRADOR = '6';
const DAF = '4';
const API = '/api/v1';
const CLAVES = ['TOPE_SALIDAS_PESADAS', 'DIAS_DESCANSO_PATRULLA'];

interface ParametroRespuesta {
  clave: string;
  valor: string;
  valorSiembra: string | null;
  modificadoPorNombre: string | null;
}

describe('Parámetros de política · guardado de varios · integración', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let iniciales: ParametroPolitica[] = [];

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
    iniciales = await prisma.parametroPolitica.findMany({
      where: { clave: { in: CLAVES } },
    });
  });

  afterAll(async () => {
    for (const original of iniciales) {
      await prisma.parametroPolitica.update({
        where: { clave: original.clave },
        data: { valor: original.valor, modificadoPor: original.modificadoPor },
      });
    }
    await app.close();
  });

  const servidor = (): Server => app.getHttpServer() as Server;
  const valorDe = async (clave: string): Promise<string | undefined> =>
    (await prisma.parametroPolitica.findUnique({ where: { clave } }))?.valor;

  it('guarda los dos, con su traza, y devuelve la lista con la siembra y el nombre', async () => {
    const respuesta = await request(servidor())
      .put(`${API}/parametros`)
      .set(como(ADMINISTRADOR))
      .send({
        cambios: [
          { clave: 'TOPE_SALIDAS_PESADAS', valor: '4' },
          { clave: 'DIAS_DESCANSO_PATRULLA', valor: '2' },
        ],
      })
      .expect(200);

    const lista = respuesta.body as ParametroRespuesta[];
    const tope = lista.find((p) => p.clave === 'TOPE_SALIDAS_PESADAS');
    expect(tope).toEqual(
      expect.objectContaining({ valor: '4', valorSiembra: '3' }),
    );
    // El nombre sale de t_usuario: el de la cuenta que firmó, o null si esa cuenta no existe.
    const fila = await prisma.parametroPolitica.findUnique({
      where: { clave: 'TOPE_SALIDAS_PESADAS' },
    });
    const cuenta = await prisma.usuario.findUnique({
      where: { id: fila?.modificadoPor ?? 0 },
    });
    expect(tope?.modificadoPorNombre).toBe(cuenta?.nombre ?? null);
    expect(await valorDe('DIAS_DESCANSO_PATRULLA')).toBe('2');
  });

  it('si uno está fuera de rango no guarda ninguno y dice cuál', async () => {
    const antes = await valorDe('TOPE_SALIDAS_PESADAS');

    const respuesta = await request(servidor())
      .put(`${API}/parametros`)
      .set(como(ADMINISTRADOR))
      .send({
        cambios: [
          { clave: 'TOPE_SALIDAS_PESADAS', valor: '5' },
          { clave: 'DIAS_DESCANSO_PATRULLA', valor: '9' },
        ],
      })
      .expect(400);

    const cuerpo = respuesta.body as {
      detalles: { errores: { clave: string }[] };
    };
    expect(cuerpo.detalles.errores.map((e) => e.clave)).toEqual([
      'DIAS_DESCANSO_PATRULLA',
    ]);
    expect(await valorDe('TOPE_SALIDAS_PESADAS')).toBe(antes);
  });

  it('sin el permiso de parámetros, 403', async () => {
    await request(servidor())
      .put(`${API}/parametros`)
      .set(como(DAF))
      .send({ cambios: [{ clave: 'TOPE_SALIDAS_PESADAS', valor: '4' }] })
      .expect(403);
  });
});
