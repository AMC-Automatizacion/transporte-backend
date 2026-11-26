/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Campana de notificaciones
 * Archivo: retencion-notificaciones.service.spec.ts
 * Responsabilidad: Fijar que el job diario usa los días del parámetro de retención y corre a las
 *   03:00 de Quito.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-19
 *
 * Que conserve los pendientes de acción y no toque el Historial lo fija
 * `notificaciones.service.spec.ts`, con el repositorio real sobre la tabla en memoria.
 */

import type { LoggerService } from '../../../common/logger/logger.service';
import { hastaLaProximaCorrida } from '../../../common/utilidades/proxima-corrida';
import type { NotificacionesRepository } from '../infrastructure/notificaciones.repository';
import type { NotificacionesService } from './notificaciones.service';
import {
  HORA_DE_RETENCION,
  limiteDeRetencion,
  RetencionNotificacionesService,
} from './retencion-notificaciones.service';

const UN_DIA = 24 * 60 * 60 * 1000;
const HORA = 60 * 60 * 1000;
const AHORA = new Date('2026-11-19T15:00:00.000Z');

describe('RetencionNotificacionesService (2026-11-23)', () => {
  it('borra con el límite de los días del parámetro (30)', async () => {
    const borrarVencidas = jest.fn(() => Promise.resolve(3));
    const servicio = new RetencionNotificacionesService(
      { borrarVencidas } as unknown as NotificacionesRepository,
      {
        retencionDias: () => Promise.resolve(30),
      } as unknown as NotificacionesService,
      { log: jest.fn(), error: jest.fn() } as unknown as LoggerService,
    );

    expect(await servicio.borrarVencidas(AHORA)).toBe(3);
    expect(borrarVencidas).toHaveBeenCalledWith(
      new Date(AHORA.getTime() - 30 * UN_DIA),
    );
    expect(limiteDeRetencion(AHORA, 30)).toEqual(
      new Date('2026-10-20T15:00:00.000Z'),
    );
  });

  it('corre a las 03:00 de Quito: antes, ese día; después, el siguiente', () => {
    // 02:00 en Quito = 07:00 UTC → falta 1 h.
    expect(
      hastaLaProximaCorrida(
        new Date('2026-11-19T07:00:00.000Z'),
        HORA_DE_RETENCION,
      ),
    ).toBe(HORA);
    // 10:00 en Quito = 15:00 UTC → faltan 17 h.
    expect(hastaLaProximaCorrida(AHORA, HORA_DE_RETENCION)).toBe(17 * HORA);
  });
});
