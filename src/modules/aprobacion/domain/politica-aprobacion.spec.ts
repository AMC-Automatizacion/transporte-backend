/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Aprobación de la Jornada del Día
 * Archivo: politica-aprobacion.spec.ts
 * Responsabilidad: Fijar todas las transiciones, válidas e inválidas, y lo que bloquea editar.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-12
 */

import { AccionAprobacion, EstadoAprobacion } from '@prisma/client';

import {
  ReglaNegocioError,
  ValidacionError,
} from '../../../common/errors/errores-dominio';
import {
  motivoDeBloqueo,
  textoObservacionesAbiertas,
  transicion,
  type AccionPedida,
} from './politica-aprobacion';

const { BORRADOR, EN_REVISION, DEVUELTO, APROBADO } = EstadoAprobacion;
const SIN = { comentario: null, abiertas: 0 };

describe('transicion · las válidas', () => {
  it.each([
    [BORRADOR, 'enviar', EN_REVISION, AccionAprobacion.ENVIAR],
    [DEVUELTO, 'enviar', EN_REVISION, AccionAprobacion.REENVIAR],
    [EN_REVISION, 'retirar', BORRADOR, AccionAprobacion.RETIRAR],
    [EN_REVISION, 'aprobar', APROBADO, AccionAprobacion.APROBAR],
  ] as const)('%s + %s → %s', (desde, accion, hasta, registro) => {
    expect(transicion(desde, accion, SIN)).toEqual({
      nuevo: hasta,
      accion: registro,
    });
  });

  it('EN_REVISION + devolver (con comentario) → DEVUELTO', () => {
    expect(
      transicion(EN_REVISION, 'devolver', {
        comentario: 'Corrija el punto del PMO',
        abiertas: 0,
      }),
    ).toEqual({ nuevo: DEVUELTO, accion: AccionAprobacion.DEVOLVER });
  });

  it('APROBADO + reabrir (con motivo) → DEVUELTO (2026-11-18)', () => {
    expect(
      transicion(APROBADO, 'reabrir', {
        comentario: 'Operativos de urgencia por el evento del centro',
        abiertas: 0,
      }),
    ).toEqual({ nuevo: DEVUELTO, accion: AccionAprobacion.REABRIR });
  });
});

describe('transicion · las inválidas son 409', () => {
  const invalidas: [EstadoAprobacion, AccionPedida][] = [
    [EN_REVISION, 'enviar'],
    [APROBADO, 'enviar'],
    [BORRADOR, 'retirar'],
    [DEVUELTO, 'retirar'],
    [APROBADO, 'retirar'],
    [BORRADOR, 'aprobar'],
    [DEVUELTO, 'aprobar'],
    [APROBADO, 'aprobar'],
    [BORRADOR, 'devolver'],
    [DEVUELTO, 'devolver'],
    [APROBADO, 'devolver'],
    [BORRADOR, 'reabrir'],
    [EN_REVISION, 'reabrir'],
    [DEVUELTO, 'reabrir'],
  ];

  it.each(invalidas)('%s + %s', (desde, accion) => {
    let fallo: unknown;
    try {
      transicion(desde, accion, { comentario: 'algo', abiertas: 0 });
    } catch (error) {
      fallo = error;
    }
    expect(fallo).toBeInstanceOf(ReglaNegocioError);
    expect((fallo as ReglaNegocioError).statusCode).toBe(409);
    expect((fallo as ReglaNegocioError).code).toBe('TRANSICION_NO_PERMITIDA');
  });
});

describe('transicion · lo que falta o lo que queda pendiente', () => {
  it('reabrir sin motivo es un 400 con el texto de la pantalla', () => {
    for (const comentario of [null, '', '   ']) {
      let fallo: unknown;
      try {
        transicion(APROBADO, 'reabrir', { comentario, abiertas: 0 });
      } catch (error) {
        fallo = error;
      }
      expect(fallo).toBeInstanceOf(ValidacionError);
      expect((fallo as ValidacionError).message).toBe(
        'Escriba el motivo para reabrir la jornada.',
      );
    }
  });

  it('devolver sin comentario es un 400 con el texto de la pantalla', () => {
    for (const comentario of [null, '', '   ']) {
      expect(() =>
        transicion(EN_REVISION, 'devolver', { comentario, abiertas: 0 }),
      ).toThrow(ValidacionError);
    }
    expect(() =>
      transicion(EN_REVISION, 'devolver', { comentario: ' ', abiertas: 0 }),
    ).toThrow('Escriba el motivo para devolver la jornada.');
  });

  it('reenviar con observaciones abiertas es un 409 que dice cuántas', () => {
    let fallo: unknown;
    try {
      transicion(DEVUELTO, 'enviar', { comentario: null, abiertas: 3 });
    } catch (error) {
      fallo = error;
    }
    expect((fallo as ReglaNegocioError).statusCode).toBe(409);
    expect((fallo as ReglaNegocioError).code).toBe('OBSERVACIONES_ABIERTAS');
    expect((fallo as ReglaNegocioError).message).toBe(
      'Marque como resueltas las 3 observaciones antes de reenviar.',
    );
  });

  it('el aviso va en singular si es una', () => {
    expect(textoObservacionesAbiertas(1)).toBe(
      'Marque como resuelta la observación antes de reenviar.',
    );
  });

  it('enviar por primera vez no mira las observaciones', () => {
    expect(
      transicion(BORRADOR, 'enviar', { comentario: null, abiertas: 2 }).nuevo,
    ).toBe(EN_REVISION);
  });
});

describe('motivoDeBloqueo', () => {
  it('EN_REVISION y APROBADO bloquean con el texto del tooltip; los otros, no', () => {
    expect(motivoDeBloqueo(EN_REVISION)).toBe(
      'En revisión: use «Retirar envío» para editar.',
    );
    expect(motivoDeBloqueo(APROBADO)).toBe(
      'Jornada aprobada: no se puede editar.',
    );
    expect(motivoDeBloqueo(BORRADOR)).toBeNull();
    expect(motivoDeBloqueo(DEVUELTO)).toBeNull();
  });
});
