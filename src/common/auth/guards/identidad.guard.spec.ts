/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Identidad y acceso
 * Archivo: identidad.guard.spec.ts
 * Responsabilidad: Verificar la resolución de identidad y el aislamiento del modo
 *                  provisional.
 * Desarrollador: Steven Matute
 * Fecha: 2026-08-05
 */

import { UnauthorizedException } from '@nestjs/common';
import { RolDepartamental } from '@prisma/client';

import { appConfig } from '../../../config/app.config';
import {
  ejecutarConContexto,
  obtenerContexto,
} from '../../contexto/contexto-peticion';
import { CABECERA_USUARIO_PRUEBA, IdentidadGuard } from './identidad.guard';
import type { UsuarioAutenticado } from '../interfaces/usuario-autenticado.interface';

interface PeticionSimulada {
  headers: Record<string, string | string[] | undefined>;
  user?: UsuarioAutenticado;
}

const contextoCon = (peticion: PeticionSimulada) =>
  ({
    switchToHttp: () => ({ getRequest: () => peticion }),
  }) as never;

describe('IdentidadGuard', () => {
  const guarda = new IdentidadGuard();
  const modoOriginal = appConfig.modoIdentidadProvisional;

  afterEach(() => {
    appConfig.modoIdentidadProvisional = modoOriginal;
  });

  describe('con el modo provisional activo', () => {
    beforeEach(() => {
      appConfig.modoIdentidadProvisional = true;
    });

    it('resuelve la identidad desde la cabecera de pruebas', () => {
      const peticion: PeticionSimulada = {
        headers: { [CABECERA_USUARIO_PRUEBA]: '4' },
      };

      expect(guarda.canActivate(contextoCon(peticion))).toBe(true);
      expect(peticion.user?.usuarioId).toBe(4);
      expect(peticion.user?.rol).toBe(RolDepartamental.DAF);
    });

    it('el rol lo decide el servidor, no la petición', () => {
      // El cliente dice ser el usuario 1, que es DMIP Operativos. Aunque intente
      // declararse DIRECTOR por cabecera, el rol sale del catálogo del servidor.
      const peticion: PeticionSimulada = {
        headers: { [CABECERA_USUARIO_PRUEBA]: '1', 'x-rol': 'DIRECTOR' },
      };

      guarda.canActivate(contextoCon(peticion));
      expect(peticion.user?.rol).toBe(RolDepartamental.DMIP_OPERATIVOS);
    });

    it('rellena `roles` para que el RolesGuard heredado funcione sin tocarlo', () => {
      const peticion: PeticionSimulada = {
        headers: { [CABECERA_USUARIO_PRUEBA]: '5' },
      };
      guarda.canActivate(contextoCon(peticion));
      expect(peticion.user?.roles).toEqual([RolDepartamental.DIRECTOR]);
    });

    it('deja la identidad en el contexto, para el registro y la auditoría', () => {
      const peticion: PeticionSimulada = {
        headers: { [CABECERA_USUARIO_PRUEBA]: '6' },
      };

      ejecutarConContexto(
        { correlacionId: 'c-1', metodo: 'POST', ruta: '/x' },
        () => {
          guarda.canActivate(contextoCon(peticion));
          expect(obtenerContexto()?.usuarioId).toBe(6);
          expect(obtenerContexto()?.rol).toBe(RolDepartamental.ADMINISTRADOR);
        },
      );
    });

    it('rechaza sin cabecera', () => {
      expect(() => guarda.canActivate(contextoCon({ headers: {} }))).toThrow(
        UnauthorizedException,
      );
    });

    it('rechaza un identificador que no corresponde a ningún perfil', () => {
      expect(() =>
        guarda.canActivate(
          contextoCon({ headers: { [CABECERA_USUARIO_PRUEBA]: '99' } }),
        ),
      ).toThrow(UnauthorizedException);
    });

    it('rechaza un identificador que no es un número', () => {
      expect(() =>
        guarda.canActivate(
          contextoCon({ headers: { [CABECERA_USUARIO_PRUEBA]: 'director' } }),
        ),
      ).toThrow(UnauthorizedException);
    });
  });

  describe('con el modo provisional desactivado', () => {
    beforeEach(() => {
      appConfig.modoIdentidadProvisional = false;
    });

    it('IGNORA la cabecera de pruebas y responde 401', () => {
      // Es la garantía de RT-05: si la variable queda mal configurada en producción,
      // la cabecera no sirve para suplantar a nadie.
      expect(() =>
        guarda.canActivate(
          contextoCon({ headers: { [CABECERA_USUARIO_PRUEBA]: '5' } }),
        ),
      ).toThrow(UnauthorizedException);
    });
  });
});
