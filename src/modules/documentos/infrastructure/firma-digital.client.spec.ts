/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Órdenes de servicio · firma electrónica del Director
 * Archivo: firma-digital.client.spec.ts
 * Responsabilidad: Fijar cómo se habla con el servicio de firmas de Auth central: de quién se pide el
 *                  .p12, qué se envía al firmar y cómo se traducen sus rechazos.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-10
 */

import { PDFDocument, PDFName, PDFString } from 'pdf-lib';

import { appConfig } from '../../../config/app.config';
import {
  FirmaDigitalClient,
  FirmaRechazadaError,
  MOTIVO_SIN_FIRMA,
  MOTIVO_SIN_SESION_AUTH,
  nombreDelFirmante,
  usuarioDelToken,
  type SesionDeFirma,
} from './firma-digital.client';

/** Un token de Auth de prueba: `{ userId }` en la carga, sin firma verificable (la verifica Auth). */
const tokenDe = (userId: number): string =>
  [
    Buffer.from('{"alg":"HS256"}').toString('base64url'),
    Buffer.from(JSON.stringify({ userId, iat: 1 })).toString('base64url'),
    'firma',
  ].join('.');

const TOKEN = tokenDe(7);
const URL_AUTH = 'http://auth.prueba/api';
const UBICACION = { pagina: 2, x: 193, y: 610 };

/** Un PDF con un diccionario /Sig cuyo /Name es el titular, como el que devuelve Auth. */
async function pdfFirmadoPor(nombre: string): Promise<Buffer> {
  const documento = await PDFDocument.create();
  documento.addPage();
  documento.context.register(
    documento.context.obj({
      Type: PDFName.of('Sig'),
      Name: PDFString.of(nombre),
    }),
  );
  return Buffer.from(await documento.save({ useObjectStreams: false }));
}

const respuesta = (
  cuerpo: BodyInit | object,
  estado = 200,
  cabeceras: Record<string, string> = {},
): Response =>
  new Response(
    typeof cuerpo === 'object' &&
      !(cuerpo instanceof Uint8Array) &&
      !(cuerpo instanceof ArrayBuffer)
      ? JSON.stringify(cuerpo)
      : cuerpo,
    { status: estado, headers: cabeceras },
  );

describe('FirmaDigitalClient', () => {
  const urlOriginal = appConfig.sesion.urlApiAuth;
  let fetchSimulado: jest.SpyInstance;
  const cliente = new FirmaDigitalClient();

  beforeEach(() => {
    appConfig.sesion.urlApiAuth = URL_AUTH;
    fetchSimulado = jest.spyOn(global, 'fetch');
  });

  afterEach(() => {
    appConfig.sesion.urlApiAuth = urlOriginal;
    fetchSimulado.mockRestore();
  });

  describe('usuarioDelToken', () => {
    it('lee el userId de la carga del token, con o sin «Bearer»', () => {
      expect(usuarioDelToken(TOKEN)).toBe(7);
      expect(usuarioDelToken(`Bearer ${TOKEN}`)).toBe(7);
    });

    it('un token que no es JWT o sin userId numérico da null', () => {
      expect(usuarioDelToken('no-es-un-token')).toBeNull();
      expect(
        usuarioDelToken(
          `a.${Buffer.from('{"userId":"7"}').toString('base64url')}.b`,
        ),
      ).toBeNull();
    });
  });

  describe('estado', () => {
    it('sin credencial de Auth en la sesión no pregunta y lo dice', async () => {
      await expect(cliente.estado(null)).resolves.toEqual({
        habilitada: false,
        motivo: MOTIVO_SIN_SESION_AUTH,
      });
      expect(fetchSimulado).not.toHaveBeenCalled();
    });

    it('habilitada solo si SU usuario tiene la firma activa', async () => {
      fetchSimulado.mockResolvedValueOnce(
        respuesta([
          { id: 3, signature: { enabled: true } },
          { id: 7, signature: { enabled: true } },
        ]),
      );
      await expect(cliente.estado(TOKEN)).resolves.toEqual({
        habilitada: true,
        motivo: null,
      });
      const [url, opciones] = fetchSimulado.mock.calls[0] as [
        string,
        RequestInit,
      ];
      expect(url).toBe(`${URL_AUTH}/users`);
      expect(opciones.headers).toEqual({ Authorization: `Bearer ${TOKEN}` });
    });

    it('con la firma desactivada (o la de otro usuario activa) no está habilitada', async () => {
      fetchSimulado.mockResolvedValueOnce(
        respuesta([
          { id: 3, signature: { enabled: true } },
          { id: 7, signature: { enabled: false } },
        ]),
      );
      await expect(cliente.estado(TOKEN)).resolves.toEqual({
        habilitada: false,
        motivo: MOTIVO_SIN_FIRMA,
      });
    });
  });

  describe('abrirSesionDeFirma', () => {
    it('pide el .p12 del usuario DEL TOKEN, no de otro', async () => {
      fetchSimulado
        .mockResolvedValueOnce(
          respuesta([{ id: 7, signature: { enabled: true } }]),
        )
        .mockResolvedValueOnce(
          respuesta(new Uint8Array([1, 2, 3]), 200, {
            'content-disposition': 'inline; filename="director_2026.p12"',
          }),
        );
      const sesion = await cliente.abrirSesionDeFirma(TOKEN);
      expect((fetchSimulado.mock.calls as [string][])[1][0]).toBe(
        `${URL_AUTH}/users/7/signature/file`,
      );
      expect(sesion.certificado).toEqual(Buffer.from([1, 2, 3]));
      expect(sesion.nombreArchivo).toBe('director_2026.p12');
    });

    it('sin firma habilitada responde 409 con el motivo y no pide el archivo', async () => {
      fetchSimulado.mockResolvedValueOnce(
        respuesta([{ id: 7, signature: { enabled: false } }]),
      );
      const fallo = cliente.abrirSesionDeFirma(TOKEN);
      await expect(fallo).rejects.toMatchObject({
        statusCode: 409,
        message: MOTIVO_SIN_FIRMA,
      });
      expect(fetchSimulado).toHaveBeenCalledTimes(1);
    });
  });

  describe('firmar', () => {
    const sesion: SesionDeFirma = {
      tokenAuth: TOKEN,
      certificado: Buffer.from([9, 9]),
      nombreArchivo: 'director.p12',
    };

    it('envía el PDF, el .p12, la clave y la ubicación del sello, y devuelve el PDF firmado', async () => {
      const firmado = await pdfFirmadoPor('JOSE PRUEBA');
      fetchSimulado.mockResolvedValueOnce(respuesta(new Uint8Array(firmado)));
      const resultado = await cliente.firmar(
        sesion,
        'clave-secreta',
        Buffer.from('%PDF-1.7 original'),
        UBICACION,
      );
      expect(resultado.equals(firmado)).toBe(true);
      const [url, opciones] = fetchSimulado.mock.calls[0] as [
        string,
        RequestInit,
      ];
      expect(url).toBe(`${URL_AUTH}/firmas/sign-pdf/upload`);
      expect(opciones.method).toBe('POST');
      const cuerpo = opciones.body as FormData;
      expect(cuerpo.get('password')).toBe('clave-secreta');
      expect(cuerpo.get('page')).toBe('2');
      expect(cuerpo.get('offsetX')).toBe('193');
      expect(cuerpo.get('offsetY')).toBe('610');
      expect((cuerpo.get('signature') as File).name).toBe('director.p12');
      expect((cuerpo.get('pdf') as File).type).toBe('application/pdf');
    });

    it('«Contraseña incorrecta» de Auth llega tal cual, como 400', async () => {
      fetchSimulado.mockResolvedValueOnce(
        respuesta({ message: 'Contraseña incorrecta' }, 500),
      );
      await expect(
        cliente.firmar(sesion, 'mala', Buffer.from('%PDF-'), UBICACION),
      ).rejects.toMatchObject({
        statusCode: 400,
        message: 'Contraseña incorrecta',
      });
    });

    it('un rechazo del token no es 401 (cerraría la sesión): es 409 y pide volver a entrar', async () => {
      fetchSimulado.mockResolvedValueOnce(
        respuesta({ message: 'Token incorrecto o expirado' }, 500),
      );
      const fallo = await cliente
        .firmar(sesion, 'x', Buffer.from('%PDF-'), UBICACION)
        .catch((e: unknown) => e);
      expect(fallo).toBeInstanceOf(FirmaRechazadaError);
      expect(fallo).toMatchObject({ statusCode: 409 });
      expect((fallo as Error).message).toContain('Vuelva a entrar');
    });

    it('Auth caído es 502 con mensaje; una respuesta que no es PDF también', async () => {
      fetchSimulado.mockRejectedValueOnce(new TypeError('fetch failed'));
      await expect(
        cliente.firmar(sesion, 'x', Buffer.from('%PDF-'), UBICACION),
      ).rejects.toMatchObject({ statusCode: 502 });
      fetchSimulado.mockResolvedValueOnce(respuesta('<html>', 200));
      await expect(
        cliente.firmar(sesion, 'x', Buffer.from('%PDF-'), UBICACION),
      ).rejects.toMatchObject({ statusCode: 502 });
    });
  });

  describe('nombreDelFirmante', () => {
    it('lee el /Name del diccionario /Sig del PDF firmado', async () => {
      await expect(
        nombreDelFirmante(await pdfFirmadoPor('LÍDER FRANKLIN DE LA GUERRA')),
      ).resolves.toBe('LÍDER FRANKLIN DE LA GUERRA');
    });

    it('sin firma, o con algo que no es PDF, da null', async () => {
      const documento = await PDFDocument.create();
      documento.addPage();
      await expect(
        nombreDelFirmante(Buffer.from(await documento.save())),
      ).resolves.toBeNull();
      await expect(nombreDelFirmante(Buffer.from('nada'))).resolves.toBeNull();
    });
  });
});
