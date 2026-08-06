/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Operativos
 * Archivo: generador-identificador.service.spec.ts
 * Responsabilidad: Verificar la elección de prefijo (PV-27) y la fecha del código.
 * Desarrollador: Steven Matute
 * Fecha: 2026-08-06
 */

import { AreaPersonal, type FormularioPrefijo } from '@prisma/client';

import { ValidacionError } from '../../../common/errors/errores-dominio';
import type { FormulariosService } from '../../configuracion/application/formularios.service';
import { GeneradorIdentificadorService } from './generador-identificador.service';

const FORMULARIO = { id: 8, nombre: 'INSPECCIONES' };
const JORNADA = new Date(Date.UTC(2026, 6, 31));

const prefijo = (
  texto: string,
  esPredeterminado = false,
  areaAplica: AreaPersonal | null = null,
): FormularioPrefijo =>
  ({
    id: texto.length,
    formularioId: FORMULARIO.id,
    prefijo: texto,
    areaAplica,
    esPredeterminado,
  }) as FormularioPrefijo;

const armar = (prefijos: FormularioPrefijo[]) => {
  const obtenerPrefijos = jest.fn().mockResolvedValue(prefijos);

  return {
    servicio: new GeneradorIdentificadorService({
      obtenerPrefijos,
    } as unknown as FormulariosService),
    obtenerPrefijos,
  };
};

describe('GeneradorIdentificadorService · composición', () => {
  it('compone el identificador con la forma de los mockups aprobados', async () => {
    const { servicio } = armar([prefijo('ICNECU')]);

    const identificador = await servicio.generar(FORMULARIO, 1, JORNADA);

    expect(identificador).toBe('ICNECU-001-31-JUL-2026');
  });

  it('rellena el secuencial a tres cifras', async () => {
    const { servicio } = armar([prefijo('ICNECU')]);

    expect(await servicio.generar(FORMULARIO, 7, JORNADA)).toContain('-007-');
    expect(await servicio.generar(FORMULARIO, 42, JORNADA)).toContain('-042-');
    expect(await servicio.generar(FORMULARIO, 999, JORNADA)).toContain('-999-');
  });

  it('usa el DÍA DE LA JORNADA y no el día anterior', async () => {
    // `cuad_fecha` es una fecha de calendario en UTC. Leída con los captadores locales
    // en Quito -UTC-5- sería el día anterior, y ese código se imprime en la matriz.
    const { servicio } = armar([prefijo('PMO')]);

    const identificador = await servicio.generar(
      FORMULARIO,
      1,
      new Date(Date.UTC(2026, 7, 1)),
    );

    expect(identificador).toBe('PMO-001-01-AGO-2026');
  });

  it('el primer día del año no se desplaza al año anterior', async () => {
    const { servicio } = armar([prefijo('PMO')]);

    const identificador = await servicio.generar(
      FORMULARIO,
      1,
      new Date(Date.UTC(2027, 0, 1)),
    );

    expect(identificador).toBe('PMO-001-01-ENE-2027');
  });

  it('rechaza un secuencial fuera del rango de tres cifras', async () => {
    const { servicio } = armar([prefijo('PMO')]);

    await expect(servicio.generar(FORMULARIO, 1000, JORNADA)).rejects.toThrow(
      ValidacionError,
    );
    await expect(servicio.generar(FORMULARIO, 0, JORNADA)).rejects.toThrow(
      ValidacionError,
    );
  });
});

describe('GeneradorIdentificadorService · elección del prefijo (PV-27)', () => {
  it('con un solo prefijo, usa ese', async () => {
    const { servicio } = armar([prefijo('ICNECU')]);

    expect(await servicio.generar(FORMULARIO, 1, JORNADA)).toContain('ICNECU-');
  });

  it('con varios, usa el marcado como predeterminado', async () => {
    const { servicio } = armar([
      prefijo('IT', false, AreaPersonal.TECNICO),
      prefijo('IG', true, AreaPersonal.GENERAL),
    ]);

    expect(await servicio.generar(FORMULARIO, 1, JORNADA)).toContain('IG-');
  });

  it('con varios y ninguno predeterminado, se DETIENE nombrando el formulario', async () => {
    // No se elige por orden alfabético: produciría un código institucional que no
    // significa lo que aparenta. El criterio real es PV-27, y falta.
    const { servicio } = armar([
      prefijo('IT', false, AreaPersonal.TECNICO),
      prefijo('IG', false, AreaPersonal.GENERAL),
    ]);

    const fallo: unknown = await servicio
      .generar(FORMULARIO, 1, JORNADA)
      .catch((error: unknown) => error);

    expect(fallo).toBeInstanceOf(ValidacionError);
    expect((fallo as ValidacionError).message).toContain('INSPECCIONES');
    expect((fallo as ValidacionError).message).toContain('predeterminado');
  });

  it('sin ningún prefijo configurado, también se detiene', async () => {
    const { servicio } = armar([]);

    const fallo: unknown = await servicio
      .generar(FORMULARIO, 1, JORNADA)
      .catch((error: unknown) => error);

    expect(fallo).toBeInstanceOf(ValidacionError);
    expect((fallo as ValidacionError).message).toContain('administrador');
  });

  it('consulta los prefijos por el identificador del formulario', async () => {
    const { servicio, obtenerPrefijos } = armar([prefijo('PMO')]);

    await servicio.generar(FORMULARIO, 1, JORNADA);

    expect(obtenerPrefijos).toHaveBeenCalledWith(8);
  });
});
