/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Órdenes de servicio · envío por correo
 * Archivo: correo-notificaciones.client.spec.ts
 * Responsabilidad: Fijar el contrato con Notificaciones v1.2.1: token `service` de 30 s, clave de
 *                  idempotencia, respuesta `{ id, status }` y el modo simulado.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-12
 */

import jwt from 'jsonwebtoken';

import { appConfig } from '../../../config/app.config';
import {
  CorreoNoDisponibleError,
  CorreoNotificacionesClient,
  MOTIVO_CORREO_SIN_AUTORIZACION,
  MOTIVO_CORREO_SIN_CONFIGURAR,
} from './correo-notificaciones.client';

const SECRETO = 'secreto-de-auth-de-prueba';

const correo = {
  para: ['jyunda@quito.gob.ec'],
  asunto: 'Orden de servicio AMC-OS-00005625-2026',
  cuerpo: '<p>Hola</p>',
  adjunto: { nombre: 'orden.pdf', contenido: Buffer.from('%PDF-1.7') },
  claveIdempotencia: 'transporte:orden:57:envio:1:abc',
};

const real = () => {
  Object.assign(appConfig.notificaciones, {
    simulado: false,
    url: 'https://correo.ejemplo/api',
    servicio: 'transporte',
  });
  appConfig.sesion.secretoAuth = SECRETO;
};

const respuestaJson = (cuerpo: unknown, status: number) =>
  new Response(JSON.stringify(cuerpo), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

describe('CorreoNotificacionesClient', () => {
  const original = { ...appConfig.notificaciones };
  const secretoOriginal = appConfig.sesion.secretoAuth;
  const fetchOriginal = global.fetch;

  afterEach(() => {
    Object.assign(appConfig.notificaciones, original);
    appConfig.sesion.secretoAuth = secretoOriginal;
    global.fetch = fetchOriginal;
  });

  it('simulado: acepta a todos y no llama a ningún servicio', async () => {
    Object.assign(appConfig.notificaciones, { simulado: true, url: '' });
    global.fetch = jest.fn();

    const resultado = await new CorreoNotificacionesClient().enviar(correo);

    expect(resultado).toMatchObject({ aceptados: correo.para, simulado: true });
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it('real sin el secreto de Auth: no está habilitado y enviar responde 503', async () => {
    real();
    appConfig.sesion.secretoAuth = '';
    const cliente = new CorreoNotificacionesClient();

    expect(cliente.disponible()).toEqual({
      habilitado: false,
      motivo: MOTIVO_CORREO_SIN_CONFIGURAR,
      simulado: false,
    });
    await expect(cliente.enviar(correo)).rejects.toBeInstanceOf(
      CorreoNoDisponibleError,
    );
  });

  it('firma un token «service» de 30 s con el secreto de Auth, manda la clave y lee { id, status }', async () => {
    real();
    const fetchMock = jest
      .fn()
      .mockResolvedValue(
        respuestaJson(
          { message: 'Correo encolado', id: '123', status: 'QUEUED' },
          201,
        ),
      );
    global.fetch = fetchMock;

    const resultado = await new CorreoNotificacionesClient().enviar(correo);

    const [url, opciones] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://correo.ejemplo/api/emails/send');
    const cabeceras = opciones.headers as Record<string, string>;
    expect(cabeceras['X-Idempotency-Key']).toBe(correo.claveIdempotencia);
    expect(cabeceras['Content-Type']).toBeUndefined();
    const token = cabeceras.Authorization.replace('Bearer ', '');
    const datos = jwt.verify(token, SECRETO, { algorithms: ['HS256'] }) as {
      tokenType: string;
      service: string;
      userId: number;
      iat: number;
      exp: number;
    };
    expect(datos).toMatchObject({
      tokenType: 'service',
      service: 'transporte',
      userId: -1,
    });
    expect(datos.exp - datos.iat).toBe(30);

    const formulario = opciones.body as FormData;
    expect(formulario.getAll('to')).toEqual(correo.para);
    expect(formulario.get('attachments')).toBeInstanceOf(Blob);
    expect(resultado).toEqual({
      mensajeId: '123',
      estadoServicio: 'QUEUED',
      aceptados: correo.para,
      rechazados: [],
      simulado: false,
    });
  });

  it('401 «Servicio no autorizado»: dice que falta autorizar a Transporte en Notificaciones', async () => {
    real();
    global.fetch = jest
      .fn()
      .mockResolvedValue(
        respuestaJson({ message: 'Servicio no autorizado' }, 401),
      );

    await expect(
      new CorreoNotificacionesClient().enviar(correo),
    ).rejects.toMatchObject({
      message: MOTIVO_CORREO_SIN_AUTORIZACION,
      statusCode: 502,
    });
  });

  it('un error de red es 502 con un mensaje para el funcionario', async () => {
    real();
    global.fetch = jest.fn().mockRejectedValue(new TypeError('fetch failed'));

    await expect(
      new CorreoNotificacionesClient().enviar(correo),
    ).rejects.toMatchObject({
      statusCode: 502,
    });
  });
});
