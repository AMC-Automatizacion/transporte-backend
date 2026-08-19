/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Identidad y acceso
 * Archivo: token-sesion.spec.ts
 * Responsabilidad: Verificar la firma, el vencimiento y las comprobaciones del token.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-08-17
 *
 * SE PRUEBAN DECISIONES, NO MECANISMO. No se comprueba que `jsonwebtoken` sepa firmar:
 * se comprueba lo que este módulo DECIDE aceptar y rechazar, que es donde puede haber
 * un agujero. Los tres casos que importan son el algoritmo `none`, el token de tipo
 * `login` y el subsistema ajeno.
 */

import { Logger } from '@nestjs/common';
import jwt from 'jsonwebtoken';
import { RolDepartamental } from '@prisma/client';

import { appConfig } from '../../config/app.config';
import {
  firmarSesion,
  TokenInvalidoError,
  verificarSesion,
  verificarTokenDeAuth,
  type ContenidoSesion,
} from './token-sesion';

const CLAVE_PROPIA = 'clave-de-pruebas-del-modulo';
const CLAVE_AUTH = 'clave-de-pruebas-de-auth-central';

const PERFIL: ContenidoSesion = {
  usuarioId: 7,
  rol: RolDepartamental.DAF,
  nombre: 'Analista de Transportes',
  funcionarioId: 150,
  usuarioAuth: 'daf.transportes',
};

/** Token de sesión tal como lo firma Auth central. Ver PLAN_INTEGRACION_AUTH.md §1.3. */
const tokenDeAuth = (
  cambios: Record<string, unknown> = {},
  clave = CLAVE_AUTH,
): string =>
  jwt.sign(
    {
      userId: 42,
      tokenType: 'session',
      sessionId: 'sesion-abc',
      subsystemId: 9,
      roleIds: [3, 5],
      ...cambios,
    },
    clave,
    { algorithm: 'HS256', expiresIn: 600 },
  );

describe('token-sesion', () => {
  const original = { ...appConfig.sesion };

  beforeEach(() => {
    appConfig.sesion.secretoPropio = CLAVE_PROPIA;
    appConfig.sesion.secretoAuth = CLAVE_AUTH;
    appConfig.sesion.subsistemaIdAuth = 9;
    appConfig.sesion.vigenciaSegundos = 600;
  });

  afterEach(() => {
    Object.assign(appConfig.sesion, original);
    jest.restoreAllMocks();
  });

  describe('el token propio', () => {
    it('conserva la identidad de ida y vuelta', () => {
      expect(verificarSesion(firmarSesion(PERFIL))).toMatchObject(PERFIL);
    });

    it('conserva el enlace con la ficha de personal, que es lo que sostiene P-06', () => {
      expect(verificarSesion(firmarSesion(PERFIL)).funcionarioId).toBe(150);
    });

    it('admite que no haya ficha de personal: Dirección y administración no salen a operativos', () => {
      const sinFicha = { ...PERFIL, funcionarioId: null };
      expect(verificarSesion(firmarSesion(sinFicha)).funcionarioId).toBeNull();
    });

    it('rechaza un token firmado con otra clave', () => {
      const ajeno = jwt.sign({ ...PERFIL }, 'otra-clave-cualquiera', {
        algorithm: 'HS256',
      });
      expect(() => verificarSesion(ajeno)).toThrow(TokenInvalidoError);
    });

    it('rechaza un token vencido', () => {
      const vencido = jwt.sign({ ...PERFIL }, CLAVE_PROPIA, {
        algorithm: 'HS256',
        expiresIn: -60,
      });
      expect(() => verificarSesion(vencido)).toThrow(TokenInvalidoError);
    });

    /**
     * El fallo clásico de las bibliotecas de JWT: sin declarar los algoritmos
     * admitidos, un token con la cabecera `alg: none` y sin firma se acepta como
     * válido. Cualquiera podría entonces declararse DIRECTOR.
     */
    it('rechaza un token sin firma que dice usar el algoritmo «none»', () => {
      const enBase64 = (valor: object) =>
        Buffer.from(JSON.stringify(valor)).toString('base64url');
      const sinFirma = `${enBase64({ alg: 'none', typ: 'JWT' })}.${enBase64({
        ...PERFIL,
        rol: RolDepartamental.DIRECTOR,
      })}.`;

      expect(() => verificarSesion(sinFirma)).toThrow(TokenInvalidoError);
    });

    /**
     * `aud` y `iss` los exige el contrato compartido, y cierran un paso real: varios
     * modulos de la AMC pueden compartir dominio, y una cookie de dominio viaja a todos.
     * Sin `aud`, el token de otro modulo firmado con la misma clave seria aceptado aqui.
     */
    it('rechaza un token propio emitido para otro modulo', () => {
      const ajeno = jwt.sign({ ...PERFIL }, CLAVE_PROPIA, {
        algorithm: 'HS256',
        expiresIn: 600,
        issuer: 'otro-backend',
        audience: 'OTRO_MODULO',
      });

      expect(() => verificarSesion(ajeno)).toThrow(TokenInvalidoError);
    });

    it('rechaza un token propio sin emisor ni destinatario', () => {
      const sinSello = jwt.sign({ ...PERFIL }, CLAVE_PROPIA, {
        algorithm: 'HS256',
        expiresIn: 600,
      });

      expect(() => verificarSesion(sinSello)).toThrow(TokenInvalidoError);
    });

    it('exige que la clave esté configurada, y lo dice nombrando la variable', () => {
      appConfig.sesion.secretoPropio = '';
      expect(() => firmarSesion(PERFIL)).toThrow(/SESSION_JWT_SECRET/);
    });
  });

  describe('el token de Auth central', () => {
    it('acepta una sesión del subsistema propio', () => {
      const contenido = verificarTokenDeAuth(tokenDeAuth());
      expect(contenido.userId).toBe(42);
      expect(contenido.sessionId).toBe('sesion-abc');
      expect(contenido.roleIds).toEqual([3, 5]);
    });

    /**
     * Auth emite también tokens de tipo `login`, que solo sirven para elegir subsistema
     * en `POST /auth/role`. No acreditan una sesión y no deben abrir el módulo.
     */
    it('rechaza un token de tipo «login»', () => {
      expect(() =>
        verificarTokenDeAuth(tokenDeAuth({ tokenType: 'login' })),
      ).toThrow(TokenInvalidoError);
    });

    /**
     * La comprobación que la guía de integración no pide y que cierra un agujero real:
     * sin ella, un `redirectCode` emitido para Timbre —subsistema 2— se canjearía
     * contra el Cuadro de Colores.
     */
    it('rechaza una sesión emitida para otro subsistema', () => {
      expect(() =>
        verificarTokenDeAuth(tokenDeAuth({ subsystemId: 2 })),
      ).toThrow(/no al Cuadro de Colores/);
    });

    it('sin subsistema configurado no comprueba el origen, y el arranque ya lo advirtió', () => {
      appConfig.sesion.subsistemaIdAuth = 0;
      expect(verificarTokenDeAuth(tokenDeAuth({ subsystemId: 2 })).userId).toBe(
        42,
      );
    });

    it('rechaza un token firmado con una clave que no es la de Auth', () => {
      expect(() => verificarTokenDeAuth(tokenDeAuth({}, 'impostora'))).toThrow(
        TokenInvalidoError,
      );
    });

    it('rechaza un token sin usuario', () => {
      expect(() =>
        verificarTokenDeAuth(tokenDeAuth({ userId: undefined })),
      ).toThrow(/no identifica al usuario/);
    });

    /**
     * EL AUTH DESPLEGADO VA POR DETRÁS DEL REPOSITORIO. Comprobado el 2026-08-17 contra
     * 172.20.136.127:10004: sus tokens de sesión traen solo `{userId, iat, exp}`.
     * Exigir `tokenType` y `subsystemId` dejaría la integración inservible contra el
     * único Auth que hay hoy, así que se aceptan ausentes y se advierte.
     */
    describe('contra la versión desplegada, que firma menos reclamaciones', () => {
      const comoElDesplegado = (): string =>
        jwt.sign({ userId: 3 }, CLAVE_AUTH, {
          algorithm: 'HS256',
          expiresIn: 600,
        });

      it('acepta un token con solo `userId`', () => {
        expect(verificarTokenDeAuth(comoElDesplegado()).userId).toBe(3);
      });

      it('avisa de que no puede distinguir una sesión de un token de login', () => {
        const aviso = jest.spyOn(Logger.prototype, 'warn').mockImplementation();
        verificarTokenDeAuth(comoElDesplegado());
        expect(aviso).toHaveBeenCalledWith(
          expect.stringContaining('tokenType'),
        );
      });

      it('avisa de que no puede comprobar el subsistema', () => {
        const aviso = jest.spyOn(Logger.prototype, 'warn').mockImplementation();
        verificarTokenDeAuth(comoElDesplegado());
        expect(aviso).toHaveBeenCalledWith(
          expect.stringContaining('subsystemId'),
        );
      });

      it('no avisa del subsistema si tampoco se configuró cuál esperar', () => {
        appConfig.sesion.subsistemaIdAuth = 0;
        const aviso = jest.spyOn(Logger.prototype, 'warn').mockImplementation();
        verificarTokenDeAuth(comoElDesplegado());
        expect(aviso).not.toHaveBeenCalledWith(
          expect.stringContaining('subsystemId'),
        );
      });

      /** Lo que NO se relaja: si el token declara el tipo, tiene que ser una sesión. */
      it('sigue rechazando un `tokenType` declarado que no sea «session»', () => {
        expect(() =>
          verificarTokenDeAuth(tokenDeAuth({ tokenType: 'login' })),
        ).toThrow(TokenInvalidoError);
      });
    });

    /**
     * Las dos claves son distintas a propósito. Si el módulo verificara los tokens de
     * Auth con su propia clave, aceptaría como sesión de Auth cualquier token que él
     * mismo hubiera firmado.
     */
    it('no acepta con la clave de Auth un token firmado por este módulo', () => {
      expect(() => verificarTokenDeAuth(firmarSesion(PERFIL))).toThrow(
        TokenInvalidoError,
      );
    });
  });
});
