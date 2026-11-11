/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Órdenes de servicio · firma electrónica del Director
 * Archivo: ordenes-firma.integracion-spec.ts
 * Responsabilidad: Fijar las rutas de la firma electrónica contra un Auth central simulado: quién
 *                  entra, qué se valida y de quién se pide el .p12.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-10
 *
 * El Auth simulado es un servidor HTTP local: responde `GET /users` y `GET /users/:id/signature/file`
 * como el de verdad. La firma de un lote completo (exportar, firmar, cifrar, guardar) la fijan las
 * unitarias (`firma-ordenes.service.spec.ts`, `firma-digital.client.spec.ts`).
 */

import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { RolDepartamental } from '@prisma/client';
import cookieParser from 'cookie-parser';
import { createServer, type Server as ServidorHttp } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import request from 'supertest';

import { AppModule } from '../src/app.module';
import { firmarSesion } from '../src/common/auth/token-sesion';
import { AllExceptionsFilter } from '../src/common/filters/http-exception.filter';
import { correlacionMiddleware } from '../src/common/interceptors/correlacion.middleware';
import { LoggerService } from '../src/common/logger/logger.service';
import { appConfig } from '../src/config/app.config';
import {
  MOTIVO_SIN_FIRMA,
  MOTIVO_SIN_SESION_AUTH,
} from '../src/modules/documentos/infrastructure/firma-digital.client';
import { como } from './identidad-de-prueba';

const API = '/api/v1';
const DIRECCION = '5';
const DAF = '4';
/** El id del Director en el Auth simulado. */
const ID_AUTH = 31;

const tokenAuth = (userId: number): string =>
  [
    Buffer.from('{"alg":"HS256"}').toString('base64url'),
    Buffer.from(JSON.stringify({ userId, iat: 1 })).toString('base64url'),
    'x',
  ].join('.');

/** La Dirección con su credencial de Auth en la sesión, como tras el canje. */
const direccionConAuth = (): Record<string, string> => ({
  Cookie: `${appConfig.sesion.cookie.nombre}=${firmarSesion({
    usuarioId: 5,
    roles: [RolDepartamental.DIRECTOR],
    nombre: 'Dirección de prueba',
    funcionarioId: null,
    usuarioAuth: 'prueba.direccion',
    tokenAuth: tokenAuth(ID_AUTH),
  })}`,
});

describe('Órdenes de servicio · firma electrónica · integración', () => {
  let app: INestApplication;
  let auth: ServidorHttp;
  const urlOriginal = appConfig.sesion.urlApiAuth;
  /** Lo que Auth dice de la firma del Director; cada prueba lo ajusta. */
  let firmaActiva = true;
  const pedidosAAuth: string[] = [];
  const servidor = () => app.getHttpServer() as Server;

  beforeAll(async () => {
    auth = createServer((pedido, respuesta) => {
      pedidosAAuth.push(`${pedido.method} ${pedido.url}`);
      if (pedido.url === '/users') {
        respuesta.setHeader('Content-Type', 'application/json');
        respuesta.end(
          JSON.stringify([
            { id: 2, signature: { enabled: true } },
            { id: ID_AUTH, signature: { enabled: firmaActiva } },
          ]),
        );
        return;
      }
      respuesta.statusCode = 500;
      respuesta.setHeader('Content-Type', 'application/json');
      respuesta.end(JSON.stringify({ message: 'Ruta no simulada' }));
    });
    await new Promise<void>((listo) => auth.listen(0, '127.0.0.1', listo));
    appConfig.sesion.urlApiAuth = `http://127.0.0.1:${(auth.address() as AddressInfo).port}`;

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
  });

  afterAll(async () => {
    await app.close();
    await new Promise<void>((listo) => auth.close(() => listo()));
    appConfig.sesion.urlApiAuth = urlOriginal;
  });

  beforeEach(() => {
    firmaActiva = true;
    pedidosAAuth.length = 0;
  });

  describe('GET /ordenes-servicio/firma/estado', () => {
    it('otros roles no entran (403)', async () => {
      await request(servidor())
        .get(`${API}/ordenes-servicio/firma/estado`)
        .set(como(DAF))
        .expect(403);
    });

    it('sin la credencial de Auth en la sesión lo dice, sin preguntar a Auth', async () => {
      const { body } = await request(servidor())
        .get(`${API}/ordenes-servicio/firma/estado`)
        .set(como(DIRECCION))
        .expect(200);
      expect(body).toEqual({
        habilitada: false,
        motivo: MOTIVO_SIN_SESION_AUTH,
      });
      expect(pedidosAAuth).toEqual([]);
    });

    it('habilitada si SU usuario de Auth tiene la firma activa; desactivada, con el motivo', async () => {
      const activa = await request(servidor())
        .get(`${API}/ordenes-servicio/firma/estado`)
        .set(direccionConAuth())
        .expect(200);
      expect(activa.body).toEqual({ habilitada: true, motivo: null });

      firmaActiva = false;
      const inactiva = await request(servidor())
        .get(`${API}/ordenes-servicio/firma/estado`)
        .set(direccionConAuth())
        .expect(200);
      expect(inactiva.body).toEqual({
        habilitada: false,
        motivo: MOTIVO_SIN_FIRMA,
      });
    });
  });

  describe('POST /ordenes-servicio/firmar', () => {
    const firmar = (cuerpo: object, usuario = direccionConAuth()) =>
      request(servidor())
        .post(`${API}/ordenes-servicio/firmar`)
        .set(usuario)
        .send(cuerpo);

    it('otros roles no firman (403)', async () => {
      await firmar({ codigos: ['OS-X'], contrasena: 'x' }, como(DAF)).expect(
        403,
      );
    });

    it('sin clave o sin órdenes es 400 con el mensaje para el funcionario', async () => {
      const sinClave = await firmar({
        codigos: ['OS-X'],
        contrasena: '',
      }).expect(400);
      expect(JSON.stringify(sinClave.body)).toContain(
        'Escriba la clave de su firma electrónica.',
      );
      const sinOrdenes = await firmar({ codigos: [], contrasena: 'x' }).expect(
        400,
      );
      expect(JSON.stringify(sinOrdenes.body)).toContain(
        'Elija al menos una orden para firmar.',
      );
    });

    it('una orden que no existe vuelve en «fallidas» y no se pide el .p12 a Auth', async () => {
      const { body } = await firmar({
        codigos: ['OS-NO-EXISTE-1'],
        contrasena: 'clave',
      }).expect(200);
      expect(body).toEqual({
        firmadas: [],
        fallidas: [
          {
            codigo: 'OS-NO-EXISTE-1',
            motivo:
              'No existe una orden de servicio con el código OS-NO-EXISTE-1.',
          },
        ],
      });
      expect(pedidosAAuth).toEqual([]);
    });

    it('la clave no aparece en la respuesta de un error de validación', async () => {
      const { body } = await firmar({
        codigos: 'no-es-lista',
        contrasena: 'clave-muy-secreta',
      }).expect(400);
      expect(JSON.stringify(body)).not.toContain('clave-muy-secreta');
    });
  });

  describe('firma en lote (2026-11-11)', () => {
    const UUID_AJENO = '00000000-0000-4000-8000-000000000000';
    const lote = `${API}/ordenes-servicio/firmar-lote`;
    const pendientes = `${API}/ordenes-servicio/firma/pendientes`;

    it('otros roles no entran a ninguna de las tres rutas (403)', async () => {
      await request(servidor())
        .get(`${pendientes}?fecha=2026-11-11`)
        .set(como(DAF))
        .expect(403);
      await request(servidor())
        .post(lote)
        .set(como(DAF))
        .send({ ordenes: [1], contrasena: 'x' })
        .expect(403);
      await request(servidor())
        .get(`${lote}/${UUID_AJENO}`)
        .set(como(DAF))
        .expect(403);
    });

    it('pendientes exige una fecha válida y responde una lista', async () => {
      await request(servidor())
        .get(`${pendientes}?fecha=11-11-2026`)
        .set(como(DIRECCION))
        .expect(400);
      const { body } = await request(servidor())
        .get(`${pendientes}?fecha=1999-01-01`)
        .set(como(DIRECCION))
        .expect(200);
      expect(body).toEqual([]);
    });

    it('sin clave o sin órdenes válidas es 400, y la clave no vuelve en el error', async () => {
      const sinClave = await request(servidor())
        .post(lote)
        .set(direccionConAuth())
        .send({ ordenes: [1], contrasena: '' })
        .expect(400);
      expect(JSON.stringify(sinClave.body)).toContain(
        'Escriba la clave de su firma electrónica.',
      );
      const malas = await request(servidor())
        .post(lote)
        .set(direccionConAuth())
        .send({ ordenes: ['uno'], contrasena: 'clave-muy-secreta' })
        .expect(400);
      expect(JSON.stringify(malas.body)).not.toContain('clave-muy-secreta');
    });

    it('si Auth no entrega el .p12 responde de inmediato, sin la clave, y no crea el lote', async () => {
      const respuesta = await request(servidor())
        .post(lote)
        .set(direccionConAuth())
        .send({ ordenes: [1], contrasena: 'clave-muy-secreta' });
      // El motivo de Auth pasa tal cual (aquí, 400); lo que importa es que no hay 202 ni lote.
      expect(respuesta.status).toBeGreaterThanOrEqual(400);
      expect(JSON.stringify(respuesta.body)).not.toContain('clave-muy-secreta');
      expect(pedidosAAuth.some((p) => p.includes('/signature/file'))).toBe(
        true,
      );
    });

    it('el avance de un lote que no es suyo no existe (404); un id mal formado es 400', async () => {
      await request(servidor())
        .get(`${lote}/${UUID_AJENO}`)
        .set(como(DIRECCION))
        .expect(404);
      await request(servidor())
        .get(`${lote}/no-es-uuid`)
        .set(como(DIRECCION))
        .expect(400);
    });
  });
});
