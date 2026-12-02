/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Identidad y acceso
 * Archivo: ventana-jornada.service.spec.ts
 * Responsabilidad: Verificar a quién rige el cierre por jornada y qué error produce.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-12-01
 */

import { RolDepartamental, type VentanaCarga } from '@prisma/client';

import { ejecutarConContexto } from '../../contexto/contexto-peticion';
import { JornadaCerradaError } from '../../errors/errores-dominio';
import type { VentanaCargaRepository } from '../infrastructure/ventana-carga.repository';
import { VentanaJornadaService } from './ventana-jornada.service';

const CIERRE_1346 = {
  activo: true,
  tipo: 'DIARIO',
  horaCierre: '13:46',
  zonaHoraria: 'America/Guayaquil',
} as VentanaCarga;

/** 14H00 del 1 de diciembre en Quito: la jornada del 2 ya cerró. */
const UNO_DIC_14H = new Date('2026-12-01T14:00:00-05:00');

const armar = () => {
  const buscarPorRol = jest.fn().mockResolvedValue(CIERRE_1346);
  const servicio = new VentanaJornadaService({
    buscarPorRol,
  } as unknown as VentanaCargaRepository);
  return { servicio, buscarPorRol };
};

const conRol = <T>(
  rolActivo: RolDepartamental | undefined,
  operacion: () => Promise<T>,
): Promise<T> =>
  ejecutarConContexto(
    { correlacionId: 'c', metodo: 'POST', ruta: '/operativos', rolActivo },
    operacion,
  );

describe('VentanaJornadaService', () => {
  it('el departamento que registra recibe la jornada cerrada con su cierre', async () => {
    const { servicio } = armar();

    const cerrada = await conRol(RolDepartamental.DMIP_OPERATIVOS, () =>
      servicio.cerradaParaLaPeticion('2026-12-02', UNO_DIC_14H),
    );

    expect(cerrada).toMatchObject({
      fecha: '2026-12-02',
      abierta: false,
      fechaCierre: '2026-12-01',
    });
  });

  it('la misma hora no cierra la jornada siguiente', async () => {
    const { servicio } = armar();

    await expect(
      conRol(RolDepartamental.DMIP_OPERATIVOS, () =>
        servicio.cerradaParaLaPeticion('2026-12-03', UNO_DIC_14H),
      ),
    ).resolves.toBeNull();
  });

  it.each([RolDepartamental.DAF, RolDepartamental.DIRECTOR, undefined])(
    'a %s no le rige: ni lee la ventana',
    async (rol) => {
      const { servicio, buscarPorRol } = armar();

      await expect(
        conRol(rol, () =>
          servicio.cerradaParaLaPeticion('2026-12-02', UNO_DIC_14H),
        ),
      ).resolves.toBeNull();
      expect(buscarPorRol).not.toHaveBeenCalled();
    },
  );

  it('la próxima fecha abierta después del cierre de hoy es pasado mañana', async () => {
    const { servicio } = armar();

    const proxima = await servicio.proximaAbierta(
      RolDepartamental.DMIT_INSTRUCTOR,
      UNO_DIC_14H,
    );

    expect(proxima.fecha).toBe('2026-12-03');
    expect(proxima.cierre?.toISOString()).toBe('2026-12-02T18:46:00.000Z');
  });

  it('el error es un 409 JORNADA_CERRADA con el mensaje para el funcionario', async () => {
    const { servicio } = armar();
    const estado = await servicio.estado(
      RolDepartamental.DMIP_INSPECCIONES,
      '2026-12-02',
      UNO_DIC_14H,
    );

    const error = servicio.error(estado);

    expect(error).toBeInstanceOf(JornadaCerradaError);
    expect(error.statusCode).toBe(409);
    expect(error.code).toBe('JORNADA_CERRADA');
    expect(error.message).toBe(
      'La jornada del 2 de diciembre cerró el 1 de diciembre a la 1:46 PM.',
    );
    expect(error.details).toEqual({
      fecha: '2026-12-02',
      cierre: '2026-12-01T18:46:00.000Z',
      horaCierre: '13:46',
    });
  });
});
