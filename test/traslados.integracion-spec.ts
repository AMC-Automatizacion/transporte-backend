/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Transporte DAF · traslados entre zonales
 * Archivo: traslados.integracion-spec.ts
 * Responsabilidad: Verificar de punta a punta la matriz de traslados y el aviso de impacto.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-10-20
 *
 * Lo que protege: que la matriz exija `flota:administrar` (403 sin él), que guardar un par deje
 * su valor ANTERIOR en la traza, y que `verificar-impacto` diga qué asignación de HOY dejaría de
 * llegar con el par propuesto SIN escribir nada (ni la matriz ni `t_auditoria`).
 */

import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { TipoTramo } from '@prisma/client';
import type { Server } from 'node:http';
import cookieParser from 'cookie-parser';
import request from 'supertest';

import { AppModule } from '../src/app.module';
import { AllExceptionsFilter } from '../src/common/filters/http-exception.filter';
import { correlacionMiddleware } from '../src/common/interceptors/correlacion.middleware';
import { LoggerService } from '../src/common/logger/logger.service';
import { hoyEnGuayaquil } from '../src/modules/transporte/application/politicas/vencimiento-documentos';
import { PrismaService } from '../src/prisma/prisma.service';
import { como } from './identidad-de-prueba';

const OPERATIVOS = '1';
const DAF = '4';
const API = '/api/v1';
const PREFIJO = 'PRUEBA_TRAS';

interface Matriz {
  zonales: { id: number; sector: string | null; esTodoElDistrito: boolean }[];
  pares: { zonalOrigenId: number; zonalDestinoId: number; minutos: number }[];
  reglaGeneral: { mismaZona: number; mismoSector: number; otroSector: number };
}

interface Impacto {
  desde: string;
  afectadas: number;
  nuevasNoLlega: { huecoMin: number; despuesMin: number; faltanMin: number }[];
}

describe('Traslados entre zonales · integración', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let conductorId = 0;
  let origenId = 0;
  let destinoId = 0;
  /** Los minutos que hoy rigen de origen a destino (par propio o regla general). */
  let vigente = 0;
  /** El par propio que había antes de las pruebas, para dejarlo igual. */
  let parOriginal: number | null = null;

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
    await limpiar();

    const respuesta = await request(servidor())
      .get(`${API}/administracion/traslados`)
      .set(como(DAF))
      .expect(200);
    const matriz = respuesta.body as Matriz;
    const zonales = matriz.zonales.filter((z) => !z.esTodoElDistrito);
    origenId = zonales[0].id;
    destinoId = zonales[1].id;
    const propio = matriz.pares.find(
      (p) => p.zonalOrigenId === origenId && p.zonalDestinoId === destinoId,
    );
    parOriginal = propio?.minutos ?? null;
    vigente =
      propio?.minutos ??
      (zonales[0].sector !== null && zonales[0].sector === zonales[1].sector
        ? matriz.reglaGeneral.mismoSector
        : matriz.reglaGeneral.otroSector);

    // Un conductor con dos TAREAS hoy: termina en el origen y empieza en el destino con un hueco
    // IGUAL al traslado vigente, así que hoy llega justo.
    const conductor = await prisma.conductor.create({
      data: {
        cedula: '7777777101',
        nombreCompleto: `${PREFIJO} CONDUCTOR`,
        licenciaTipo: 'E',
      },
    });
    conductorId = conductor.id;
    const fecha = new Date(`${hoyEnGuayaquil()}T00:00:00.000Z`);
    const finPrimero = 8 * 60;
    const inicioSegundo = finPrimero + vigente;
    const hora = (m: number) =>
      `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
    await prisma.tramoTransporte.createMany({
      data: [
        {
          conductorId,
          fecha,
          tipo: TipoTramo.TAREA,
          horaInicio: '07:00',
          horaFin: hora(finPrimero),
          zonalOrigenId: origenId,
          zonalDestinoId: origenId,
          descripcion: `${PREFIJO} primera`,
          creadoPor: 4,
        },
        {
          conductorId,
          fecha,
          tipo: TipoTramo.TAREA,
          horaInicio: hora(inicioSegundo),
          horaFin: hora(inicioSegundo + 60),
          zonalOrigenId: destinoId,
          zonalDestinoId: destinoId,
          descripcion: `${PREFIJO} segunda`,
          creadoPor: 4,
        },
      ],
    });
  });

  afterAll(async () => {
    await limpiar();
    // La matriz queda como estaba.
    if (parOriginal === null) {
      await prisma.trasladoZonal.deleteMany({
        where: { zonalOrigenId: origenId, zonalDestinoId: destinoId },
      });
    } else {
      await prisma.trasladoZonal.upsert({
        where: {
          zonalOrigenId_zonalDestinoId: {
            zonalOrigenId: origenId,
            zonalDestinoId: destinoId,
          },
        },
        update: { minutos: parOriginal },
        create: {
          zonalOrigenId: origenId,
          zonalDestinoId: destinoId,
          minutos: parOriginal,
        },
      });
    }
    await app.close();
  });

  const limpiar = async (): Promise<void> => {
    await prisma.tramoTransporte.deleteMany({
      where: { descripcion: { startsWith: PREFIJO } },
    });
    await prisma.conductor.deleteMany({
      where: { nombreCompleto: { startsWith: PREFIJO } },
    });
  };

  const servidor = (): Server => app.getHttpServer() as Server;
  const impacto = (minutos: number | null) =>
    request(servidor())
      .post(`${API}/administracion/traslados/verificar-impacto`)
      .set(como(DAF))
      .send({
        pares: [
          { zonalOrigenId: origenId, zonalDestinoId: destinoId, minutos },
        ],
      });

  it('403 sin el permiso flota:administrar', async () => {
    await request(servidor())
      .post(`${API}/administracion/traslados/verificar-impacto`)
      .set(como(OPERATIVOS))
      .send({ pares: [] })
      .expect(403);
  });

  it('la migración del DMQ deja los 90 pares validados, simétricos y sin diagonal', async () => {
    // El orden de la tabla que entregó la DAF (filas = origen, columnas = destino).
    const codigos = [
      'EUGENIO_ESPEJO',
      'LA_DELICIA',
      'CALDERON',
      'ELOY_ALFARO',
      'QUITUMBE',
      'LA_MARISCAL',
      'MANUELA_SAENZ',
      'VALLE_DE_LOS_CHILLOS',
      'TUMBACO',
      'CHOCO_ANDINO',
    ];
    const tabla = [
      [15, 30, 30, 35, 45, 15, 25, 45, 30, 90],
      [30, 15, 25, 45, 60, 35, 40, 60, 45, 75],
      [30, 25, 15, 50, 65, 40, 45, 55, 35, 90],
      [35, 45, 50, 15, 25, 25, 20, 40, 50, 110],
      [45, 60, 65, 25, 15, 40, 35, 45, 60, 120],
      [15, 35, 40, 25, 40, 15, 15, 40, 35, 105],
      [25, 40, 45, 20, 35, 15, 15, 35, 40, 110],
      [45, 60, 55, 40, 45, 40, 35, 15, 40, 125],
      [30, 45, 35, 50, 60, 35, 40, 40, 15, 110],
      [90, 75, 90, 110, 120, 105, 110, 125, 110, 15],
    ];
    const zonales = await prisma.zonal.findMany({
      where: { codigo: { in: codigos } },
    });
    const idDe = new Map(zonales.map((z) => [z.codigo, z.id]));
    const pares = await prisma.trasladoZonal.findMany({
      where: {
        zonalOrigenId: { in: [...idDe.values()] },
        zonalDestinoId: { in: [...idDe.values()] },
      },
    });
    const minutos = new Map(
      pares.map((p) => [`${p.zonalOrigenId}-${p.zonalDestinoId}`, p.minutos]),
    );

    expect(pares).toHaveLength(90);
    expect(pares.filter((p) => p.zonalOrigenId === p.zonalDestinoId)).toEqual(
      [],
    );
    codigos.forEach((origen, i) =>
      codigos.forEach((destino, j) => {
        if (i === j) return;
        const clave = `${idDe.get(origen)}-${idDe.get(destino)}`;
        const inversa = `${idDe.get(destino)}-${idDe.get(origen)}`;
        // El par que estas pruebas mueven no cuenta: se restaura en afterAll.
        if (clave === `${origenId}-${destinoId}`) return;
        expect({
          par: `${origen}→${destino}`,
          minutos: minutos.get(clave),
        }).toEqual({
          par: `${origen}→${destino}`,
          minutos: tabla[i][j],
        });
        expect(minutos.get(inversa)).toBe(minutos.get(clave));
      }),
    );
  });

  it('subir el par 10 minutos deja sin llegar la asignación de hoy, sin escribir nada', async () => {
    const antes = await prisma.auditoria.aggregate({ _max: { id: true } });

    const respuesta = await impacto(vigente + 10).expect(200);

    const cuerpo = respuesta.body as Impacto;
    expect(cuerpo.desde).toBe(hoyEnGuayaquil());
    expect(cuerpo.afectadas).toBeGreaterThanOrEqual(1);
    expect(cuerpo.nuevasNoLlega).toContainEqual(
      expect.objectContaining({
        huecoMin: vigente,
        despuesMin: vigente + 10,
        faltanMin: 10,
      }),
    );
    const despues = await prisma.auditoria.aggregate({ _max: { id: true } });
    expect(despues._max.id).toEqual(antes._max.id);
    const par = await prisma.trasladoZonal.findFirst({
      where: { zonalOrigenId: origenId, zonalDestinoId: destinoId },
    });
    expect(par?.minutos ?? null).toBe(parOriginal);
  });

  it('el mismo valor que rige no afecta a nadie (el hueco igual al traslado SÍ llega)', async () => {
    const respuesta = await impacto(vigente).expect(200);
    expect(
      (respuesta.body as Impacto).nuevasNoLlega.filter(
        (p) => p.huecoMin === vigente,
      ),
    ).toEqual([]);
  });

  it('guardar un par deja en la traza su valor anterior', async () => {
    await request(servidor())
      .put(`${API}/administracion/traslados`)
      .set(como(DAF))
      .send({
        pares: [
          {
            zonalOrigenId: origenId,
            zonalDestinoId: destinoId,
            minutos: vigente + 5,
          },
        ],
      })
      .expect(200);

    const traza = await prisma.auditoria.findFirst({
      where: {
        entidad: 't_traslado_zonal',
        campo: `${origenId}-${destinoId}`,
      },
      orderBy: { id: 'desc' },
    });
    expect(traza?.valorAnterior ?? '').toBe(
      parOriginal === null ? '' : String(parOriginal),
    );
    expect(traza?.valorNuevo).toBe(String(vigente + 5));
  });
});
