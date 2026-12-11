/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Aprobar y firmar el cuadro
 * Archivo: aprobacion-cuadro.service.spec.ts
 * Responsabilidad: Fijar el orden de «Aprobar cuadro»: comprobar, firmar y solo entonces cerrar.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-14
 */

import { GUARDS_METADATA } from '@nestjs/common/constants';

/*
  El PDF lo imprime Chromium (`exportador-matriz-pdf.ts`), con sus propias pruebas. Aquí basta saber
  que el servicio lo pide con la firma del Director y pasa a Auth el PDF y dónde va el sello.
*/
jest.mock('./exportador-matriz-pdf', () => ({
  exportarMatrizParaFirmar: jest.fn(() =>
    Promise.resolve({
      pdf: Buffer.from('%PDF-1.7 matriz para firmar'),
      ubicacionSello: { pagina: 1, x: 560, y: 420 },
    }),
  ),
}));
/*
  Cuántos operativos tiene cada departamento (2026-11-23): la cuenta real recorre las secciones de la
  matriz, que aquí van vacías. Cada prueba fija la suya en `mockOperativos`.
*/
const mockOperativos: Record<string, number> = {};
jest.mock('./aprobacion-por-persona', () => ({
  ...jest.requireActual<object>('./aprobacion-por-persona'),
  operativosDelDepartamento: jest.fn(
    (_secciones: unknown, departamento: string) =>
      mockOperativos[departamento] ?? 0,
  ),
}));
import type { ExecutionContext } from '@nestjs/common';
import { EstadoCuadro, RolDepartamental } from '@prisma/client';

import type { UsuarioAutenticado } from '../../../common/auth/interfaces/usuario-autenticado.interface';
import { cifrarArchivo } from '../../../common/cifrado/cifrado-archivos';
import { CODIGOS_ERROR } from '../../../common/errors/codigos-error';
import {
  AutorizacionError,
  ReglaNegocioError,
} from '../../../common/errors/errores-dominio';
import type { LoggerService } from '../../../common/logger/logger.service';
import type { ParametroPoliticaService } from '../../configuracion/application/parametro-politica.service';
import type { CuadroDiarioService } from '../../cuadro-diario/application/cuadro-diario.service';
import { aCuadroResponse } from '../../cuadro-diario/presentation/dto/cuadro.dto';
import {
  FirmaRechazadaError,
  type FirmaDigitalClient,
} from '../infrastructure/firma-digital.client';
import { AprobacionCuadroController } from '../presentation/aprobacion-cuadro.controller';
import { MatrizAccesoGuard } from '../presentation/matriz-acceso.guard';
import { AprobacionCuadroService, huella } from './aprobacion-cuadro.service';
import { exportarMatrizParaFirmar } from './exportador-matriz-pdf';
import type { MatrizConsolidadaService } from './matriz-consolidada.service';

const FECHA = new Date(Date.UTC(2026, 10, 14));
const DIRECTOR = {
  usuarioId: 14,
  nombre: 'Lider Franklin De La Guerra Portugal',
  rol: RolDepartamental.DIRECTOR,
  roles: [RolDepartamental.DIRECTOR],
  tokenAuth: 'token-auth',
} as UsuarioAutenticado;

const CUADRO = {
  id: 7,
  fecha: FECHA,
  ordenTrabajo: 'AMC-2026-11-14',
  nroSemana: 46,
  anioSemana: 2026,
  estado: EstadoCuadro.APROBADO,
  cerradoPor: null,
  cerradoEn: null,
  reaperturas: 0,
  creadoEn: FECHA,
};

const MATRIZ = {
  cuadro: CUADRO,
  fechaNatural: 'sábado 14 de noviembre de 2026',
  secciones: [],
  totales: { operativos: 4, alertas: 2, formulariosSinCarga: 6 },
  flota: null,
  aprobaciones: [
    {
      departamento: RolDepartamental.DMIP_OPERATIVOS,
      departamentoNombre: 'DMIP · Unidad de Operativos',
      estado: 'APROBADO',
      aprobadoPor: 'Navarrete',
      aprobadoEn: '2026-11-13T21:13:00.000Z',
      texto: 'Aprobado por Navarrete · 16:13',
    },
  ],
};

/** Lo que devuelve Auth: un PDF «firmado» (en la prueba, el mismo con una marca). */
const firmarComoAuth = (_s: unknown, _c: string, pdf: Buffer) =>
  Promise.resolve(Buffer.concat([pdf, Buffer.from('%firmado')]));

/** La jornada de un departamento, como la devuelve `jornadasDelCuadro`. */
const jornada = (
  departamento: RolDepartamental,
  datos: Record<string, unknown> = {},
) => ({
  departamento,
  departamentoNombre: '',
  conAprobador: true,
  estado: 'APROBADO',
  estadoNombre: null,
  situacion: null,
  aprobadores: [],
  enviadoEn: null,
  aprobadoPor: null,
  aprobadoEn: null,
  devueltoPor: null,
  ...datos,
});

const armar = (
  opciones: { pendientes?: number; falloPreparar?: Error } = {},
) => {
  const pendientes = Array.from({ length: opciones.pendientes ?? 0 }, () => ({
    departamentoNombre: 'DMIP · Inspecciones Técnicas y Generales',
    texto: 'En revisión',
  }));
  const guardarFirma = jest.fn().mockResolvedValue({ id: 1 });
  const componer = jest.fn().mockResolvedValue(MATRIZ);
  const cuadros = {
    sincronizarConVentanas: jest.fn().mockResolvedValue(CUADRO),
    jornadasDelCuadro: jest.fn().mockResolvedValue([
      jornada(RolDepartamental.DMIP_OPERATIVOS, {
        aprobadores: ['Navarrete Jungal Franklin Fernando'],
        aprobadoPor: 'Navarrete Jungal Franklin Fernando',
        aprobadoEn: '2026-11-13T21:13:00.000Z',
      }),
      jornada(RolDepartamental.DMIP_INSPECCIONES, {
        conAprobador: false,
        estado: null,
      }),
      jornada(RolDepartamental.DMIT_INSTRUCTOR, {
        aprobadores: ['Salazar Villavicencio Daniela Shantale'],
      }),
    ]),
    pendientesDeCierre: jest.fn().mockResolvedValue([]),
    transportePendiente: jest.fn().mockResolvedValue([]),
    sinCubrir: jest.fn().mockResolvedValue([]),
    prepararCierre: jest.fn(() =>
      opciones.falloPreparar
        ? Promise.reject(opciones.falloPreparar)
        : Promise.resolve({ cuadro: CUADRO, pendientes, motivo: 'Urgente' }),
    ),
    cerrar: jest.fn(
      async (
        _f: Date,
        _u: number,
        _m: string | null,
        dentro: (c: unknown, cuadro: unknown) => Promise<unknown>,
      ) => {
        await dentro({}, CUADRO);
        return { ...CUADRO, estado: EstadoCuadro.CERRADO, cerradoPor: 14 };
      },
    ),
    guardarFirma,
    firmaVigente: jest.fn().mockResolvedValue(null),
  };
  const firma = {
    abrirSesionDeFirma: jest.fn().mockResolvedValue({ tokenAuth: 'x' }),
    firmar: jest.fn(firmarComoAuth),
  };
  const servicio = new AprobacionCuadroService(
    cuadros as unknown as CuadroDiarioService,
    { componer } as unknown as MatrizConsolidadaService,
    firma as unknown as FirmaDigitalClient,
    {
      obtenerTextoOpcional: jest.fn((clave: string) =>
        Promise.resolve(
          clave === 'MATRIZ_FIRMANTE_CARGO'
            ? 'Funcionario Directivo 9'
            : 'AGENCIA METROPOLITANA DE CONTROL',
        ),
      ),
    } as unknown as ParametroPoliticaService,
    { log: jest.fn() } as unknown as LoggerService,
  );
  return { servicio, cuadros, firma, guardarFirma, componer };
};

const fallo = async (promesa: Promise<unknown>): Promise<unknown> => {
  try {
    await promesa;
  } catch (error) {
    return error;
  }
  throw new Error('Se esperaba un error');
};

describe('AprobacionCuadroService · aprobar y firmar', () => {
  it('con todo aprobado: firma el PDF, lo guarda con su hash y cierra el cuadro', async () => {
    const { servicio, firma, guardarFirma, cuadros } = armar();

    const { cuadro, firma: resultado } = await servicio.aprobarYFirmar(
      FECHA,
      DIRECTOR,
      'clave-secreta',
      null,
    );

    expect(firma.abrirSesionDeFirma).toHaveBeenCalledWith('token-auth');
    // El sello va en la última página, donde está el bloque de firma.
    expect(firma.firmar).toHaveBeenCalledWith(
      expect.anything(),
      'clave-secreta',
      expect.any(Buffer),
      expect.objectContaining({ pagina: 1 }),
    );
    const firmado = await (firma.firmar.mock.results[0]
      .value as Promise<Buffer>);
    expect(guardarFirma).toHaveBeenCalledWith(
      expect.objectContaining({
        cuadroId: 7,
        sha256: huella(firmado),
        bytes: firmado.length,
        firmadoPor: 14,
        pendientes: null,
      }),
      {},
    );
    expect(resultado.sha256).toBe(huella(firmado));
    expect(cuadros.cerrar).toHaveBeenCalledWith(
      FECHA,
      14,
      null,
      expect.any(Function),
    );
    // Cerrado = bloqueado: ningún formulario de esa fecha admite cambios.
    expect(cuadro.estado).toBe(EstadoCuadro.CERRADO);
    expect(aCuadroResponse(cuadro).admiteEscritura).toBe(false);
  });

  it('el PDF que se firma se compone con la firma del Director, y Auth recibe dónde va el sello', async () => {
    const { servicio, firma } = armar();
    await servicio.aprobarYFirmar(FECHA, DIRECTOR, 'clave', null);

    expect(exportarMatrizParaFirmar).toHaveBeenCalledWith(
      MATRIZ,
      expect.objectContaining({
        nombre: 'Lider Franklin De La Guerra Portugal',
        cargo: 'Funcionario Directivo 9',
        firmadoEn: expect.any(Date) as unknown,
      }),
    );
    const pdf = firma.firmar.mock.calls[0][2];
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    expect(firma.firmar.mock.calls[0][3]).toEqual({
      pagina: 1,
      x: 560,
      y: 420,
    });
  });

  it('con departamentos pendientes guarda el motivo y quiénes faltaban', async () => {
    const { servicio, guardarFirma } = armar({ pendientes: 1 });

    await servicio.aprobarYFirmar(FECHA, DIRECTOR, 'clave', 'Urgente');

    expect(guardarFirma).toHaveBeenCalledWith(
      expect.objectContaining({
        motivo: 'Urgente',
        pendientes: 'DMIP · Inspecciones Técnicas y Generales: En revisión',
      }),
      {},
    );
  });

  it('pendientes sin motivo: el cierre lo rechaza ANTES de pedir la firma', async () => {
    const { servicio, firma, cuadros } = armar({
      falloPreparar: new ReglaNegocioError(
        CODIGOS_ERROR.CIERRE_CON_PENDIENTES,
        'Hay un departamento sin aprobar. Escriba el motivo para cerrar igual.',
      ),
    });

    const error = await fallo(
      servicio.aprobarYFirmar(FECHA, DIRECTOR, 'clave', null),
    );

    expect(error).toBeInstanceOf(ReglaNegocioError);
    expect(firma.abrirSesionDeFirma).not.toHaveBeenCalled();
    expect(firma.firmar).not.toHaveBeenCalled();
    expect(cuadros.cerrar).not.toHaveBeenCalled();
  });

  it('si Auth rechaza la firma, el cuadro no cambia de estado y el motivo sale tal cual', async () => {
    const { servicio, firma, cuadros, guardarFirma } = armar();
    firma.firmar.mockRejectedValueOnce(
      new FirmaRechazadaError('Contraseña incorrecta', 400),
    );

    const error = await fallo(
      servicio.aprobarYFirmar(FECHA, DIRECTOR, 'mala', null),
    );

    expect(error).toBeInstanceOf(FirmaRechazadaError);
    expect((error as FirmaRechazadaError).message).toBe(
      'Contraseña incorrecta',
    );
    expect(cuadros.cerrar).not.toHaveBeenCalled();
    expect(guardarFirma).not.toHaveBeenCalled();
  });

  it('el resumen pone el cuadro al día con las ventanas antes de leerlo (2026-11-23)', async () => {
    const { servicio, cuadros, componer } = armar();

    await servicio.resumen(FECHA);

    expect(cuadros.sincronizarConVentanas).toHaveBeenCalledWith(FECHA);
    expect(
      cuadros.sincronizarConVentanas.mock.invocationCallOrder[0],
    ).toBeLessThan(componer.mock.invocationCallOrder[0]);
  });

  it('el resumen cuenta departamentos, formularios sin información y alertas', async () => {
    Object.assign(mockOperativos, {
      DMIP_OPERATIVOS: 3,
      DMIP_INSPECCIONES: 0,
      DMIT_INSTRUCTOR: 0,
    });
    const { servicio } = armar();

    const resumen = await servicio.resumen(FECHA);

    expect(resumen.listo).toBe(true);
    expect(resumen.operativos).toBe(4);
    expect(resumen.formulariosSinInformacion).toBe(6);
    expect(resumen.operativosConAlerta).toBe(2);
    expect(resumen.pendientes).toBe(0);
    expect(
      resumen.departamentos.map((d) => [d.departamento, d.estado]),
    ).toEqual([
      [RolDepartamental.DMIP_OPERATIVOS, 'APROBADO'],
      [RolDepartamental.DMIP_INSPECCIONES, 'SIN_INFORMACION'],
      [RolDepartamental.DMIT_INSTRUCTOR, 'SIN_INFORMACION'],
    ]);
    expect(resumen.departamentos[0]).toMatchObject({
      conAprobador: true,
      aprobadoPor: 'Navarrete Jungal Franklin Fernando',
      aprobadoEn: '2026-11-13T21:13:00.000Z',
      pendiente: false,
      operativos: 3,
    });
  });

  it('«N de M»: un departamento sin Aprobador no cuenta ni bloquea aunque tenga operativos (2026-11-23)', async () => {
    Object.assign(mockOperativos, {
      DMIP_OPERATIVOS: 3,
      DMIP_INSPECCIONES: 2,
      DMIT_INSTRUCTOR: 0,
    });
    const { servicio } = armar();

    const resumen = await servicio.resumen(FECHA);

    expect(resumen.departamentos[1]).toMatchObject({
      estado: 'SIN_APROBADOR',
      conAprobador: false,
      pendiente: false,
    });
    expect(resumen).toMatchObject({
      requeridos: 1,
      aprobados: 1,
      pendientes: 0,
    });
  });

  it('un departamento con Aprobador en revisión bloquea: sale de la regla del 409', async () => {
    Object.assign(mockOperativos, {
      DMIP_OPERATIVOS: 3,
      DMIP_INSPECCIONES: 0,
      DMIT_INSTRUCTOR: 1,
    });
    const { servicio, cuadros } = armar();
    cuadros.jornadasDelCuadro.mockResolvedValue([
      jornada(RolDepartamental.DMIP_OPERATIVOS),
      jornada(RolDepartamental.DMIP_INSPECCIONES, { conAprobador: false }),
      jornada(RolDepartamental.DMIT_INSTRUCTOR, {
        estado: 'EN_REVISION',
        aprobadores: ['Salazar Villavicencio Daniela Shantale'],
      }),
    ]);
    cuadros.pendientesDeCierre.mockResolvedValue([
      {
        departamento: RolDepartamental.DMIT_INSTRUCTOR,
        departamentoNombre: 'DMIT · Instrucción',
        texto: 'En revisión',
      },
    ]);

    const resumen = await servicio.resumen(FECHA);

    expect(resumen.departamentos[2]).toMatchObject({
      estado: 'EN_REVISION',
      pendiente: true,
      aprobadores: ['Salazar Villavicencio Daniela Shantale'],
    });
    expect(resumen).toMatchObject({
      requeridos: 2,
      aprobados: 1,
      pendientes: 1,
    });
  });
});

describe('AprobacionCuadroService · el PDF firmado guardado', () => {
  it('se descarga tal cual: mismo contenido y mismo hash', async () => {
    const { servicio, cuadros } = armar();
    const firmado = Buffer.from('%PDF-1.7 firmado por la Dirección');
    cuadros.firmaVigente.mockResolvedValue({
      pdfCifrado: cifrarArchivo(firmado),
      sha256: huella(firmado),
      titular: 'LIDER FRANKLIN DE LA GUERRA PORTUGAL',
      firmadoEn: new Date('2026-11-14T13:05:00.000Z'),
    });

    const descargado = await servicio.pdfFirmado(FECHA);

    expect(descargado?.equals(firmado)).toBe(true);
    expect(huella(descargado as Buffer)).toBe(huella(firmado));
  });
});

describe('AprobacionCuadroController · solo la Dirección', () => {
  const contexto = (roles: RolDepartamental[]) =>
    ({
      switchToHttp: () => ({
        getRequest: () => ({ user: { roles, rol: roles[0] } }),
      }),
    }) as unknown as ExecutionContext;

  it('lleva la guarda del rol DIRECTOR en todo el controlador', () => {
    expect(
      Reflect.getMetadata(
        GUARDS_METADATA,
        AprobacionCuadroController,
      ) as unknown[],
    ).toEqual(expect.arrayContaining([MatrizAccesoGuard]));
  });

  it.each([
    RolDepartamental.APROBADOR_DMIP_OPERATIVOS,
    RolDepartamental.DMIP_OPERATIVOS,
    RolDepartamental.ADMINISTRADOR,
    RolDepartamental.DAF,
  ])('el %s recibe 403', (rol) => {
    let error: unknown;
    try {
      new MatrizAccesoGuard().canActivate(contexto([rol]));
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(AutorizacionError);
    expect((error as AutorizacionError).statusCode).toBe(403);
  });

  it('la Dirección pasa', () => {
    expect(
      new MatrizAccesoGuard().canActivate(
        contexto([RolDepartamental.DIRECTOR]),
      ),
    ).toBe(true);
  });
});
