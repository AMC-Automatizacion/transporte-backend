/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Campana de notificaciones
 * Archivo: notificaciones-normalizar.integracion-spec.ts
 * Responsabilidad: Fijar que la migración 20261119140000 deja los avisos guardados con el formato
 *   viejo como el prototipo (caso de Navarrete: una notificación por jornada con «N anteriores», el
 *   retiro resuelto, el envío aprobado «Resuelta», sin avisos propios) y que correrla dos veces
 *   deja lo mismo.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-19
 *
 * Corre el SQL de la migración con `prisma db execute` contra `transportedb_pruebas`, con la
 * conexión de las migraciones (`DIRECT_DATABASE_URL`, la dueña de las tablas) llevada a esa base
 * como hace `test/entorno-integracion.ts`. Fechas en 2031 para no chocar con otras suites.
 */

import { execFileSync } from 'node:child_process';
import { join } from 'node:path';

import {
  AccionAprobacion,
  EstadoAprobacion,
  PrismaClient,
  RolDepartamental,
  type Notificacion,
} from '@prisma/client';

const PREFIJO = 'prueba_norm';
const MIGRACION = join(
  __dirname,
  '..',
  'prisma',
  'migrations',
  '20261119140000_notificaciones_normalizar',
  'migration.sql',
);
const OPS = RolDepartamental.DMIP_OPERATIVOS;
const APROBADOR = 'Navarrete Prueba Franklin Fernando';
const LLENA = 'De La Guerra Prueba Lider Franklin';

/** La conexión de las migraciones, apuntando a la base de pruebas. */
function urlDeMigracion(): string {
  const destino = new URL(
    process.env.DIRECT_DATABASE_URL ?? (process.env.DATABASE_URL as string),
  );
  destino.pathname = '/transportedb_pruebas';
  return destino.toString();
}

describe('Normalización de los avisos guardados (migración 20261119140000)', () => {
  const prisma = new PrismaClient();
  let aprobadorId: number;
  let llenaId: number;

  const correr = (): void => {
    execFileSync(
      process.platform === 'win32' ? 'npx.cmd' : 'npx',
      [
        'prisma',
        'db',
        'execute',
        '--file',
        MIGRACION,
        '--url',
        urlDeMigracion(),
      ],
      { stdio: 'pipe', shell: process.platform === 'win32' },
    );
  };

  const limpiar = async (): Promise<void> => {
    await prisma.usuario.deleteMany({
      where: { correo: { startsWith: PREFIJO } },
    });
    const cuadros = await prisma.cuadroDiario.findMany({
      where: { ordenTrabajo: { startsWith: PREFIJO.toUpperCase() } },
      select: { id: true },
    });
    await prisma.jornadaAprobacion.deleteMany({
      where: { cuadroId: { in: cuadros.map((c) => c.id) } },
    });
    await prisma.cuadroDiario.deleteMany({
      where: { id: { in: cuadros.map((c) => c.id) } },
    });
  };

  /** Una jornada de Operativos con sus eventos, a partir de una hora base. */
  const jornada = async (
    fecha: string,
    eventos: [AccionAprobacion, number, string, string | null][],
  ) => {
    const cuadro = await prisma.cuadroDiario.create({
      data: {
        fecha: new Date(`${fecha}T00:00:00.000Z`),
        ordenTrabajo: `${PREFIJO.toUpperCase()}-${fecha}`,
        nroSemana: 12,
        anioSemana: 2031,
      },
    });
    const aprobacion = await prisma.jornadaAprobacion.create({
      data: { cuadroId: cuadro.id, departamento: OPS },
    });
    for (const [accion, minuto, autor, comentario] of eventos) {
      await prisma.jornadaAprobacionEvento.create({
        data: {
          aprobacionId: aprobacion.id,
          accion,
          estadoAnterior: EstadoAprobacion.BORRADOR,
          estadoNuevo: EstadoAprobacion.EN_REVISION,
          usuarioId: autor === APROBADOR ? aprobadorId : llenaId,
          usuarioNombre: autor,
          rol: OPS,
          departamento: OPS,
          comentario,
          momento: momento(fecha, minuto),
        },
      });
    }
  };

  const momento = (fecha: string, minuto: number): Date =>
    new Date(new Date(`${fecha}T14:00:00.000Z`).getTime() + minuto * 60_000);

  const aviso = (
    usuarioId: number,
    fecha: string,
    minuto: number,
    texto: string,
    enlace = `/cuadro/jornada?fecha=${fecha}&departamento=${OPS}&historial=1`,
    leida = false,
  ) =>
    prisma.notificacion.create({
      data: {
        usuarioId,
        texto,
        enlace,
        creadaEn: momento(fecha, minuto),
        ...(leida
          ? { leidaEn: momento(fecha, minuto + 1), motivoCierre: 'LEIDA' }
          : {}),
      },
    });

  const de = (usuarioId: number): Promise<Notificacion[]> =>
    prisma.notificacion.findMany({
      where: { usuarioId },
      orderBy: { creadaEn: 'asc' },
    });

  beforeAll(async () => {
    await limpiar();
    aprobadorId = (
      await prisma.usuario.create({
        data: { correo: `${PREFIJO}.aprobador@amc.gob.ec`, nombre: APROBADOR },
      })
    ).id;
    llenaId = (
      await prisma.usuario.create({
        data: { correo: `${PREFIJO}.llena@amc.gob.ec`, nombre: LLENA },
      })
    ).id;

    // 20/03: envío → devolución → reenvío (envío 2) → retiro.
    await jornada('2031-03-20', [
      ['ENVIAR', 0, LLENA, 'Por favor'],
      ['DEVOLVER', 10, APROBADOR, 'Falta conductor'],
      ['REENVIAR', 20, LLENA, 'Corregido'],
      ['RETIRAR', 30, LLENA, null],
    ]);
    await aviso(
      aprobadorId,
      '2031-03-20',
      0,
      'La Unidad de Operativos envió la jornada 20/03/2031 para su aprobación',
      undefined,
      true,
    );
    // A quien llena, sin departamento en el enlace (como los del 13/11): sale del evento.
    await aviso(
      llenaId,
      '2031-03-20',
      10,
      `${APROBADOR} devolvió la jornada 20/03/2031 con 2 observaciones`,
      '/cuadro/jornada',
    );
    await aviso(
      aprobadorId,
      '2031-03-20',
      20,
      'La Unidad de Operativos reenvió la jornada 20/03/2031 (envío 2)',
    );
    await aviso(
      aprobadorId,
      '2031-03-20',
      30,
      'La Unidad de Operativos retiró el envío de la jornada 20/03/2031',
    );

    // 19/03: envío → retiro → reenvío → envío, y Navarrete aprueba.
    await jornada('2031-03-19', [
      ['ENVIAR', 0, LLENA, 'ok'],
      ['RETIRAR', 10, LLENA, null],
      ['REENVIAR', 20, LLENA, 'ok'],
      ['ENVIAR', 30, LLENA, 'ok'],
      ['APROBAR', 40, APROBADOR, 'ok'],
    ]);
    await aviso(
      aprobadorId,
      '2031-03-19',
      0,
      'La Unidad de Operativos envió la jornada 19/03/2031 para su aprobación',
      undefined,
      true,
    );
    await aviso(
      aprobadorId,
      '2031-03-19',
      10,
      'La Unidad de Operativos retiró el envío de la jornada 19/03/2031',
      undefined,
      true,
    );
    await aviso(
      aprobadorId,
      '2031-03-19',
      20,
      'La Unidad de Operativos reenvió la jornada 19/03/2031 (envío 2)',
      undefined,
      true,
    );
    await aviso(
      aprobadorId,
      '2031-03-19',
      30,
      'La Unidad de Operativos envió la jornada 19/03/2031 para su aprobación',
      undefined,
      true,
    );
    // Un aviso propio, que nunca debió existir.
    await aviso(
      aprobadorId,
      '2031-03-19',
      40,
      'Usted aprobó la jornada 19/03/2031',
      undefined,
      true,
    );

    correr();
  }, 120_000);

  afterAll(async () => {
    await limpiar();
    await prisma.$disconnect();
  });

  it('20/03: una sola visible (el retiro, resuelto) con 2 anteriores; 0 sin leer', async () => {
    const avisos = (await de(aprobadorId)).filter((a) =>
      a.clave?.endsWith('2031-03-20:DMIP_OPERATIVOS'),
    );
    expect(avisos.map((a) => [a.texto, a.tipo, a.motivoCierre])).toEqual([
      ['Operativos envió la jornada', 'ENVIO', 'OBSOLETA'],
      ['Operativos reenvió la jornada · envío 2', 'ENVIO', 'OBSOLETA'],
      ['Operativos retiró el envío', 'RETIRO', 'RESUELTA'],
    ]);
    expect(avisos.map((a) => a.reemplazadaPorId)).toEqual([
      avisos[1].id,
      avisos[2].id,
      null,
    ]);
    expect(avisos.every((a) => a.leidaEn !== null)).toBe(true);
    expect(avisos[2].detalle).toBe(
      'DMIP · Unidad de Operativos · jornada 20/03',
    );
  });

  it('19/03: una sola visible, el último envío «Resuelta» por la aprobación, con 3 anteriores; sin el aviso propio', async () => {
    const avisos = await de(aprobadorId);
    expect(avisos.some((a) => a.texto.startsWith('Usted'))).toBe(false);
    const delDia = avisos.filter((a) =>
      a.clave?.endsWith('2031-03-19:DMIP_OPERATIVOS'),
    );
    expect(delDia.map((a) => a.motivoCierre)).toEqual([
      'OBSOLETA',
      'OBSOLETA',
      'OBSOLETA',
      'RESUELTA',
    ]);
    expect(delDia[3].texto).toBe('Operativos reenvió la jornada · envío 3');
    expect(delDia[2].texto).toBe('Operativos reenvió la jornada · envío 2');
  });

  it('la devuelta a quien llena toma el departamento del evento, su motivo, y se resuelve con el reenvío', async () => {
    const [devuelta] = await de(llenaId);
    expect(devuelta).toMatchObject({
      tipo: 'DEVUELTO',
      texto: 'Navarrete devolvió la jornada',
      detalle:
        'DMIP · Unidad de Operativos · jornada 20/03 · «Falta conductor»',
      clave: 'jornada:2031-03-20:DMIP_OPERATIVOS',
      motivoCierre: 'RESUELTA',
      enlace: `/cuadro/jornada?fecha=2031-03-20&departamento=${OPS}&historial=1`,
    });
  });

  it('correrla dos veces deja lo mismo', async () => {
    const huella = async () =>
      JSON.stringify(
        [...(await de(aprobadorId)), ...(await de(llenaId))].map((a) => [
          a.id,
          a.texto,
          a.tipo,
          a.detalle,
          a.enlace,
          a.clave,
          a.motivoCierre,
          a.reemplazadaPorId,
          a.leidaEn?.toISOString() ?? null,
        ]),
      );
    const antes = await huella();
    correr();
    expect(await huella()).toBe(antes);
  }, 120_000);
});
