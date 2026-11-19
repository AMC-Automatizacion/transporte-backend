/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Roles de Auth central
 * Archivo: roles-auth-central.client.spec.ts
 * Responsabilidad: Fijar cómo se lee `GET /roles/bySubsystem` de Auth: token, forma, caché y fallos.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-12 (API: 2026-11-13)
 *
 * Con un `fetch` simulado: Auth real no está en el entorno de pruebas. Se fija lo que protege:
 * el token del administrador va en la cabecera, la respuesta se aplana, la caché de 60 s evita
 * pedirla de nuevo salvo «Actualizar», y cualquier fallo deja al usuario el mismo mensaje.
 */

import { appConfig } from '../../../config/app.config';
import {
  MOTIVO_SIN_AUTH,
  RolesAuthCentralClient,
  VIGENCIA_CACHE_MS,
} from './roles-auth-central.client';

const RESPUESTA_AUTH = [
  {
    subsystemId: 9,
    subsystem: 'Ejecución',
    roles: [{ id: 117, name: 'Ejecución (Dev) - Dir. Metrop. de Ejecución' }],
  },
  {
    subsystemId: 11,
    subsystem: 'SIGOC',
    roles: [
      { id: 122, name: 'Transporte - Operativos Conductor' },
      { id: 126, name: 'Transporte - Aprobador Operativos' },
    ],
  },
];

const respuesta = (cuerpo: unknown, estado = 200): Response =>
  new Response(JSON.stringify(cuerpo), {
    status: estado,
    headers: { 'Content-Type': 'application/json' },
  });

describe('RolesAuthCentralClient', () => {
  const urlOriginal = appConfig.sesion.urlApiAuth;
  let fetchSimulado: jest.SpyInstance;

  beforeEach(() => {
    appConfig.sesion.urlApiAuth = 'http://auth.prueba';
    fetchSimulado = jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(respuesta(RESPUESTA_AUTH));
  });

  afterEach(() => {
    appConfig.sesion.urlApiAuth = urlOriginal;
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  it('pide /roles/bySubsystem con el token del administrador y aplana los roles', async () => {
    const lectura = await new RolesAuthCentralClient().listar('abc');

    expect(fetchSimulado).toHaveBeenCalledWith(
      'http://auth.prueba/roles/bySubsystem',
      expect.objectContaining({
        headers: expect.objectContaining({
          Authorization: 'Bearer abc',
        }) as unknown,
      }),
    );
    expect(lectura).toEqual({
      disponible: true,
      datos: [
        {
          id: 117,
          nombre: 'Ejecución (Dev) - Dir. Metrop. de Ejecución',
          subsistemaId: 9,
        },
        {
          id: 122,
          nombre: 'Transporte - Operativos Conductor',
          subsistemaId: 11,
        },
        {
          id: 126,
          nombre: 'Transporte - Aprobador Operativos',
          subsistemaId: 11,
        },
      ],
    });
  });

  it('guarda la lista 60 s; «Actualizar» la vuelve a pedir', async () => {
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] });
    const cliente = new RolesAuthCentralClient();

    await cliente.listar('abc');
    await cliente.buscar('abc', 126);
    expect(fetchSimulado).toHaveBeenCalledTimes(1);

    await cliente.listar('abc', true);
    expect(fetchSimulado).toHaveBeenCalledTimes(2);

    jest.advanceTimersByTime(VIGENCIA_CACHE_MS + 1);
    await cliente.listar('abc');
    expect(fetchSimulado).toHaveBeenCalledTimes(3);
  });

  it('buscar encuentra por id en cualquier subsistema, o null', async () => {
    const cliente = new RolesAuthCentralClient();

    expect(await cliente.buscar('abc', 117)).toEqual({
      disponible: true,
      datos: expect.objectContaining({ subsistemaId: 9 }) as unknown,
    });
    expect(await cliente.buscar('abc', 999)).toEqual({
      disponible: true,
      datos: null,
    });
  });

  it.each([
    [
      'Auth rechaza el token',
      () => respuesta({ message: 'Token incorrecto o expirado' }, 500),
    ],
    ['la forma no es la esperada', () => respuesta({ roles: [] })],
  ])(
    'si %s, no disponible con el mensaje para el usuario',
    async (_caso, armar) => {
      fetchSimulado.mockResolvedValue(armar());

      expect(await new RolesAuthCentralClient().listar('abc')).toEqual({
        disponible: false,
        motivo: MOTIVO_SIN_AUTH,
      });
    },
  );

  it('si Auth no responde, el detalle va al registro y no al usuario', async () => {
    fetchSimulado.mockRejectedValue(new Error('connect ECONNREFUSED'));

    const lectura = await new RolesAuthCentralClient().listar('abc');

    expect(lectura).toEqual({ disponible: false, motivo: MOTIVO_SIN_AUTH });
    expect(JSON.stringify(lectura)).not.toContain('ECONNREFUSED');
  });

  it('un fallo no se guarda en caché: el siguiente intento vuelve a preguntar', async () => {
    fetchSimulado.mockRejectedValueOnce(new Error('caído'));
    const cliente = new RolesAuthCentralClient();

    expect((await cliente.listar('abc')).disponible).toBe(false);
    expect((await cliente.listar('abc')).disponible).toBe(true);
  });

  it('sin token de Auth en la sesión, o sin AUTH_API_URL, no llama a Auth', async () => {
    expect((await new RolesAuthCentralClient().listar(null)).disponible).toBe(
      false,
    );
    appConfig.sesion.urlApiAuth = '';
    expect((await new RolesAuthCentralClient().listar('abc')).disponible).toBe(
      false,
    );
    expect(fetchSimulado).not.toHaveBeenCalled();
  });
});
