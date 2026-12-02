/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Identidad y acceso
 * Archivo: ventana-carga.guard.spec.ts
 * Responsabilidad: Verificar que el 423 de la guarda lleva el horario CALCULADO, no el texto libre.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-10-06
 */

import type { ExecutionContext } from '@nestjs/common';
import type { VentanaCarga } from '@prisma/client';

import {
  ejecutarConContexto,
  obtenerContexto,
} from '../../contexto/contexto-peticion';
import { VentanaCerradaError } from '../../errors/errores-dominio';
import type { VentanaCargaEvaluador } from '../application/ventana-carga.evaluador';
import type { VentanaCargaRepository } from '../infrastructure/ventana-carga.repository';
import { VentanaCargaGuard } from './ventana-carga.guard';

const fila = (
  rol: string,
  horaApertura: string | null,
  horaCierre: string | null,
  mensajeCierre: string,
): VentanaCarga =>
  ({
    id: 1,
    rol,
    tipo: 'DIARIO',
    diaApertura: null,
    horaApertura,
    diaCierre: null,
    horaCierre,
    zonaHoraria: 'America/Guayaquil',
    mensajeCierre,
    activo: true,
  }) as VentanaCarga;

const VIEJO =
  'La ventana de asignación de transporte va de 15H00 a 16H30. Fuera de ese intervalo no se puede asignar.';
const DAF = fila('DAF', '18:25', '18:28', VIEJO);
const TODAS = [
  fila('DMIP_OPERATIVOS', null, '18:25', 'cerró a las 15H00'),
  fila('DMIP_INSPECCIONES', null, '18:25', 'cerró a las 15H00'),
  fila('DMIT_INSTRUCTOR', null, '18:25', 'cerró a las 15H00'),
  DAF,
];

const contexto = (metodo: string): ExecutionContext =>
  ({
    switchToHttp: () => ({
      getRequest: () => ({
        method: metodo,
        user: { rol: 'DAF', roles: ['DAF'] },
      }),
    }),
  }) as unknown as ExecutionContext;

const armar = (puedeEscribir: boolean) =>
  new VentanaCargaGuard(
    {
      buscarPorRol: jest.fn().mockResolvedValue(DAF),
      listar: jest.fn().mockResolvedValue(TODAS),
      // Sin jornada devuelta: la ventana cerrada responde como siempre (2026-11-12).
      hayJornadaDevuelta: jest.fn().mockResolvedValue(false),
    } as unknown as VentanaCargaRepository,
    {
      evaluar: jest.fn().mockReturnValue({
        puedeEscribir,
        horaCierre: '18:28',
        horaApertura: '18:25',
      }),
    } as unknown as VentanaCargaEvaluador,
  );

describe('VentanaCargaGuard · 423 con el horario calculado (2026-10-06)', () => {
  it('cerrada: el mensaje sale de las horas reales y nunca del texto libre viejo', async () => {
    const guarda = armar(false);
    const intento = guarda.canActivate(contexto('POST'));

    await expect(intento).rejects.toBeInstanceOf(VentanaCerradaError);
    const error = (await intento.catch(
      (e: unknown) => e,
    )) as VentanaCerradaError;
    expect(error.message).toContain('18H25');
    expect(error.message).toContain('cuando cierra el registro de operativos');
    expect(error.message).not.toContain('15H00');
    expect(error.details).toMatchObject({
      horarioTexto:
        'La ventana de asignación de transporte abre a las 18H25, cuando cierra el registro de operativos, y cierra a las 18H28.',
      notaAdministrador: VIEJO,
    });
  });

  it('abierta o lectura: deja pasar', async () => {
    await expect(armar(true).canActivate(contexto('POST'))).resolves.toBe(true);
    await expect(armar(false).canActivate(contexto('GET'))).resolves.toBe(true);
  });
});

/** 2026-10-07: el mensaje del administrador, con sus marcadores resueltos. */
describe('VentanaCargaGuard · mensaje con marcadores (2026-10-07)', () => {
  const conMarcadores = fila(
    'DAF',
    '18:25',
    '18:28',
    'La asignación va de {apertura} a {cierre}. Fuera de ese intervalo no se asigna.',
  );
  const guarda = (finDeSemana = false) =>
    new VentanaCargaGuard(
      {
        buscarPorRol: jest.fn().mockResolvedValue(conMarcadores),
        listar: jest
          .fn()
          .mockResolvedValue([...TODAS.slice(0, 3), conMarcadores]),
        hayJornadaDevuelta: jest.fn().mockResolvedValue(false),
      } as unknown as VentanaCargaRepository,
      {
        evaluar: jest
          .fn()
          .mockReturnValue({ puedeEscribir: false, finDeSemana }),
      } as unknown as VentanaCargaEvaluador,
    );

  it('el 423 muestra el mensaje con las horas reales en lugar de los marcadores', async () => {
    const error = (await guarda()
      .canActivate(contexto('POST'))
      .catch((e: unknown) => e)) as VentanaCerradaError;
    expect(error.message).toBe(
      'La asignación va de 18H25 a 18H28. Fuera de ese intervalo no se asigna.',
    );
  });

  it('el fin de semana de una LABORABLE lo dice', async () => {
    const error = (await guarda(true)
      .canActivate(contexto('POST'))
      .catch((e: unknown) => e)) as VentanaCerradaError;
    expect(error.message).toContain('solo abre de lunes a viernes');
  });
});

/*
  DEVUELTO REABRE LA EDICIÓN (2026-11-12). Con la ventana cerrada, si el departamento tiene una
  jornada devuelta por su Aprobador, la guarda deja pasar y marca la petición: el servicio admite
  luego solo esa jornada (`AprobacionJornadaService.exigirEditable`).
*/
describe('VentanaCargaGuard · la jornada devuelta reabre la edición', () => {
  const conDevolucion = (devuelta: boolean) =>
    new VentanaCargaGuard(
      {
        buscarPorRol: jest.fn().mockResolvedValue(TODAS[0]),
        listar: jest.fn().mockResolvedValue(TODAS),
        hayJornadaDevuelta: jest.fn().mockResolvedValue(devuelta),
      } as unknown as VentanaCargaRepository,
      {
        evaluar: jest.fn().mockReturnValue({
          puedeEscribir: false,
          horaCierre: '18:25',
          horaApertura: null,
        }),
      } as unknown as VentanaCargaEvaluador,
    );

  it('con una jornada devuelta deja pasar y marca la petición', async () => {
    const marcada = await ejecutarConContexto(
      { correlacionId: 'c', metodo: 'POST', ruta: '/operativos' },
      async () => {
        await conDevolucion(true).canActivate(contexto('POST'));
        return obtenerContexto()?.ventanaPorDevolucion;
      },
    );
    expect(marcada).toBe(true);
  });

  it('sin devolución, la ventana cerrada sigue siendo un 423', async () => {
    await expect(
      conDevolucion(false).canActivate(contexto('POST')),
    ).rejects.toBeInstanceOf(VentanaCerradaError);
  });
});

/*
  RN-56 POR JORNADA (2026-12-01). El cierre de los tres departamentos que registran ya no es de
  esta guarda: depende de la fecha de la escritura y lo comprueba `CuadroDiarioService`.
*/
describe('VentanaCargaGuard · los departamentos que registran', () => {
  const peticionDe = (rol: string): ExecutionContext =>
    ({
      switchToHttp: () => ({
        getRequest: () => ({ method: 'POST', user: { rol, roles: [rol] } }),
      }),
    }) as unknown as ExecutionContext;

  it.each(['DMIP_OPERATIVOS', 'DMIP_INSPECCIONES', 'DMIT_INSTRUCTOR'])(
    '%s pasa aunque su hora de cierre ya haya llegado, sin leer la ventana',
    async (rol) => {
      const buscarPorRol = jest.fn().mockResolvedValue(TODAS[0]);
      const evaluar = jest.fn().mockReturnValue({ puedeEscribir: false });
      const guarda = new VentanaCargaGuard(
        {
          buscarPorRol,
          listar: jest.fn().mockResolvedValue(TODAS),
          hayJornadaDevuelta: jest.fn().mockResolvedValue(false),
        } as unknown as VentanaCargaRepository,
        { evaluar } as unknown as VentanaCargaEvaluador,
      );

      await expect(guarda.canActivate(peticionDe(rol))).resolves.toBe(true);
      expect(buscarPorRol).not.toHaveBeenCalled();
      expect(evaluar).not.toHaveBeenCalled();
    },
  );
});
