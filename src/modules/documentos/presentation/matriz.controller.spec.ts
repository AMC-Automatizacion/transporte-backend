/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Matriz consolidada
 * Archivo: matriz.controller.spec.ts
 * Responsabilidad: Fijar que la exportación es solo de la Dirección y que pasa el filtro y quién exporta.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-12
 *
 * El 403 lo da `MatrizAccesoGuard`: se prueba que el endpoint la lleva, que rechaza a otro rol
 * aunque tenga el permiso, y que fija el rol activo en la Dirección para quien sí lo es.
 */

import type { ExecutionContext } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { RolDepartamental } from '@prisma/client';
import type { Response } from 'express';

import type { UsuarioAutenticado } from '../../../common/auth/interfaces/usuario-autenticado.interface';
import { AutorizacionError } from '../../../common/errors/errores-dominio';
import { SEMILLA_ROL_PERMISO } from '../../../common/roles/matriz-permisos';
import type { MatrizConsolidadaService } from '../application/matriz-consolidada.service';
import {
  MatrizAccesoGuard,
  MENSAJE_SOLO_DIRECCION_MATRIZ,
} from './matriz-acceso.guard';
import { MatrizController } from './matriz.controller';

const contextoCon = (user: {
  roles: RolDepartamental[];
  rol: RolDepartamental;
}) =>
  ({
    switchToHttp: () => ({ getRequest: () => ({ user }) }),
  }) as unknown as ExecutionContext;

describe('MatrizController · exportar', () => {
  it('otro rol queda fuera con 403, aunque se le haya concedido el permiso', () => {
    let fallo: unknown;
    try {
      new MatrizAccesoGuard().canActivate(
        contextoCon({
          roles: [RolDepartamental.DAF],
          rol: RolDepartamental.DAF,
        }),
      );
    } catch (error) {
      fallo = error;
    }

    expect(fallo).toBeInstanceOf(AutorizacionError);
    expect((fallo as AutorizacionError).statusCode).toBe(403);
    expect((fallo as AutorizacionError).message).toBe(
      MENSAJE_SOLO_DIRECCION_MATRIZ,
    );
  });

  it('a quien tiene varios roles le fija la Dirección como rol activo', () => {
    const user = {
      roles: [RolDepartamental.DAF, RolDepartamental.DIRECTOR],
      rol: RolDepartamental.DAF,
    };

    expect(new MatrizAccesoGuard().canActivate(contextoCon(user))).toBe(true);
    expect(user.rol).toBe(RolDepartamental.DIRECTOR);
  });

  it('pasa el formulario filtrado y quién exporta, y responde con el nombre del servidor', async () => {
    const servicio = {
      exportar: jest.fn().mockResolvedValue({
        contenido: Buffer.from('PK'),
        nombre: 'Matriz_Consolidada_AMC-2026-11-13.xlsx',
        tipo: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      }),
    };
    const cabeceras: Record<string, string> = {};
    const respuesta = {
      setHeader: (nombre: string, valor: string) => {
        cabeceras[nombre] = valor;
      },
    } as unknown as Response;
    const controlador = new MatrizController(
      servicio as unknown as MatrizConsolidadaService,
    );

    await controlador.exportar(
      '2026-11-13',
      'xlsx',
      ' PMO ',
      {
        nombre: 'Lider Franklin',
        rol: RolDepartamental.DIRECTOR,
        roles: [RolDepartamental.DIRECTOR],
      } as UsuarioAutenticado,
      respuesta,
    );

    expect(servicio.exportar).toHaveBeenCalledWith(
      new Date(Date.UTC(2026, 10, 13)),
      'xlsx',
      {
        formulario: 'PMO',
        quien: { nombre: 'Lider Franklin', rol: 'Dirección' },
      },
    );
    expect(cabeceras['Content-Disposition']).toBe(
      'attachment; filename="Matriz_Consolidada_AMC-2026-11-13.xlsx"',
    );
  });
});

/*
  LA MATRIZ ES SOLO DE LA DIRECCIÓN (2026-11-13). El Aprobador la tuvo del 12 al 13-NOV, recortada a
  su departamento; el negocio la retiró. La guarda va en TODO el controlador (ver, PDF y Excel):
  el Aprobador recibe 403 en cada una, y la Dirección pasa y la ve entera.
*/
describe('MatrizController · acceso por rol', () => {
  const seccion = (numero: number, rol: RolDepartamental) => ({
    formulario: {
      numero,
      codigo: `F${numero}`,
      nombre: `FORMULARIO ${numero}`,
      colorFondo: '#EEEEEE',
      colorAcento: '#000000',
      colorNombre: 'gris',
      esPatrulla: false,
      prefijos: [],
      rolDueno: rol,
      roles: [{ rol, acceso: 'ESCRITURA' }],
    },
    responsable: 'X',
    operativos: [],
    filas: [],
    bloques: [],
    evidencia: null,
  });
  const MATRIZ = {
    cuadro: {
      ordenTrabajo: 'AMC-2026-11-13',
      fecha: new Date(Date.UTC(2026, 10, 13)),
      nroSemana: 46,
      anioSemana: 2026,
      estado: 'BORRADOR',
    },
    fechaNatural: 'viernes 13 de noviembre de 2026',
    secciones: [
      seccion(1, RolDepartamental.DMIP_OPERATIVOS),
      seccion(7, RolDepartamental.DMIT_INSTRUCTOR),
    ],
    totales: { operativos: 0, alertas: 0, formulariosSinCarga: 0 },
    flota: null,
    aprobaciones: [],
  };

  /** Lo que respondería la guarda a ese usuario: 200 si pasa, o el código del error. */
  const respuestaDe = (roles: RolDepartamental[]): number => {
    try {
      new MatrizAccesoGuard().canActivate(
        contextoCon({ roles, rol: roles[0] }),
      );
      return 200;
    } catch (error) {
      return (error as AutorizacionError).statusCode;
    }
  };

  it('la guarda cubre consultar, el PDF y el Excel: va en la clase', () => {
    const guardas = Reflect.getMetadata(
      GUARDS_METADATA,
      MatrizController,
    ) as unknown[];
    expect(guardas).toEqual(expect.arrayContaining([MatrizAccesoGuard]));
  });

  it.each([
    RolDepartamental.APROBADOR_DMIP_OPERATIVOS,
    RolDepartamental.APROBADOR_DMIP_INSPECCIONES,
    RolDepartamental.APROBADOR_DMIT_INSTRUCCION,
  ])('el %s recibe 403 en la matriz y en sus exportaciones', (rol) => {
    expect(respuestaDe([rol])).toBe(403);
  });

  it.each([
    RolDepartamental.DMIP_OPERATIVOS,
    RolDepartamental.DMIP_INSPECCIONES,
    RolDepartamental.DMIT_INSTRUCTOR,
    RolDepartamental.DAF,
    RolDepartamental.ADMINISTRADOR_DMIP,
    RolDepartamental.ADMINISTRADOR,
  ])('el %s recibe 403', (rol) => {
    expect(respuestaDe([rol])).toBe(403);
  });

  it('la Dirección recibe 200 y la ve entera, con todos sus formularios', async () => {
    expect(respuestaDe([RolDepartamental.DIRECTOR])).toBe(200);

    const controlador = new MatrizController({
      componer: jest.fn().mockResolvedValue(MATRIZ),
    } as unknown as MatrizConsolidadaService);
    const respuesta = await controlador.consultar('2026-11-13');

    expect(respuesta.secciones.map((s) => s.numero)).toEqual([1, 7]);
  });

  it('el permiso matriz:ver es solo de la Dirección en la semilla', () => {
    expect(SEMILLA_ROL_PERMISO['matriz:ver']).toEqual([
      RolDepartamental.DIRECTOR,
    ]);
  });
});
