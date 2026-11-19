/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Campana de notificaciones
 * Archivo: retencion-notificaciones.service.spec.ts
 * Responsabilidad: Fijar que el job diario borra los avisos de más de 90 días y corre a las 03:00
 *   de Quito.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-19
 */

import type { LoggerService } from '../../../common/logger/logger.service';
import { hastaLaProximaCorrida } from '../../../common/utilidades/proxima-corrida';
import type { NotificacionesRepository } from '../infrastructure/notificaciones.repository';
import {
  HORA_DE_RETENCION,
  limiteDeRetencion,
  RetencionNotificacionesService,
} from './retencion-notificaciones.service';

const UN_DIA = 24 * 60 * 60 * 1000;
const HORA = 60 * 60 * 1000;
const AHORA = new Date('2026-11-19T15:00:00.000Z');

describe('RetencionNotificacionesService (2026-11-19)', () => {
  it('borra lo creado hace más de 90 días y conserva lo de 89', async () => {
    const creadas = [
      new Date(AHORA.getTime() - 91 * UN_DIA),
      new Date(AHORA.getTime() - 90 * UN_DIA - 1),
      new Date(AHORA.getTime() - 89 * UN_DIA),
      new Date(AHORA.getTime() - UN_DIA),
    ];
    const borrarAnterioresA = jest.fn((limite: Date) =>
      Promise.resolve(creadas.filter((c) => c < limite).length),
    );
    const servicio = new RetencionNotificacionesService(
      { borrarAnterioresA } as unknown as NotificacionesRepository,
      { log: jest.fn(), error: jest.fn() } as unknown as LoggerService,
    );

    expect(await servicio.borrarVencidas(AHORA)).toBe(2);
    expect(borrarAnterioresA).toHaveBeenCalledWith(
      new Date(AHORA.getTime() - 90 * UN_DIA),
    );
    expect(limiteDeRetencion(AHORA)).toEqual(
      new Date('2026-08-21T15:00:00.000Z'),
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
