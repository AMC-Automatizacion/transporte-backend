/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Órdenes de servicio
 * Archivo: orden-servicio.service.spec.ts
 * Responsabilidad: Verificar la emisión, la reemisión y la consulta propia.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-08-06
 */

import { AccionAuditoria } from '@prisma/client';

import type { AuditoriaService } from '../../../common/auditoria/auditoria.service';
import {
  RecursoNoEncontradoError,
  ReglaNegocioError,
} from '../../../common/errors/errores-dominio';
import type { LoggerService } from '../../../common/logger/logger.service';
import type { FirmaDigitalClient } from '../infrastructure/firma-digital.client';
import type { DatoAislado } from '../domain/dato-aislado';
import type {
  DatosOrden,
  OperativoParaOrden,
  OrdenServicioRepository,
} from '../infrastructure/orden-servicio.repository';
import { OrdenServicioService } from './orden-servicio.service';

const CLIENTE = { marca: 'transaccion' };
const JORNADA = new Date(Date.UTC(2026, 6, 31));
const DIRECTOR = { usuarioId: 5 };

const persona = (funcionarioId: number, apellidos: string) => ({
  funcionarioId,
  esResponsable: false,
  funcionario: { id: funcionarioId, apellidos, nombres: 'NOMBRE' },
});

const operativo = (parcial: Record<string, unknown> = {}): OperativoParaOrden =>
  ({
    id: 500,
    identificador: 'ICNECU-001-31-JUL-2026',
    horaInicio: '18:00',
    horaFin: '23:30',
    activo: true,
    cuadro: { id: 9, fecha: JORNADA },
    personal: [persona(101, 'BENAVIDES')],
    conductor: {
      id: 70,
      nombreCompleto: 'VIVANCO JORGE',
      telefono: '0978631797',
    },
    vehiculo: { id: 80, placa: 'PMA7892' },
    ...parcial,
  }) as unknown as OperativoParaOrden;

const armar = (
  opciones: {
    operativoActual?: OperativoParaOrden | null;
    emisionesPrevias?: number;
    anuladas?: number;
    funcionarioDeUsuario?: number | null;
  } = {},
) => {
  const {
    operativoActual = operativo(),
    emisionesPrevias = 0,
    anuladas = 0,
    funcionarioDeUsuario = 101,
  } = opciones;

  /** Lo que el servicio pidió guardar, con tipo, para poder afirmar sobre ello. */
  const emitidas: DatosOrden[] = [];

  const crear = jest.fn().mockImplementation((datos: DatosOrden) => {
    emitidas.push(datos);
    return Promise.resolve({ id: emitidas.length, ...datos });
  });

  const anularVigentes = jest.fn().mockResolvedValue(anuladas);
  const contarEmisiones = jest.fn().mockResolvedValue(emisionesPrevias);
  const listarDeOperativo = jest.fn().mockResolvedValue([]);
  const listarDeFuncionario = jest.fn().mockResolvedValue([]);
  const registrar = jest.fn().mockResolvedValue(undefined);
  const log = jest.fn();

  const servicio = new OrdenServicioService(
    {
      buscarOperativo: jest.fn().mockResolvedValue(operativoActual),
      listarDeOperativo,
      listarDeFuncionario,
      buscarPorCodigo: jest.fn().mockResolvedValue(null),
      contarEmisiones,
      funcionarioDeUsuario: jest.fn().mockResolvedValue(funcionarioDeUsuario),
      anularVigentes,
      crear,
      ejecutarEnTransaccion: jest
        .fn()
        .mockImplementation((operacion: (c: unknown) => Promise<unknown>) =>
          operacion(CLIENTE),
        ),
    } as unknown as OrdenServicioRepository,
    { registrar } as unknown as AuditoriaService,
    { log } as unknown as LoggerService,
    // La firma no se ejercita aquí (estas pruebas no componen el memorando); stub que no firma.
    {
      firmar: jest.fn((pdf: Buffer) => Promise.resolve(pdf)),
    } as unknown as FirmaDigitalClient,
  );

  return {
    servicio,
    emitidas,
    crear,
    anularVigentes,
    listarDeFuncionario,
    registrar,
    log,
  };
};

const capturar = async (promesa: Promise<unknown>): Promise<unknown> =>
  promesa.catch((error: unknown) => error);

describe('OrdenServicioService · emisión', () => {
  it('caso 1 del plan · tres funcionarios producen TRES órdenes', async () => {
    const { servicio, emitidas } = armar({
      operativoActual: operativo({
        personal: [
          persona(101, 'BENAVIDES'),
          persona(102, 'SEGOVIA'),
          persona(103, 'TACO'),
        ],
      }),
    });

    await servicio.emitir(500, DIRECTOR);

    expect(emitidas).toHaveLength(3);
    expect(emitidas.map((orden) => orden.funcionarioId)).toEqual([
      101, 102, 103,
    ]);
  });

  it('caso 1 · NINGUNA menciona a las otras dos', async () => {
    const { servicio, emitidas } = armar({
      operativoActual: operativo({
        personal: [
          persona(101, 'BENAVIDES'),
          persona(102, 'SEGOVIA'),
          persona(103, 'TACO'),
        ],
      }),
    });

    await servicio.emitir(500, DIRECTOR);

    const deBenavides = JSON.stringify(emitidas[0].datoAislado);
    expect(deBenavides).toContain('BENAVIDES');
    expect(deBenavides).not.toContain('SEGOVIA');
    expect(deBenavides).not.toContain('TACO');
  });

  it('caso 2 · el contenido guardado tiene exactamente los cuatro campos', async () => {
    const { servicio, emitidas } = armar();

    await servicio.emitir(500, DIRECTOR);

    const dato = emitidas[0].datoAislado as unknown as DatoAislado;
    expect(Object.keys(dato).sort()).toEqual([
      'conductor',
      'funcionario',
      'horario',
      'placa',
    ]);
    expect(dato.horario).toBe('18H00 A 23H30');
    expect(dato.conductor?.nombre).toBe('VIVANCO JORGE');
    expect(dato.placa).toBe('PMA7892');
  });

  it('el identificador del operativo NO viaja dentro del dato aislado', async () => {
    const { servicio, emitidas } = armar();

    await servicio.emitir(500, DIRECTOR);

    // Está en el código de la orden, que identifica al documento; no en su contenido.
    expect(JSON.stringify(emitidas[0].datoAislado)).not.toContain('ICNECU');
    expect(emitidas[0].codigo).toContain('ICNECU-001-31-JUL-2026');
  });

  it('caso 3 · un operativo sin personal no se puede emitir', async () => {
    const { servicio, crear } = armar({
      operativoActual: operativo({ personal: [] }),
    });

    const fallo = await capturar(servicio.emitir(500, DIRECTOR));

    expect(fallo).toBeInstanceOf(ReglaNegocioError);
    expect((fallo as ReglaNegocioError).message).toContain(
      'no tiene personal asignado',
    );
    expect((fallo as ReglaNegocioError).message).toContain('ICNECU-001');
    expect(crear).not.toHaveBeenCalled();
  });

  it('un operativo inexistente produce 404', async () => {
    const { servicio } = armar({ operativoActual: null });

    await expect(servicio.emitir(500, DIRECTOR)).rejects.toBeInstanceOf(
      RecursoNoEncontradoError,
    );
  });

  it('sin conductor asignado, la orden se emite igual y lo dice', async () => {
    const { servicio, emitidas } = armar({
      operativoActual: operativo({ conductor: null, vehiculo: null }),
    });

    await servicio.emitir(500, DIRECTOR);

    const dato = emitidas[0].datoAislado as unknown as DatoAislado;
    expect(dato.conductor).toBeNull();
    expect(dato.placa).toBeNull();
  });

  it('audita la emisión dentro de la transacción', async () => {
    const { servicio, registrar } = armar();

    await servicio.emitir(500, DIRECTOR);

    expect(registrar).toHaveBeenCalledWith(
      expect.objectContaining({
        entidad: 't_orden_servicio',
        accion: AccionAuditoria.EMITIR,
        operativoId: 500,
        usuario: 5,
      }),
      CLIENTE,
    );
  });

  it('el evento no lleva los nombres de las personas', async () => {
    const { servicio, log } = armar();

    await servicio.emitir(500, DIRECTOR);

    expect(log).toHaveBeenCalledWith(
      'Órdenes de servicio emitidas',
      expect.objectContaining({ ordenes: 1 }),
    );
    expect(JSON.stringify(log.mock.calls)).not.toContain('BENAVIDES');
  });
});

describe('INV-25 · la reemisión (caso 7 del plan)', () => {
  it('anula la anterior antes de escribir la nueva', async () => {
    const { servicio, anularVigentes, crear } = armar({
      emisionesPrevias: 1,
      anuladas: 1,
    });

    await servicio.emitir(500, DIRECTOR);

    expect(anularVigentes).toHaveBeenCalledWith(500, 101, CLIENTE);
    expect(crear).toHaveBeenCalled();
  });

  it('el código de la nueva emisión se distingue del de la primera', async () => {
    const primera = armar({ emisionesPrevias: 0 });
    await primera.servicio.emitir(500, DIRECTOR);

    const segunda = armar({ emisionesPrevias: 1, anuladas: 1 });
    await segunda.servicio.emitir(500, DIRECTOR);

    expect(primera.emitidas[0].codigo).toMatch(/-1$/);
    expect(segunda.emitidas[0].codigo).toMatch(/-2$/);
    expect(primera.emitidas[0].codigo).not.toBe(segunda.emitidas[0].codigo);
  });

  it('la reemisión deja traza del cambio de vigencia', async () => {
    const { servicio, registrar } = armar({
      emisionesPrevias: 1,
      anuladas: 1,
    });

    await servicio.emitir(500, DIRECTOR);

    expect(registrar).toHaveBeenCalledWith(
      expect.objectContaining({
        cambios: [
          { campo: 'oser_vigente', valorAnterior: 'true', valorNuevo: 'false' },
        ],
      }),
      CLIENTE,
    );
  });

  it('la primera emisión no registra cambio de vigencia: no había nada que anular', async () => {
    const { servicio, registrar } = armar();

    await servicio.emitir(500, DIRECTOR);

    expect(registrar).toHaveBeenCalledWith(
      expect.objectContaining({ cambios: undefined }),
      CLIENTE,
    );
  });
});

describe('RN-49 · la consulta propia', () => {
  it('caso 6 del plan · filtra por el funcionario del usuario autenticado', async () => {
    const { servicio, listarDeFuncionario } = armar({
      funcionarioDeUsuario: 101,
    });

    await servicio.consultarPropias(7);

    // El 7 es el usuario; el 101 es su funcionario. No hay parámetro que lo altere.
    expect(listarDeFuncionario).toHaveBeenCalledWith(101, undefined);
  });

  it('un usuario sin ficha de personal recibe una explicación, no una lista vacía', async () => {
    const { servicio, listarDeFuncionario } = armar({
      funcionarioDeUsuario: null,
    });

    const fallo = await capturar(servicio.consultarPropias(5));

    expect(fallo).toBeInstanceOf(RecursoNoEncontradoError);
    expect((fallo as RecursoNoEncontradoError).message).toContain(
      'ficha de personal',
    );
    expect(listarDeFuncionario).not.toHaveBeenCalled();
  });

  it('acepta acotar desde una fecha', async () => {
    const { servicio, listarDeFuncionario } = armar();

    await servicio.consultarPropias(7, JORNADA);

    expect(listarDeFuncionario).toHaveBeenCalledWith(101, JORNADA);
  });
});

describe('OrdenServicioService · previsualizar la plantilla', () => {
  it('genera un PDF de muestra con los apartados en edición (para la vista previa del editor)', async () => {
    const { servicio } = armar();

    const pdf = await servicio.previsualizarPlantilla([
      {
        id: 'a',
        titulo: 'PRIMERO',
        tipo: 'texto',
        contenido: 'Para {{nombre}}.',
      },
      { id: 'b', titulo: 'CUARTO', tipo: 'operativos', contenido: '' },
    ]);

    expect(pdf.subarray(0, 5).toString('latin1')).toBe('%PDF-');
    expect(pdf.length).toBeGreaterThan(1000);
  });
});
