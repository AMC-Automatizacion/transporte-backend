/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Órdenes de servicio · envío por correo
 * Archivo: envio-correo.service.spec.ts
 * Responsabilidad: Fijar las reglas del envío por correo: solo firmadas, solo a la ficha, y el corte
 *                  del lote cuando el servicio no responde.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-12
 */

import type { AuditoriaService } from '../../../common/auditoria/auditoria.service';
import { ValidacionError } from '../../../common/errors/errores-dominio';
import type { LoggerService } from '../../../common/logger/logger.service';
import {
  CorreoNoDisponibleError,
  type CorreoNotificacionesClient,
} from '../infrastructure/correo-notificaciones.client';
import type {
  EnvioCorreoRepository,
  OrdenParaCorreo,
} from '../infrastructure/envio-correo.repository';
import type { OrdenServicioRepository } from '../infrastructure/orden-servicio.repository';
import {
  EnvioCorreoService,
  MOTIVO_NO_INTENTADO,
  claveDeEnvio,
  correosDelFuncionario,
  estadoDelEnvio,
} from './envio-correo.service';

jest.mock('../../../common/cifrado/cifrado-archivos', () => ({
  descifrarArchivo: (cifrado: Buffer) => cifrado,
}));

const orden = (
  id: number,
  parcial: Partial<OrdenParaCorreo> = {},
): OrdenParaCorreo => ({
  id,
  codigo: `OS-${id}`,
  vigente: true,
  numeroAnio: 2026,
  numeroSecuencial: 5600 + id,
  operativoId: 10 + id,
  operativo: {
    identificador: `OCPMO-00${id}-12-NOV-2026`,
    cuadro: { fecha: new Date('2026-11-12T00:00:00Z') },
  },
  funcionario: {
    apellidos: 'YUNDA',
    nombres: `PERSONA ${id}`,
    correoInstitucional: `persona${id}@quito.gob.ec`,
    correoPersonal: null,
  },
  firma: { certificado: 'DIRECTOR DE PRUEBA', firmadaEn: new Date() },
  _count: { enviosCorreo: 0 },
  enviosCorreo: [],
  ...parcial,
});

const AUTOR = { usuarioId: 14, rol: 'DIRECTOR' as const };

const preparar = (ordenes: OrdenParaCorreo[]) => {
  const envios = {
    firmadasEnFecha: jest.fn().mockResolvedValue(ordenes),
    buscarPorIds: jest.fn().mockResolvedValue(ordenes),
    guardar: jest.fn().mockResolvedValue(undefined),
    ejecutarEnTransaccion: jest.fn((operacion: (cliente: unknown) => unknown) =>
      operacion({}),
    ),
  };
  const repositorioOrdenes = {
    pdfFirmado: jest.fn().mockResolvedValue(Buffer.from('%PDF-firmado')),
  };
  const correo = {
    disponible: jest
      .fn()
      .mockReturnValue({ habilitado: true, motivo: null, simulado: false }),
    enviar: jest.fn((salida: { para: string[] }) =>
      Promise.resolve({
        mensajeId: 'm-1',
        aceptados: salida.para,
        rechazados: [],
        simulado: false,
      }),
    ),
  };
  const auditoria = { registrar: jest.fn().mockResolvedValue(undefined) };
  const logger = { error: jest.fn(), warn: jest.fn() };
  const servicio = new EnvioCorreoService(
    envios as unknown as EnvioCorreoRepository,
    repositorioOrdenes as unknown as OrdenServicioRepository,
    correo as unknown as CorreoNotificacionesClient,
    auditoria as unknown as AuditoriaService,
    logger as unknown as LoggerService,
  );
  return { servicio, envios, correo, auditoria };
};

describe('EnvioCorreoService · envío de órdenes firmadas por correo', () => {
  it('lista las firmadas con los correos de la ficha (institucional primero, sin repetir) y su último envío', async () => {
    const { servicio } = preparar([
      orden(1, {
        funcionario: {
          apellidos: 'YUNDA',
          nombres: 'JESSICA',
          correoInstitucional: 'jyunda@quito.gob.ec',
          correoPersonal: 'jessica@correo.com',
        },
        enviosCorreo: [
          {
            estado: 'ENVIADO',
            destinatarios: ['jyunda@quito.gob.ec'],
            aceptados: ['jyunda@quito.gob.ec'],
            rechazados: [],
            motivo: null,
            simulado: false,
            enviadoEn: new Date('2026-11-12T15:00:00Z'),
          },
        ],
      }),
    ]);

    const [primera] = await servicio.firmadas(new Date('2026-11-12T00:00:00Z'));

    expect(primera.correos).toEqual([
      { direccion: 'jyunda@quito.gob.ec', tipo: 'INSTITUCIONAL' },
      { direccion: 'jessica@correo.com', tipo: 'PERSONAL' },
    ]);
    expect(primera.numeroOrden).toBe('AMC-OS-00005601-2026');
    expect(primera.ultimoEnvio).toMatchObject({
      estado: 'ENVIADO',
      enviadoEn: '2026-11-12T15:00:00.000Z',
    });
  });

  it('envía el PDF firmado a los correos elegidos y guarda el envío con su traza, sin las direcciones', async () => {
    const { servicio, correo, envios, auditoria } = preparar([orden(1)]);

    const resultado = await servicio.enviar(
      [{ ordenId: 1, correos: ['PERSONA1@quito.gob.ec'] }],
      AUTOR,
    );

    expect(resultado).toMatchObject({ enviadas: 1, fallidas: 0 });
    expect(correo.enviar).toHaveBeenCalledWith(
      expect.objectContaining({
        para: ['persona1@quito.gob.ec'],
        asunto: expect.stringContaining('AMC-OS-00005601-2026') as string,
        adjunto: expect.objectContaining({
          nombre: 'orden-AMC-OS-00005601-2026.pdf',
        }) as object,
      }),
    );
    expect(envios.guardar).toHaveBeenCalledWith(
      expect.objectContaining({ ordenId: 1, estado: 'ENVIADO', usuarioId: 14 }),
      expect.anything(),
    );
    const [primeraTraza] = auditoria.registrar.mock.calls as unknown[][];
    const traza = JSON.stringify(primeraTraza[0]);
    expect(traza).toContain('ENVIAR_CORREO');
    expect(traza).not.toContain('@');
  });

  it('rechaza un correo que no está en la ficha del funcionario y no llama al servicio', async () => {
    const { servicio, correo } = preparar([orden(1)]);

    const resultado = await servicio.enviar(
      [{ ordenId: 1, correos: ['otra.persona@gmail.com'] }],
      AUTOR,
    );

    expect(resultado.resultados[0]).toMatchObject({
      estado: 'NO_ENVIADA',
      motivo:
        'Solo se envía a los correos registrados en la ficha del funcionario.',
    });
    expect(correo.enviar).not.toHaveBeenCalled();
  });

  it('una orden sin firma o reemplazada no se envía', async () => {
    const { servicio, correo } = preparar([
      orden(1, { firma: null }),
      orden(2, { vigente: false }),
    ]);

    const resultado = await servicio.enviar(
      [
        { ordenId: 1, correos: ['persona1@quito.gob.ec'] },
        { ordenId: 2, correos: ['persona2@quito.gob.ec'] },
      ],
      AUTOR,
    );

    expect(resultado.resultados.map((r) => r.estado)).toEqual([
      'NO_ENVIADA',
      'NO_ENVIADA',
    ]);
    expect(correo.enviar).not.toHaveBeenCalled();
  });

  it('si el servicio no responde, esa queda FALLIDA y las demás no se intentan', async () => {
    const { servicio, correo, envios } = preparar([
      orden(1),
      orden(2),
      orden(3),
    ]);
    correo.enviar.mockRejectedValueOnce(
      new CorreoNoDisponibleError(
        'El servicio de correo de la AMC no respondió.',
        502,
      ),
    );

    const resultado = await servicio.enviar(
      [1, 2, 3].map((id) => ({
        ordenId: id,
        correos: [`persona${id}@quito.gob.ec`],
      })),
      AUTOR,
    );

    expect(correo.enviar).toHaveBeenCalledTimes(1);
    expect(resultado.resultados.map((r) => r.estado)).toEqual([
      'FALLIDO',
      'NO_ENVIADA',
      'NO_ENVIADA',
    ]);
    expect(resultado.resultados[1].motivo).toBe(MOTIVO_NO_INTENTADO);
    expect(envios.guardar).toHaveBeenCalledTimes(1);
  });

  it('sin el servicio configurado responde 503 antes de leer nada', async () => {
    const { servicio, correo, envios } = preparar([orden(1)]);
    correo.disponible.mockReturnValue({
      habilitado: false,
      motivo: 'El envío por correo no está configurado en este servidor.',
      simulado: false,
    });

    await expect(
      servicio.enviar(
        [{ ordenId: 1, correos: ['persona1@quito.gob.ec'] }],
        AUTOR,
      ),
    ).rejects.toBeInstanceOf(CorreoNoDisponibleError);
    expect(envios.buscarPorIds).not.toHaveBeenCalled();
  });

  it('una orden repetida en el pedido es un 400', async () => {
    const { servicio } = preparar([orden(1)]);

    await expect(
      servicio.enviar(
        [
          { ordenId: 1, correos: ['persona1@quito.gob.ec'] },
          { ordenId: 1, correos: ['persona1@quito.gob.ec'] },
        ],
        AUTOR,
      ),
    ).rejects.toBeInstanceOf(ValidacionError);
  });
});

describe('reglas puras del envío', () => {
  it('la clave de idempotencia se repite con los mismos correos y cambia tras un envío entregado', () => {
    const a = claveDeEnvio(57, 0, ['B@quito.gob.ec', 'a@quito.gob.ec']);
    expect(a).toBe(claveDeEnvio(57, 0, ['a@quito.gob.ec', 'b@quito.gob.ec']));
    expect(a).toMatch(/^transporte:orden:57:envio:1:[0-9a-f]{12}$/);
    expect(claveDeEnvio(57, 1, ['a@quito.gob.ec', 'b@quito.gob.ec'])).not.toBe(
      a,
    );
    expect(claveDeEnvio(57, 0, ['a@quito.gob.ec'])).not.toBe(a);
  });

  it('ENVIADO, PARCIAL o RECHAZADO según lo que aceptó el servicio', () => {
    expect(estadoDelEnvio(['a@x.ec'], [])).toBe('ENVIADO');
    expect(estadoDelEnvio(['a@x.ec'], ['b@x.ec'])).toBe('PARCIAL');
    expect(estadoDelEnvio([], ['a@x.ec'])).toBe('RECHAZADO');
  });

  it('sin correos en la ficha no hay a dónde enviar; el personal igual al institucional no se repite', () => {
    expect(
      correosDelFuncionario({ correoInstitucional: null, correoPersonal: ' ' }),
    ).toEqual([]);
    expect(
      correosDelFuncionario({
        correoInstitucional: 'A@quito.gob.ec',
        correoPersonal: 'a@quito.gob.ec',
      }),
    ).toHaveLength(1);
  });
});
