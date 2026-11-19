/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Reportes
 * Archivo: reportes.integracion-spec.ts
 * Responsabilidad: Verificar de punta a punta los permisos, el alcance (RN-48) y el conteo de los
 *                  reportes contra la base de pruebas.
 * Fecha: 2026-11-09
 *
 * Con la aplicación entera y la matriz de permisos de las migraciones 20261109150000 y
 * 20261109180000 (POR AHORA LA REPORTERÍA ES SOLO DE LA DIRECCIÓN):
 *   · Sin DIRECTOR, los cuatro reportes y sus exportaciones son 403 (DMIP_INSPECCIONES, la DAF…).
 *   · La Dirección ve toda la AMC y filtra por departamento, formulario y zonal; con un rol
 *     departamental además, sigue viendo toda la AMC.
 *   · La patrulla del 5 (con el código que aporta el DMIT) y el registro por zonas del 8 cuentan 1.
 *   · Un periodo de 93 días → 400.
 *   · Personal: sin cédula ni teléfono. Transporte: la patrulla es UNA solicitud. Zonas: el registro
 *     por zonas cuenta en cada zona que atiende.
 *   · Exportaciones: PDF y Excel de los cuatro, cada una con su traza (quién, reporte, filtros).
 *   · Por rol: si se concede el permiso a DMIP_INSPECCIONES, sin DIRECTOR sigue en 403 (2026-11-10).
 *
 * Datos propios con el prefijo PRUEBA_REP. Se borran antes y después.
 */

import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import {
  AccesoFormulario,
  AreaPersonal,
  RolDepartamental,
} from '@prisma/client';
import type { Server } from 'node:http';
import cookieParser from 'cookie-parser';
import request from 'supertest';

import { AppModule } from '../src/app.module';
import { PermisosService } from '../src/common/auth/application/permisos.service';
import { CaducidadReportesService } from '../src/modules/reportes/application/caducidad-reportes.service';
import { TrabajadorReportesService } from '../src/modules/reportes/application/trabajador-reportes.service';
import { firmarSesion } from '../src/common/auth/token-sesion';
import { appConfig } from '../src/config/app.config';
import { AllExceptionsFilter } from '../src/common/filters/http-exception.filter';
import { correlacionMiddleware } from '../src/common/interceptors/correlacion.middleware';
import { LoggerService } from '../src/common/logger/logger.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { como } from './identidad-de-prueba';
import { cargarJornadas, JORNADAS } from './jornadas-de-prueba';

const PREFIJO = 'PRUEBA_REP';
const API = '/api/v1';
const OPERATIVOS = '1';
const INSPECCIONES = '2';
const DAF = '4';
const DIRECCION = '5';
/** Un martes lejano: no choca con datos reales ni con «hoy». */
const FECHA = '2031-06-10';
const DIA = new Date(`${FECHA}T00:00:00.000Z`);
const PERIODO = 'desde=2031-06-09&hasta=2031-06-11';
const PLACA = 'PRBREP01';
/** La marca UTF-8 con que empieza el CSV. */
const BOM = String.fromCharCode(0xfeff);
const TIPOS = ['operativos', 'personal', 'transporte', 'zonas'] as const;

/** Una persona con DIRECTOR y un rol departamental a la vez (las identidades de prueba llevan uno). */
const directorEInspecciones = (): Record<string, string> => ({
  Cookie: `${appConfig.sesion.cookie.nombre}=${firmarSesion({
    usuarioId: 5,
    roles: [RolDepartamental.DIRECTOR, RolDepartamental.DMIP_INSPECCIONES],
    nombre: 'Dirección con Inspecciones',
    funcionarioId: null,
    usuarioAuth: 'prueba.director-inspecciones',
    tokenAuth: null,
  })}`,
});

interface ReporteOperativos {
  alcance: {
    todaLaAmc: boolean;
    texto: string;
    formularios: { id: number; numero: number }[];
  };
  indicadores: Record<
    string,
    { valor: number | null; anterior: number | null }
  >;
  porDia: {
    fecha: string;
    total: number;
    porDepartamento: Record<string, number>;
  }[];
  porFormulario: { numero: number; operativos: number }[];
}

describe('Reportes · permisos, alcance y conteo · integración', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const formularios: Record<number, number> = {};
  const zonas: { id: number; nombre: string }[] = [];
  const personas: number[] = [];

  const servidor = (): Server => app.getHttpServer() as Server;

  const limpiar = async (): Promise<void> => {
    await prisma.operativo.deleteMany({
      where: { formulario: { codigo: { startsWith: PREFIJO } } },
    });
    await prisma.conductor.deleteMany({
      where: { nombreCompleto: { startsWith: PREFIJO } },
    });
    await prisma.vehiculo.deleteMany({ where: { placa: PLACA } });
    await prisma.cuadroDiario.deleteMany({ where: { fecha: DIA } });
    await prisma.formulario.deleteMany({
      where: { codigo: { startsWith: PREFIJO } },
    });
    await prisma.funcionario.deleteMany({
      where: { apellidos: { startsWith: PREFIJO } },
    });
    // Generador (2026-11-10): ejecuciones y plantillas de las identidades de esta suite.
    await prisma.reporteEjecucion.deleteMany({
      where: { usuarioId: { in: [2, 5, 99] } },
    });
    await prisma.reportePlantilla.deleteMany({
      where: { usuarioId: { in: [5, 99] } },
    });
  };

  const reporte = (tipo: string, usuario: string, filtros = '') =>
    request(servidor())
      .get(`${API}/reportes/${tipo}?${PERIODO}${filtros}`)
      .set(como(usuario));
  const operativos = (usuario: string, filtros = '') =>
    reporte('operativos', usuario, filtros);

  beforeAll(async () => {
    const modulo = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = modulo.createNestApplication({ bufferLogs: true });
    app.use(correlacionMiddleware);
    app.use(cookieParser());
    app.setGlobalPrefix('api/v1');
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    app.useGlobalFilters(new AllExceptionsFilter(app.get(LoggerService)));
    await app.init();

    prisma = app.get(PrismaService);
    await cargarJornadas(prisma);
    await limpiar();

    // 1 de Operativos; 5 y 6 patrullas de Inspecciones (el DMIT aporta); 8 de Inspecciones.
    const definiciones = [
      {
        numero: 1,
        dueno: RolDepartamental.DMIP_OPERATIVOS,
        agrupa: false,
        aporta: false,
      },
      {
        numero: 5,
        dueno: RolDepartamental.DMIP_INSPECCIONES,
        agrupa: true,
        aporta: true,
      },
      {
        numero: 6,
        dueno: RolDepartamental.DMIP_INSPECCIONES,
        agrupa: true,
        aporta: true,
      },
      {
        numero: 8,
        dueno: RolDepartamental.DMIP_INSPECCIONES,
        agrupa: true,
        aporta: false,
      },
    ];
    for (const d of definiciones) {
      const creado = await prisma.formulario.create({
        data: {
          numero: d.numero,
          codigo: `${PREFIJO}_${d.numero}`,
          nombre: `REPORTE DE PRUEBA ${d.numero}`,
          colorFondo: '#EEEEEE',
          colorAcento: '#000000',
          colorNombre: 'gris',
          rolDueno: d.dueno,
          variosPorPersona: d.agrupa,
          esPatrulla: d.aporta,
          orden: d.numero,
          roles: {
            create: [
              { rol: d.dueno, acceso: AccesoFormulario.ESCRITURA },
              ...(d.aporta
                ? [
                    {
                      rol: RolDepartamental.DMIT_INSTRUCTOR,
                      acceso: AccesoFormulario.APORTA,
                      cupo: 1,
                    },
                  ]
                : []),
            ],
          },
        },
      });
      formularios[d.numero] = creado.id;
    }

    for (const [indice, area] of [
      AreaPersonal.GENERAL,
      AreaPersonal.TECNICO,
      AreaPersonal.INSTRUCCION,
      AreaPersonal.OPERATIVOS,
    ].entries()) {
      const ficha = await prisma.funcionario.create({
        data: {
          cedula: `99770000${indice}0`,
          apellidos: `${PREFIJO}_${indice}`,
          nombres: 'PERSONA',
          area,
          direccion:
            area === AreaPersonal.INSTRUCCION
              ? RolDepartamental.DMIT_INSTRUCTOR
              : RolDepartamental.DMIP_INSPECCIONES,
          jornadaLaboralId: JORNADAS.lv,
        },
      });
      personas.push(ficha.id);
    }

    const cuadro = await prisma.cuadroDiario.create({
      data: {
        fecha: DIA,
        ordenTrabajo: `${PREFIJO}-CUADRO`,
        nroSemana: 24,
        anioSemana: 2031,
      },
    });
    let secuencial = 0;
    const codigo = (
      numero: number,
      rol: RolDepartamental,
      persona: number,
      grupoRegistro = randomUUID(),
    ) => {
      secuencial += 1;
      return prisma.operativo.create({
        data: {
          cuadroId: cuadro.id,
          formularioId: formularios[numero],
          identificador: `${PREFIJO}-${numero}-${String(secuencial).padStart(3, '0')}`,
          secuencial,
          horaInicio: '08:00',
          horaFin: '16:00',
          esNocturno: false,
          duracionHoras: 8,
          puntoLibre: 'Punto de prueba',
          tipoTransporte: numero === 1 ? 'PROPIOS_MEDIOS' : 'COMPLETO',
          tipoLibre: 'Tipo de prueba',
          grupoRegistro,
          creadoPorRol: rol,
          creadoPor: 1,
          modificadoPorRol: rol,
          modificadoPor: 1,
          personal: {
            create: [
              {
                funcionarioId: persona,
                asignadoPorRol: rol,
                departamento: rol,
              },
            ],
          },
        },
      });
    };

    // Dos zonas de la ciudad del maestro (las siembra la migración de catálogos).
    zonas.push(
      ...(await prisma.zonal.findMany({
        where: { activo: true, esDmq: false },
        orderBy: { orden: 'asc' },
        take: 2,
        select: { id: true, nombre: true },
      })),
    );
    const cubrir = (operativoId: number, zonaId: number) =>
      prisma.operativoZonal.create({ data: { operativoId, zonalId: zonaId } });

    // Un operativo suelto del 1, en propios medios, en la zona A.
    const suelto = await codigo(
      1,
      RolDepartamental.DMIP_OPERATIVOS,
      personas[3],
    );
    await cubrir(suelto.id, zonas[0].id);
    // La patrulla del 5: General y Técnico de Inspecciones, e Instrucción que aporta el DMIT.
    const patrulla = randomUUID();
    const representante = await codigo(
      5,
      RolDepartamental.DMIP_INSPECCIONES,
      personas[0],
      patrulla,
    );
    await codigo(5, RolDepartamental.DMIP_INSPECCIONES, personas[1], patrulla);
    await codigo(5, RolDepartamental.DMIT_INSTRUCTOR, personas[2], patrulla);
    // El registro por zonas del 8: una persona, tres códigos, en las zonas A y B.
    const porZonas = randomUUID();
    for (let i = 0; i < 3; i += 1) {
      const creado = await codigo(
        8,
        RolDepartamental.DMIP_INSPECCIONES,
        personas[0],
        porZonas,
      );
      await cubrir(creado.id, zonas[i === 0 ? 0 : 1].id);
    }

    // La DAF asignó la patrulla: dos tramos del representante (dejar 07:00 y retirar 16:00).
    const conductor = await prisma.conductor.create({
      data: { cedula: '9977000999', nombreCompleto: `${PREFIJO} CONDUCTOR` },
    });
    const vehiculo = await prisma.vehiculo.create({
      data: { placa: PLACA, descripcion: `${PREFIJO} camioneta` },
    });
    for (const [tipo, horaInicio, horaFin] of [
      ['DEJAR', '07:00', '08:00'],
      ['RETIRAR', '16:00', '17:00'],
    ] as const) {
      await prisma.tramoTransporte.create({
        data: {
          operativoId: representante.id,
          conductorId: conductor.id,
          vehiculoId: vehiculo.id,
          fecha: DIA,
          tipo,
          horaInicio,
          horaFin,
          creadoPor: 1,
        },
      });
    }
    await prisma.operativo.updateMany({
      where: { grupoRegistro: patrulla },
      data: {
        estadoTransporte: 'ASIGNADO',
        conductorId: conductor.id,
        vehiculoId: vehiculo.id,
      },
    });
  });

  afterAll(async () => {
    await limpiar();
    await app.close();
  });

  const descargar = (ruta: string, usuario: Record<string, string>) =>
    request(servidor())
      .get(`${API}${ruta}`)
      .set(usuario)
      .buffer(true)
      .parse((res, callback) => {
        const partes: Buffer[] = [];
        res.on('data', (parte: Buffer) => partes.push(parte));
        res.on('end', () => callback(null, Buffer.concat(partes)));
      });

  const trazasDesde = async (
    desde: Date,
  ): Promise<{ campos: Record<string, string | null>; roles: string[] }> => {
    const trazas = await prisma.auditoria.findMany({
      where: { entidad: 'reporte', momento: { gte: desde } },
    });
    const campos: Record<string, string | null> = {};
    for (const t of trazas) campos[t.campo ?? ''] = t.valorNuevo;
    return { campos, roles: trazas.map((t) => String(t.rol)) };
  };

  describe('permisos: por ahora solo la Dirección', () => {
    it.each(TIPOS)(
      'DMIP_INSPECCIONES sin DIRECTOR no abre %s (403)',
      async (tipo) => {
        await reporte(tipo, INSPECCIONES).expect(403);
      },
    );

    it.each(TIPOS)('la DAF no abre %s (403)', async (tipo) => {
      await reporte(tipo, DAF).expect(403);
    });

    it('DMIP_OPERATIVOS tampoco abre operativos (403)', async () => {
      await operativos(OPERATIVOS).expect(403);
    });

    it('nadie más exporta: Excel y PDF responden 403 sin el permiso', async () => {
      await request(servidor())
        .get(`${API}/reportes/operativos/pdf?${PERIODO}`)
        .set(como(INSPECCIONES))
        .expect(403);
      await request(servidor())
        .get(`${API}/reportes/transporte/xlsx?${PERIODO}`)
        .set(como(DAF))
        .expect(403);
    });

    it('la matriz sembrada otorga los cuatro permisos SOLO a DIRECTOR', async () => {
      const filas = await prisma.rolPermiso.findMany({
        where: { permisoCodigo: { startsWith: 'reportes:' } },
      });
      expect(new Set(filas.map((f) => f.rol))).toEqual(
        new Set([RolDepartamental.DIRECTOR]),
      );
      expect(filas.map((f) => f.permisoCodigo).sort()).toEqual(
        TIPOS.map((t) => `reportes:${t}`).sort(),
      );
    });
  });

  it('la Dirección ve toda la AMC: la patrulla y el registro por zonas cuentan 1', async () => {
    const { body } = (await operativos(DIRECCION).expect(200)) as {
      body: ReporteOperativos;
    };

    expect(body.alcance).toMatchObject({
      todaLaAmc: true,
      texto: 'toda la AMC',
    });
    expect(body.indicadores.operativos.valor).toBe(3);
    expect(body.indicadores.codigos.valor).toBe(7);
    expect(body.indicadores.personas.valor).toBe(4);
    const dia = body.porDia.find((d) => d.fecha === FECHA);
    expect(dia).toMatchObject({
      total: 3,
      porDepartamento: {
        DMIP_OPERATIVOS: 1,
        DMIP_INSPECCIONES: 2,
        DMIT_INSTRUCTOR: 0,
      },
    });
    expect(body.porDia).toHaveLength(3);
  });

  it('con DIRECTOR y un rol departamental ve toda la AMC (no se recorta a sus formularios)', async () => {
    const { body } = (await request(servidor())
      .get(`${API}/reportes/operativos?${PERIODO}`)
      .set(directorEInspecciones())
      .expect(200)) as { body: ReporteOperativos };
    expect(body.alcance).toMatchObject({
      todaLaAmc: true,
      texto: 'toda la AMC',
    });
    expect(body.alcance.formularios.map((f) => f.numero)).toContain(1);
    expect(body.indicadores.operativos.valor).toBe(3);
  });

  it('la Dirección filtra por departamento', async () => {
    const { body } = (await operativos(
      DIRECCION,
      '&departamento=DMIP_INSPECCIONES',
    ).expect(200)) as { body: ReporteOperativos };
    expect(body.indicadores.operativos.valor).toBe(2);
  });

  it('la Dirección filtra por formulario y por zonal', async () => {
    const porFormulario = (await operativos(
      DIRECCION,
      `&formularioId=${formularios[1]}`,
    ).expect(200)) as { body: ReporteOperativos };
    expect(porFormulario.body.indicadores.operativos.valor).toBe(1);
    const porZonal = (await operativos(
      DIRECCION,
      `&zonaId=${zonas[1].id}`,
    ).expect(200)) as { body: ReporteOperativos };
    expect(porZonal.body.indicadores.operativos.valor).toBe(1);
  });

  it('un periodo de 93 días se rechaza con 400', async () => {
    await request(servidor())
      .get(`${API}/reportes/operativos?desde=2031-03-11&hasta=2031-06-11`)
      .set(como(DIRECCION))
      .expect(400);
  });

  describe('personal y carga', () => {
    interface ReportePersonal {
      alcance: { todaLaAmc: boolean };
      indicadores: Record<string, { valor: number | null }>;
      porPersona: Record<string, unknown>[];
    }

    it('la Dirección: la persona de la patrulla y del registro por zonas suma 2 operativos, sin datos de contacto', async () => {
      const { body } = (await reporte('personal', DIRECCION).expect(200)) as {
        body: ReportePersonal;
      };
      expect(body.alcance.todaLaAmc).toBe(true);
      const fila = body.porPersona.find((p) => p.id === personas[0]);
      expect(fila).toMatchObject({ operativos: 2, horas: 16 });
      for (const persona of body.porPersona) {
        expect(persona).not.toHaveProperty('cedula');
        expect(persona).not.toHaveProperty('telefono');
        expect(persona).not.toHaveProperty('correoInstitucional');
      }
    });
  });

  describe('transporte', () => {
    interface ReporteTransporte {
      alcance: { todaLaAmc: boolean };
      indicadores: Record<string, { valor: number | null }>;
      porVehiculo: Record<string, unknown>[];
      propiosMedios: number;
    }

    it('la Dirección ve toda la AMC: la patrulla es UNA solicitud y la placa sale con su jornada', async () => {
      const { body } = (await reporte('transporte', DIRECCION).expect(200)) as {
        body: ReporteTransporte;
      };
      expect(body.alcance.todaLaAmc).toBe(true);
      // Solicitudes: la patrulla (asignada) y el registro por zonas (pendiente).
      expect(body.indicadores.solicitudes.valor).toBe(2);
      expect(body.indicadores.asignadas.valor).toBe(1);
      expect(body.indicadores.pendientes.valor).toBe(1);
      expect(body.propiosMedios).toBe(1);
      expect(body.porVehiculo).toEqual([
        expect.objectContaining({
          placa: PLACA,
          traslados: 2,
          diasConSalida: 1,
          horas: 10,
          hojasEmitidas: 0,
          hojasTotal: 1,
          hojaRuta: 'PENDIENTE',
        }),
      ]);
    });
  });

  describe('zonas', () => {
    it('el registro por zonas cuenta en cada zona que atiende', async () => {
      const { body } = (await reporte('zonas', DIRECCION).expect(200)) as {
        body: {
          indicadores: Record<string, { valor: number }>;
          porZonal: { zonaId: number; operativos: number }[];
        };
      };
      expect(body.indicadores.operativos.valor).toBe(3);
      const de = (zonaId: number) =>
        body.porZonal.find((z) => z.zonaId === zonaId)?.operativos;
      // Zona A: el suelto del 1 y el registro por zonas; zona B: el registro por zonas.
      expect(de(zonas[0].id)).toBe(2);
      expect(de(zonas[1].id)).toBe(1);
      expect(body.indicadores.variasZonas.valor).toBe(1);
    });
  });

  describe('exportaciones de la Dirección', () => {
    it.each(TIPOS)(
      'el PDF y el Excel de %s salen y cada uno deja su traza',
      async (tipo) => {
        const desdePdf = new Date();
        const pdf = await descargar(
          `/reportes/${tipo}/pdf?${PERIODO}`,
          como(DIRECCION),
        ).expect(200);
        expect(pdf.headers['content-type']).toContain('application/pdf');
        expect(pdf.headers['content-disposition']).toContain(
          `reporte-${tipo}-2031-06-09-al-2031-06-11.pdf`,
        );
        expect((pdf.body as Buffer).subarray(0, 4).toString()).toBe('%PDF');
        const trazaPdf = await trazasDesde(desdePdf);
        expect(trazaPdf.campos).toMatchObject({
          reporte: tipo,
          formato: 'pdf',
          alcance: 'toda la AMC',
        });
        expect(
          trazaPdf.roles.every((r) => r === String(RolDepartamental.DIRECTOR)),
        ).toBe(true);

        const desdeXlsx = new Date();
        const xlsx = await descargar(
          `/reportes/${tipo}/xlsx?${PERIODO}`,
          como(DIRECCION),
        ).expect(200);
        expect(xlsx.headers['content-type']).toContain('spreadsheetml');
        // Un .xlsx es un ZIP: empieza con «PK».
        expect((xlsx.body as Buffer).subarray(0, 2).toString()).toBe('PK');
        const trazaXlsx = await trazasDesde(desdeXlsx);
        expect(trazaXlsx.campos).toMatchObject({
          reporte: tipo,
          formato: 'xlsx',
        });
      },
    );

    it('la traza guarda los filtros con los que se exportó', async () => {
      const desde = new Date();
      await descargar(
        `/reportes/operativos/pdf?${PERIODO}&departamento=DMIP_INSPECCIONES&formularioId=${formularios[5]}`,
        como(DIRECCION),
      ).expect(200);
      const { campos } = await trazasDesde(desde);
      expect(JSON.parse(campos.filtros ?? '{}')).toMatchObject({
        desde: '2031-06-09',
        hasta: '2031-06-11',
        departamento: 'DMIP_INSPECCIONES',
        formularioId: formularios[5],
      });
    });

    it('el CSV sale con las columnas en el orden pedido (generador, 2026-11-10)', async () => {
      const csv = await descargar(
        `/reportes/zonas/csv?${PERIODO}&columnas=pct,zonal,operativos`,
        como(DIRECCION),
      ).expect(200);
      expect(csv.headers['content-type']).toContain('text/csv');
      const [titulos] = (csv.body as Buffer)
        .toString('utf8')
        .replace(BOM, '')
        .split('\r\n');
      expect(titulos).toBe('% del total;Zonal;Operativos');
    });

    it('un formato inventado o una columna que no existe es 400', async () => {
      await request(servidor())
        .get(`${API}/reportes/operativos/doc?${PERIODO}`)
        .set(como(DIRECCION))
        .expect(400);
      const { body } = await request(servidor())
        .get(`${API}/reportes/personal/xlsx?${PERIODO}&columnas=persona,cedula`)
        .set(como(DIRECCION))
        .expect(400);
      expect((body as { mensaje: string }).mensaje).toBe(
        'La columna «cedula» no existe en este reporte.',
      );
    });

    it('«Descargar ahora» no pasa de 31 días', async () => {
      const { body } = await request(servidor())
        .get(`${API}/reportes/operativos/pdf?desde=2031-05-01&hasta=2031-06-10`)
        .set(como(DIRECCION))
        .expect(400);
      expect((body as { mensaje: string }).mensaje).toBe(
        'Para más de 31 días use «Generar en segundo plano».',
      );
    });
  });

  /*
   * GENERADOR Y CENTRO DE DESCARGAS (2026-11-10). El trabajador no corre solo en las pruebas
   * (REPORTES_TRABAJADOR=false): se le pide cada paso con `procesarSiguiente`.
   */
  describe('generador y centro de descargas', () => {
    const trabajador = () => app.get(TrabajadorReportesService);
    /** Otra persona de la Dirección: no ve lo de la primera. */
    const otraDireccion = (): Record<string, string> => ({
      Cookie: `${appConfig.sesion.cookie.nombre}=${firmarSesion({
        usuarioId: 99,
        roles: [RolDepartamental.DIRECTOR],
        nombre: 'Otra Dirección',
        funcionarioId: null,
        usuarioAuth: 'prueba.otra-direccion',
        tokenAuth: null,
      })}`,
    });
    const pedido = (parcial: Record<string, unknown> = {}) => ({
      tipo: 'operativos',
      formato: 'csv',
      filtros: { desde: '2031-06-09', hasta: '2031-06-11' },
      columnas: ['fecha', 'identificador', 'personal'],
      ...parcial,
    });
    const encolar = (cuerpo: object, usuario = como(DIRECCION)) =>
      request(servidor())
        .post(`${API}/reportes/ejecuciones`)
        .set(usuario)
        .send(cuerpo);
    const centro = async (usuario = como(DIRECCION)) =>
      (
        await request(servidor())
          .get(`${API}/reportes/ejecuciones`)
          .set(usuario)
          .expect(200)
      ).body as {
        ejecuciones: {
          id: string;
          estado: string;
          progreso: number;
          motivoFallo: string | null;
          filas: number | null;
          tamanoBytes: number | null;
          caducaEn: string | null;
          nombreArchivo: string;
        }[];
        conteo: Record<string, number>;
        noVistos: number;
      };

    beforeEach(async () => {
      await prisma.reporteEjecucion.deleteMany({
        where: { usuarioId: { in: [5, 99] } },
      });
    });

    it('otros roles no abren nada del generador (403)', async () => {
      for (const usuario of [INSPECCIONES, DAF]) {
        await request(servidor())
          .get(`${API}/reportes/configuracion`)
          .set(como(usuario))
          .expect(403);
        await request(servidor())
          .get(`${API}/reportes/ejecuciones`)
          .set(como(usuario))
          .expect(403);
        await encolar(pedido(), como(usuario)).expect(403);
        await request(servidor())
          .get(`${API}/reportes/plantillas`)
          .set(como(usuario))
          .expect(403);
      }
    });

    it('la configuración trae los topes y, de cada reporte, su alcance y su catálogo', async () => {
      const { body } = await request(servidor())
        .get(`${API}/reportes/configuracion`)
        .set(como(DIRECCION))
        .expect(200);
      const configuracion = body as {
        rangoMaxDias: number;
        descargaDirectaMaxDias: number;
        caducidadDias: number;
        tipos: {
          tipo: string;
          alcance: { texto: string };
          columnas: { clave: string; porDefecto: boolean }[];
        }[];
      };
      expect(configuracion).toMatchObject({
        rangoMaxDias: 92,
        descargaDirectaMaxDias: 31,
        caducidadDias: 7,
      });
      expect(configuracion.tipos.map((t) => t.tipo)).toEqual([...TIPOS]);
      expect(configuracion.tipos[0].alcance.texto).toBe('toda la AMC');
      const claves = configuracion.tipos.flatMap((t) =>
        t.columnas.map((c) => c.clave),
      );
      expect(claves).not.toContain('cedula');
    });

    it('la estimación cuenta las filas de la tabla: la patrulla es una fila', async () => {
      const { body } = await request(servidor())
        .get(
          `${API}/reportes/estimacion?tipo=operativos&formato=xlsx&${PERIODO}&columnas=fecha,identificador`,
        )
        .set(como(DIRECCION))
        .expect(200);
      const estimacion = body as { filas: number; bytes: number; dias: number };
      // Mismo conteo que el reporte en pantalla: un operativo es un registro.
      const { body: reporte } = await operativos(DIRECCION).expect(200);
      expect(estimacion.filas).toBe(
        (reporte as { indicadores: { operativos: { valor: number } } })
          .indicadores.operativos.valor,
      );
      expect(estimacion.dias).toBe(3);
      expect(estimacion.bytes).toBeGreaterThan(0);
    });

    it('en cola → generando → listo, se descarga con su traza y la campana lo cuenta', async () => {
      const { body: encolada } = await encolar(pedido()).expect(202);
      const id = (encolada as { id: string; estado: string }).id;
      expect((encolada as { estado: string }).estado).toBe('EN_COLA');

      expect(await trabajador().procesarSiguiente()).toBe(true);
      expect(await trabajador().procesarSiguiente()).toBe(false);

      const lista = await centro();
      const [fila] = lista.ejecuciones;
      expect(fila).toMatchObject({
        id,
        estado: 'LISTO',
        progreso: 100,
        nombreArchivo: 'reporte-operativos-2031-06-09-al-2031-06-11.csv',
      });
      expect(fila.tamanoBytes).toBeGreaterThan(0);
      expect(new Date(fila.caducaEn ?? 0).getTime()).toBeGreaterThan(
        Date.now() + 6 * 24 * 60 * 60 * 1000,
      );
      expect(lista.noVistos).toBe(1);
      expect(lista.conteo.LISTO).toBe(1);

      const desde = new Date();
      const archivo = await descargar(
        `/reportes/ejecuciones/${id}/archivo`,
        como(DIRECCION),
      ).expect(200);
      const [titulos] = (archivo.body as Buffer)
        .toString('utf8')
        .replace(BOM, '')
        .split('\r\n');
      expect(titulos).toBe('Fecha;Identificador;Personal');
      const traza = await prisma.auditoria.findMany({
        where: { entidad: 'reporte_ejecucion', momento: { gte: desde } },
      });
      expect(traza.map((t) => t.accion)).toContain('DESCARGAR');
      expect(traza.find((t) => t.campo === 'ejecucion')?.valorNuevo).toBe(id);
      expect((await centro()).noVistos).toBe(0);
    });

    it('otra persona no ve ni descarga lo ajeno (404)', async () => {
      const { body } = await encolar(pedido()).expect(202);
      const id = (body as { id: string }).id;
      await trabajador().procesarSiguiente();
      expect((await centro(otraDireccion())).ejecuciones).toEqual([]);
      await request(servidor())
        .get(`${API}/reportes/ejecuciones/${id}/archivo`)
        .set(otraDireccion())
        .expect(404);
      await request(servidor())
        .get(`${API}/reportes/ejecuciones/no-es-un-uuid/archivo`)
        .set(como(DIRECCION))
        .expect(404);
    });

    it('un pedido que no se podría generar se rechaza al encolar', async () => {
      await encolar(
        pedido({ filtros: { desde: '2031-01-01', hasta: '2031-06-11' } }),
      ).expect(400);
      await encolar(pedido({ columnas: [] })).expect(400);
      await encolar(pedido({ formato: 'doc' })).expect(400);
    });

    it('cancelar deja FALLIDO con su motivo, y reintentar lo devuelve a la cola', async () => {
      const { body } = await encolar(pedido()).expect(202);
      const id = (body as { id: string }).id;
      const { body: cancelada } = await request(servidor())
        .post(`${API}/reportes/ejecuciones/${id}/cancelar`)
        .set(como(DIRECCION))
        .expect(200);
      expect(cancelada).toMatchObject({
        estado: 'FALLIDO',
        motivoFallo: 'Cancelado por el usuario.',
      });
      expect(await trabajador().procesarSiguiente()).toBe(false);
      await request(servidor())
        .get(`${API}/reportes/ejecuciones/${id}/archivo`)
        .set(como(DIRECCION))
        .expect(409);

      const { body: reintentada } = await request(servidor())
        .post(`${API}/reportes/ejecuciones/${id}/reintentar`)
        .set(como(DIRECCION))
        .expect(202);
      expect(reintentada).toMatchObject({
        estado: 'EN_COLA',
        motivoFallo: null,
      });
      await trabajador().procesarSiguiente();
      expect((await centro()).ejecuciones[0].estado).toBe('LISTO');
    });

    it('al caducar se borra el archivo (410) y «Volver a generar» lo rehace', async () => {
      const { body } = await encolar(pedido({ formato: 'pdf' })).expect(202);
      const id = (body as { id: string }).id;
      await trabajador().procesarSiguiente();

      const ocho = new Date(Date.now() + 8 * 24 * 60 * 60 * 1000);
      expect(
        await app.get(CaducidadReportesService).caducarVencidos(ocho),
      ).toBeGreaterThanOrEqual(1);
      expect((await centro()).ejecuciones[0].estado).toBe('CADUCADO');
      await request(servidor())
        .get(`${API}/reportes/ejecuciones/${id}/archivo`)
        .set(como(DIRECCION))
        .expect(410);

      await request(servidor())
        .post(`${API}/reportes/ejecuciones/${id}/reintentar`)
        .set(como(DIRECCION))
        .expect(202);
      await trabajador().procesarSiguiente();
      await descargar(
        `/reportes/ejecuciones/${id}/archivo`,
        como(DIRECCION),
      ).expect(200);
    });

    it('«Quitar» y «Quitar caducados» los sacan del centro', async () => {
      const { body } = await encolar(pedido()).expect(202);
      const id = (body as { id: string }).id;
      await request(servidor())
        .delete(`${API}/reportes/ejecuciones/${id}`)
        .set(como(DIRECCION))
        .expect(204);
      expect((await centro()).ejecuciones).toEqual([]);
      expect(await trabajador().procesarSiguiente()).toBe(false);

      await encolar(pedido()).expect(202);
      await trabajador().procesarSiguiente();
      await app
        .get(CaducidadReportesService)
        .caducarVencidos(new Date(Date.now() + 8 * 24 * 60 * 60 * 1000));
      const { body: quitados } = await request(servidor())
        .post(`${API}/reportes/ejecuciones/quitar-caducados`)
        .set(como(DIRECCION))
        .expect(200);
      expect(quitados).toEqual({ quitados: 1 });
      expect((await centro()).ejecuciones).toEqual([]);
    });

    it('no admite más de 3 en curso por persona (429)', async () => {
      for (let i = 0; i < 3; i += 1) await encolar(pedido()).expect(202);
      await encolar(pedido()).expect(429);
      // Otra persona tiene su propio cupo.
      await encolar(pedido(), otraDireccion()).expect(202);
    });

    it('la descarga directa también queda en el centro, ya vista', async () => {
      await descargar(
        `/reportes/personal/xlsx?${PERIODO}&columnas=persona,horas`,
        como(DIRECCION),
      ).expect(200);
      const lista = await centro();
      expect(lista.ejecuciones[0]).toMatchObject({
        estado: 'LISTO',
        nombreArchivo: 'reporte-personal-2031-06-09-al-2031-06-11.xlsx',
      });
      expect(lista.noVistos).toBe(0);
    });

    describe('título y aviso de duplicado (2026-11-10)', () => {
      type Repetida = {
        codigo?: string;
        detalles: {
          ejecucion: {
            id: string;
            titulo: string;
            formato: string;
            caducaEn: string | null;
          };
        };
      };
      const listaUna = async (cuerpo: object) => {
        await encolar(cuerpo).expect(202);
        expect(await trabajador().procesarSiguiente()).toBe(true);
        return (await centro()).ejecuciones[0] as unknown as {
          id: string;
          titulo: string;
          plantillaId: number | null;
        };
      };

      it('el título es el reporte y su filtro principal: zonal, departamento o todas', async () => {
        const todas = await listaUna(pedido());
        expect(todas.titulo).toBe('Operativos · Todas las zonas');
        const zonal = await listaUna(
          pedido({
            filtros: {
              desde: '2031-06-09',
              hasta: '2031-06-11',
              zonaId: zonas[0].id,
              departamento: 'DMIP_INSPECCIONES',
            },
          }),
        );
        expect(zonal.titulo).toBe(`Operativos · ${zonas[0].nombre}`);
        const departamento = await listaUna(
          pedido({
            formato: 'xlsx',
            filtros: {
              desde: '2031-06-09',
              hasta: '2031-06-11',
              departamento: 'DMIP_INSPECCIONES',
            },
          }),
        );
        expect(departamento.titulo).toBe('Operativos · DMIP Inspecciones');
      });

      it('con plantilla, el título es su nombre; una plantilla ajena es 404', async () => {
        const { body } = await request(servidor())
          .post(`${API}/reportes/plantillas`)
          .set(como(DIRECCION))
          .send({
            nombre: 'Semanal de prueba',
            tipo: 'operativos',
            periodo: 'semana',
            columnas: ['fecha', 'identificador', 'personal'],
            formato: 'csv',
            filtros: {},
          })
          .expect(201);
        const plantillaId = (body as { id: number }).id;
        await encolar(pedido({ plantillaId }), otraDireccion()).expect(404);
        const fila = await listaUna(pedido({ plantillaId }));
        expect(fila).toMatchObject({
          titulo: 'Semanal de prueba',
          plantillaId,
        });
        await prisma.reportePlantilla.deleteMany({
          where: { id: plantillaId },
        });
      });

      it('el mismo reporte listo da 409 REPORTE_YA_LISTO, en segundo plano y al descargar ahora', async () => {
        const lista = await listaUna(pedido());
        const repetida = await encolar(pedido()).expect(409);
        expect(repetida.body as Repetida).toMatchObject({
          detalles: {
            ejecucion: {
              id: lista.id,
              titulo: 'Operativos · Todas las zonas',
              formato: 'csv',
            },
          },
        });
        const ahora = `/reportes/operativos/csv?desde=2031-06-09&hasta=2031-06-11&columnas=fecha,identificador,personal`;
        await descargar(ahora, como(DIRECCION)).expect(409);
        // Otro orden de columnas u otra persona: no es el mismo reporte.
        await encolar(
          pedido({ columnas: ['identificador', 'fecha', 'personal'] }),
        ).expect(202);
        await encolar(pedido(), otraDireccion()).expect(202);
      });

      it('con repetir se genera de nuevo; caducado o quitado ya no cuenta', async () => {
        const lista = await listaUna(pedido());
        await encolar(pedido({ repetir: true })).expect(202);
        await descargar(
          `/reportes/operativos/csv?desde=2031-06-09&hasta=2031-06-11&columnas=fecha,identificador,personal&repetir=true`,
          como(DIRECCION),
        ).expect(200);
        await prisma.reporteEjecucion.updateMany({
          where: { usuarioId: 5 },
          data: { caducaEn: new Date(Date.now() - 1000) },
        });
        await encolar(pedido()).expect(202);
        await request(servidor())
          .delete(`${API}/reportes/ejecuciones/${lista.id}`)
          .set(como(DIRECCION))
          .expect(204);
      });
    });

    describe('plantillas', () => {
      const nueva = (parcial: Record<string, unknown> = {}) => ({
        nombre: 'Operativos del mes por zonal',
        tipo: 'operativos',
        periodo: 'mes',
        columnas: ['identificador', 'fecha', 'zonal'],
        formato: 'xlsx',
        filtros: { zonaId: zonas[0].id },
        ...parcial,
      });

      beforeEach(async () => {
        await prisma.reportePlantilla.deleteMany({
          where: { usuarioId: { in: [5, 99] } },
        });
      });

      it('se guarda, se lista solo a su dueño y se quita', async () => {
        const { body } = await request(servidor())
          .post(`${API}/reportes/plantillas`)
          .set(como(DIRECCION))
          .send(nueva())
          .expect(201);
        expect(body).toMatchObject({
          nombre: 'Operativos del mes por zonal',
          periodo: 'mes',
          columnas: ['identificador', 'fecha', 'zonal'],
          filtros: { zonaId: zonas[0].id, formularioId: null },
        });
        const id = (body as { id: number }).id;
        const mias = await request(servidor())
          .get(`${API}/reportes/plantillas`)
          .set(como(DIRECCION))
          .expect(200);
        expect(mias.body).toHaveLength(1);
        const ajenas = await request(servidor())
          .get(`${API}/reportes/plantillas`)
          .set(otraDireccion())
          .expect(200);
        expect(ajenas.body).toEqual([]);
        await request(servidor())
          .delete(`${API}/reportes/plantillas/${id}`)
          .set(otraDireccion())
          .expect(404);
        await request(servidor())
          .delete(`${API}/reportes/plantillas/${id}`)
          .set(como(DIRECCION))
          .expect(204);
      });

      it('nombre obligatorio, sin repetir, y columnas del catálogo', async () => {
        await request(servidor())
          .post(`${API}/reportes/plantillas`)
          .set(como(DIRECCION))
          .send(nueva({ nombre: '   ' }))
          .expect(400);
        await request(servidor())
          .post(`${API}/reportes/plantillas`)
          .set(como(DIRECCION))
          .send(nueva({ columnas: ['cedula'] }))
          .expect(400);
        await request(servidor())
          .post(`${API}/reportes/plantillas`)
          .set(como(DIRECCION))
          .send(nueva())
          .expect(201);
        const { body } = await request(servidor())
          .post(`${API}/reportes/plantillas`)
          .set(como(DIRECCION))
          .send(nueva({ nombre: 'OPERATIVOS DEL MES POR ZONAL' }))
          .expect(409);
        expect((body as { mensaje: string }).mensaje).toContain(
          'Ya tiene una plantilla llamada',
        );
      });
    });
  });

  /*
   * EL RECORTE QUEDA PREPARADO. Si «Permisos por rol» concede un reporte a un departamental, el
   * servidor lo acota a los formularios que escribe o aporta, sin desplegar. Se concede aquí con una
   * fila en t_rol_permiso (lo mismo que hace la pantalla) y se retira al terminar.
   */
  describe('un departamental al que se le concede el permiso', () => {
    const CONCEDIDOS = TIPOS.filter((t) => t !== 'transporte').map(
      (t) => `reportes:${t}`,
    );

    beforeAll(async () => {
      await prisma.rolPermiso.createMany({
        data: CONCEDIDOS.map((permisoCodigo) => ({
          rol: RolDepartamental.DMIP_INSPECCIONES,
          permisoCodigo,
        })),
        skipDuplicates: true,
      });
      app.get(PermisosService).invalidarCache();
    });

    afterAll(async () => {
      await prisma.rolPermiso.deleteMany({
        where: {
          rol: RolDepartamental.DMIP_INSPECCIONES,
          permisoCodigo: { in: CONCEDIDOS },
        },
      });
      app.get(PermisosService).invalidarCache();
    });

    it('con el permiso concedido, sin DIRECTOR sigue en 403: reportes, exportación y generador', async () => {
      // Por ahora los reportes son de la Dirección por ROL (acceso-reportes.ts, 2026-11-10): el
      // recorte por formularios sigue construido y lo fija alcance-reporte.spec.ts.
      const respuesta = await operativos(INSPECCIONES).expect(403);
      expect((respuesta.body as { mensaje: string }).mensaje).toBe(
        'Por ahora los reportes son solo de la Dirección.',
      );
      await reporte('personal', INSPECCIONES).expect(403);
      await descargar(
        `/reportes/operativos/pdf?${PERIODO}`,
        como(INSPECCIONES),
      ).expect(403);
      await request(app.getHttpServer())
        .get(`${API}/reportes/configuracion`)
        .set(como(INSPECCIONES))
        .expect(403);
    });

    it('lo que no se le concedió sigue en 403 (transporte)', async () => {
      await reporte('transporte', INSPECCIONES).expect(403);
    });
  });
});
