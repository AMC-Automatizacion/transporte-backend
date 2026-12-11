/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Órdenes de servicio · firma electrónica del Director
 * Archivo: firma-ordenes.service.spec.ts
 * Responsabilidad: Fijar qué órdenes se firman en un lote, qué se guarda y cuándo se detiene.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-10
 */

import { AccionAuditoria } from '@prisma/client';

import type { AuditoriaService } from '../../../common/auditoria/auditoria.service';
import type { LoggerService } from '../../../common/logger/logger.service';
import { appConfig } from '../../../config/app.config';
import type { ParametroPoliticaService } from '../../configuracion/application/parametro-politica.service';
import {
  FirmaRechazadaError,
  type FirmaDigitalClient,
} from '../infrastructure/firma-digital.client';
import type {
  OrdenConOperativo,
  OrdenServicioRepository,
} from '../infrastructure/orden-servicio.repository';
import * as exportador from './exportador-orden-memorando';
import { OrdenServicioService } from './orden-servicio.service';

jest.mock('./exportador-orden-memorando', () => ({
  ...jest.requireActual<typeof import('./exportador-orden-memorando')>(
    './exportador-orden-memorando',
  ),
  exportarOrdenMemorandoConFirma: jest.fn(),
}));

const DIRECTOR = 5;
const SESION = {
  tokenAuth: 'tok',
  certificado: Buffer.from([1]),
  nombreArchivo: 'f.p12',
};

const FOTO = [{ ids: 'OP-1', conductor: 'PÉREZ JUAN', placa: 'PEA-1234' }];

const orden = (codigo: string, parcial: Record<string, unknown> = {}) =>
  ({
    id: Number(codigo.replace(/\D/g, '')) || 1,
    codigo,
    vigente: true,
    firma: null,
    directorId: DIRECTOR,
    numeroSecuencial: 10,
    operativo: { cuadro: { estado: 'CERRADO' } },
    ...parcial,
  }) as unknown as OrdenConOperativo;

function preparar(
  ordenes: OrdenConOperativo[],
  faltantes: Record<string, unknown[]> = {},
) {
  const guardarFirma = jest.fn().mockResolvedValue(undefined);
  const registrar = jest.fn().mockResolvedValue(undefined);
  const guardarFotoOperativos = jest.fn().mockResolvedValue(undefined);
  const firma = {
    abrirSesionDeFirma: jest.fn().mockResolvedValue(SESION),
    firmar: jest.fn().mockResolvedValue(Buffer.from('%PDF-firmado')),
  };
  const repositorio = {
    buscarPorCodigo: jest.fn((codigo: string) =>
      Promise.resolve(ordenes.find((o) => o.codigo === codigo) ?? null),
    ),
    guardarFirma,
    guardarFotoOperativos,
    ejecutarEnTransaccion: jest.fn(
      (operacion: (c: unknown) => Promise<unknown>) => operacion({}),
    ),
  };
  const servicio = new OrdenServicioService(
    repositorio as unknown as OrdenServicioRepository,
    { registrar } as unknown as AuditoriaService,
    {
      error: jest.fn(),
      warn: jest.fn(),
      log: jest.fn(),
    } as unknown as LoggerService,
    firma as unknown as FirmaDigitalClient,
    {} as unknown as ParametroPoliticaService,
  );
  jest
    .spyOn(servicio, 'faltantesPorCodigo')
    .mockResolvedValue(new Map(Object.entries(faltantes)) as never);
  const datosDeMemorando = jest
    .spyOn(servicio, 'datosDeMemorando')
    .mockResolvedValue({} as never);
  // La foto del Apartado Cuarto se toma al firmar (2026-11-11).
  jest
    .spyOn(
      servicio as unknown as { fotoDeOrden: () => Promise<unknown> },
      'fotoDeOrden',
    )
    .mockResolvedValue(FOTO);
  return {
    servicio,
    firma,
    guardarFirma,
    guardarFotoOperativos,
    registrar,
    datosDeMemorando,
  };
}

describe('firmar un lote de órdenes', () => {
  const claveOriginal = appConfig.reportes.claveCifrado;
  const usuario = { usuarioId: DIRECTOR, tokenAuth: 'tok' };

  beforeEach(() => {
    appConfig.reportes.claveCifrado = 'cd'.repeat(32);
    jest.mocked(exportador.exportarOrdenMemorandoConFirma).mockResolvedValue({
      pdf: Buffer.from('%PDF-sin-firma'),
      ubicacionFirma: { pagina: 1, x: 193, y: 600 },
    });
  });

  afterEach(() => {
    appConfig.reportes.claveCifrado = claveOriginal;
  });

  it('firma las completas propias, guarda el PDF cifrado y deja FIRMAR en la auditoría', async () => {
    const {
      servicio,
      firma,
      guardarFirma,
      guardarFotoOperativos,
      registrar,
      datosDeMemorando,
    } = preparar([orden('OS-1')]);
    const resultado = await servicio.firmarOrdenes(['OS-1'], 'clave', usuario);

    expect(resultado.firmadas.map((f) => f.codigo)).toEqual(['OS-1']);
    expect(resultado.fallidas).toEqual([]);
    expect(firma.abrirSesionDeFirma).toHaveBeenCalledTimes(1);
    expect(firma.firmar).toHaveBeenCalledWith(
      SESION,
      'clave',
      Buffer.from('%PDF-sin-firma'),
      { pagina: 1, x: 193, y: 600 },
    );
    const [[guardado]] = guardarFirma.mock.calls as unknown as [
      [{ pdfCifrado: Buffer; firmadaPor: number }],
    ];
    expect(guardado.firmadaPor).toBe(DIRECTOR);
    expect(guardado.pdfCifrado.subarray(0, 4).toString()).toBe('SGR1');
    expect(registrar).toHaveBeenCalledWith(
      expect.objectContaining({ accion: AccionAuditoria.FIRMAR }),
      expect.anything(),
    );
    // FOTO AL FIRMAR: el documento se arma con las filas de este momento y se guardan con la firma.
    expect(datosDeMemorando).toHaveBeenCalledWith('OS-1', undefined, FOTO);
    expect(guardarFotoOperativos).toHaveBeenCalledWith(
      1,
      FOTO,
      expect.anything(),
    );
    // La clave no queda en la traza.
    expect(JSON.stringify(registrar.mock.calls)).not.toContain('clave"');
  });

  it('borradores, firmadas, reemplazadas y de otro Director vuelven con su motivo; sin ninguna, no pide el .p12', async () => {
    const { servicio, firma } = preparar(
      [
        orden('OS-2'),
        orden('OS-3', { firma: { certificado: 'X' } }),
        orden('OS-4', { vigente: false }),
        orden('OS-5', { directorId: 99 }),
        orden('OS-6', { operativo: { cuadro: { estado: 'APROBADO' } } }),
      ],
      { 'OS-2': [{ token: 'numeroMemorando' }] },
    );
    const resultado = await servicio.firmarOrdenes(
      ['OS-2', 'OS-3', 'OS-4', 'OS-5', 'OS-6', 'OS-9'],
      'clave',
      usuario,
    );
    expect(resultado.firmadas).toEqual([]);
    expect(
      Object.fromEntries(resultado.fallidas.map((f) => [f.codigo, f.motivo])),
    ).toEqual({
      'OS-2': 'Complete los datos pendientes de la orden antes de firmarla.',
      'OS-3': 'Esta orden ya está firmada.',
      'OS-4': 'Esta orden fue reemplazada por una reemisión.',
      'OS-5': 'Esta orden la generó otro Director: solo él puede firmarla.',
      'OS-6':
        'Las órdenes se emiten cuando la Matriz consolidada de la jornada esté aprobada y firmada.',
      'OS-9': 'No existe una orden de servicio con el código OS-9.',
    });
    expect(firma.abrirSesionDeFirma).not.toHaveBeenCalled();
  });

  it('una clave incorrecta al empezar detiene el lote con el mensaje de Auth', async () => {
    const { servicio, firma, guardarFirma } = preparar([
      orden('OS-1'),
      orden('OS-2'),
    ]);
    firma.firmar.mockRejectedValue(
      new FirmaRechazadaError('Contraseña incorrecta', 400),
    );
    await expect(
      servicio.firmarOrdenes(['OS-1', 'OS-2'], 'mala', usuario),
    ).rejects.toMatchObject({
      message: 'Contraseña incorrecta',
    });
    expect(firma.firmar).toHaveBeenCalledTimes(1);
    expect(guardarFirma).not.toHaveBeenCalled();
  });

  it('un fallo suelto no detiene a las demás: lo firmado queda firmado', async () => {
    const { servicio, firma } = preparar([
      orden('OS-1'),
      orden('OS-2'),
      orden('OS-3'),
    ]);
    firma.firmar
      .mockResolvedValueOnce(Buffer.from('%PDF-1'))
      .mockRejectedValueOnce(
        new FirmaRechazadaError('El servicio de firma respondió 502.', 502),
      )
      .mockResolvedValueOnce(Buffer.from('%PDF-3'));
    const resultado = await servicio.firmarOrdenes(
      ['OS-1', 'OS-2', 'OS-3'],
      'clave',
      usuario,
    );
    expect(resultado.firmadas.map((f) => f.codigo)).toEqual(['OS-1', 'OS-3']);
    expect(resultado.fallidas).toEqual([
      { codigo: 'OS-2', motivo: 'El servicio de firma respondió 502.' },
    ]);
  });
});
