/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Campana de notificaciones
 * Archivo: notificaciones-panel-compacto.integracion-spec.ts
 * Responsabilidad: Fijar que la migración 20261123090000 rellena `requiere_accion`, la jornada y el
 *   departamento de los avisos guardados, siembra la retención de 30 días, vuelve a aplicar la
 *   obsolescencia y la resolución (caso de Navarrete: 20/xx en 0 con el retiro y 2 anteriores; 19/xx
 *   «Resuelta» con 3 anteriores) y que correrla dos veces deja lo mismo.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-23
 *
 * Mismo método que `notificaciones-normalizar.integracion-spec.ts`: el SQL con `prisma db execute`
 * contra `transportedb_pruebas`, con la conexión dueña de las tablas. Fechas en 2032 para no chocar
 * con otras suites. Los avisos se siembran YA con clave y sin cerrar, como los crearía un servicio
 * que no aplicara las reglas, para que la migración tenga que aplicarlas.
 */

import { execFileSync } from 'node:child_process';
import { join } from 'node:path';

import {
  AccionAprobacion,
  EstadoAprobacion,
  PrismaClient,
  RolDepartamental,
  type Notificacion,
  type TipoNotificacion,
} from '@prisma/client';

const PREFIJO = 'prueba_compacto';
const MIGRACION = join(
  __dirname,
  '..',
  'prisma',
  'migrations',
  '20261123090000_notificaciones_panel_compacto',
  'migration.sql',
);
const OPS = RolDepartamental.DMIP_OPERATIVOS;
const APROBADOR = 'Navarrete Compacto Franklin';
const LLENA = 'De La Guerra Compacto Lider';

/** La conexión de las migraciones, apuntando a la base de pruebas. */
function urlDeMigracion(): string {
  const destino = new URL(
    process.env.DIRECT_DATABASE_URL ?? (process.env.DATABASE_URL as string),
  );
  destino.pathname = '/transportedb_pruebas';
  return destino.toString();
}

describe('Panel compacto de la campana (migración 20261123090000)', () => {
  const prisma = new PrismaClient();
  let aprobadorId: number;
  let llenaId: number;
  let direccionId: number;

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

  const momento = (fecha: string, minuto: number): Date =>
    new Date(new Date(`${fecha}T14:00:00.000Z`).getTime() + minuto * 60_000);

  /** Una jornada de Operativos con sus eventos del Historial. */
  const jornada = async (
    fecha: string,
    eventos: [AccionAprobacion, number, string][],
  ) => {
    const cuadro = await prisma.cuadroDiario.create({
      data: {
        fecha: new Date(`${fecha}T00:00:00.000Z`),
        ordenTrabajo: `${PREFIJO.toUpperCase()}-${fecha}`,
        nroSemana: 12,
        anioSemana: 2032,
      },
    });
    const aprobacion = await prisma.jornadaAprobacion.create({
      data: { cuadroId: cuadro.id, departamento: OPS },
    });
    for (const [accion, minuto, autor] of eventos) {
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
          momento: momento(fecha, minuto),
        },
      });
    }
  };

  const aviso = (
    usuarioId: number,
    fecha: string,
    minuto: number,
    texto: string,
    tipo: TipoNotificacion,
  ) =>
    prisma.notificacion.create({
      data: {
        usuarioId,
        texto,
        tipo,
        clave: `jornada:${fecha}:${OPS}`,
        enlace: `/cuadro/jornada?fecha=${fecha}&departamento=${OPS}&historial=1`,
        creadaEn: momento(fecha, minuto),
      },
    });

  const de = (usuarioId: number): Promise<Notificacion[]> =>
    prisma.notificacion.findMany({
      where: { usuarioId },
      orderBy: [{ creadaEn: 'asc' }, { id: 'asc' }],
    });

  const usuario = async (
    sufijo: string,
    nombre: string,
    rol?: RolDepartamental,
  ) => {
    const creado = await prisma.usuario.create({
      data: { correo: `${PREFIJO}.${sufijo}@amc.gob.ec`, nombre },
    });
    if (rol) {
      await prisma.usuarioRol.create({ data: { usuarioId: creado.id, rol } });
    }
    return creado.id;
  };

  beforeAll(async () => {
    await limpiar();
    aprobadorId = await usuario(
      'aprobador',
      APROBADOR,
      RolDepartamental.APROBADOR_DMIP_OPERATIVOS,
    );
    llenaId = await usuario('llena', LLENA, OPS);
    direccionId = await usuario(
      'direccion',
      'Dirección Compacto',
      RolDepartamental.DIRECTOR,
    );

    // 20/03: envío → reenvío → retiro.
    await jornada('2032-03-20', [
      ['ENVIAR', 0, LLENA],
      ['REENVIAR', 20, LLENA],
      ['RETIRAR', 30, LLENA],
    ]);
    await aviso(
      aprobadorId,
      '2032-03-20',
      0,
      'Operativos envió la jornada',
      'ENVIO',
    );
    await aviso(
      aprobadorId,
      '2032-03-20',
      20,
      'Operativos reenvió la jornada · envío 2',
      'ENVIO',
    );
    await aviso(
      aprobadorId,
      '2032-03-20',
      30,
      'Operativos retiró el envío',
      'RETIRO',
    );

    // 19/03: envío → retiro → reenvío → envío → Navarrete aprueba.
    await jornada('2032-03-19', [
      ['ENVIAR', 0, LLENA],
      ['RETIRAR', 10, LLENA],
      ['REENVIAR', 20, LLENA],
      ['ENVIAR', 30, LLENA],
      ['APROBAR', 40, APROBADOR],
    ]);
    await aviso(
      aprobadorId,
      '2032-03-19',
      0,
      'Operativos envió la jornada',
      'ENVIO',
    );
    await aviso(
      aprobadorId,
      '2032-03-19',
      10,
      'Operativos retiró el envío',
      'RETIRO',
    );
    await aviso(
      aprobadorId,
      '2032-03-19',
      20,
      'Operativos reenvió la jornada · envío 2',
      'ENVIO',
    );
    await aviso(
      aprobadorId,
      '2032-03-19',
      30,
      'Operativos reenvió la jornada · envío 3',
      'ENVIO',
    );

    // 21/03: una devolución sin resolver, a quien llena y a la Dirección.
    await jornada('2032-03-21', [
      ['ENVIAR', 0, LLENA],
      ['DEVOLVER', 10, APROBADOR],
    ]);
    await aviso(
      llenaId,
      '2032-03-21',
      10,
      'Navarrete devolvió la jornada',
      'DEVUELTO',
    );
    await aviso(
      direccionId,
      '2032-03-21',
      10,
      'Navarrete devolvió la jornada',
      'DEVUELTO',
    );

    correr();
  }, 120_000);

  afterAll(async () => {
    await limpiar();
    await prisma.$disconnect();
  });

  it('20/03: el retiro queda visible y resuelto, con 2 anteriores; nada sin leer', async () => {
    const avisos = (await de(aprobadorId)).filter((a) =>
      a.clave?.includes('2032-03-20'),
    );
    expect(avisos.map((a) => a.motivoCierre)).toEqual([
      'OBSOLETA',
      'OBSOLETA',
      'RESUELTA',
    ]);
    expect(avisos.map((a) => a.reemplazadaPorId)).toEqual([
      avisos[1].id,
      avisos[2].id,
      null,
    ]);
    expect(avisos.every((a) => a.leidaEn !== null)).toBe(true);
  });

  it('19/03: el último envío «Resuelta» por la aprobación, con 3 anteriores', async () => {
    const avisos = (await de(aprobadorId)).filter((a) =>
      a.clave?.includes('2032-03-19'),
    );
    expect(avisos.map((a) => a.motivoCierre)).toEqual([
      'OBSOLETA',
      'OBSOLETA',
      'OBSOLETA',
      'RESUELTA',
    ]);
    expect(avisos[3].texto).toBe('Operativos reenvió la jornada · envío 3');
  });

  it('rellena la jornada, el departamento y a quién le pide acción', async () => {
    const [devueltaLlena] = await de(llenaId);
    const [devueltaDireccion] = await de(direccionId);
    expect(devueltaLlena).toMatchObject({
      requiereAccion: true,
      departamento: OPS,
      leidaEn: null,
    });
    expect(devueltaLlena.fechaJornada?.toISOString().slice(0, 10)).toBe(
      '2032-03-21',
    );
    // La Dirección la recibe, pero no tiene que hacer nada.
    expect(devueltaDireccion.requiereAccion).toBe(false);
    const envios = (await de(aprobadorId)).filter((a) => a.tipo === 'ENVIO');
    expect(envios.every((a) => a.requiereAccion)).toBe(true);
  });

  it('siembra NOTIFICACIONES_RETENCION_DIAS en 30', async () => {
    const parametro = await prisma.parametroPolitica.findUnique({
      where: { clave: 'NOTIFICACIONES_RETENCION_DIAS' },
    });
    expect(parametro).toMatchObject({
      valor: '30',
      valorSiembra: '30',
      tipo: 'ENTERO',
    });
  });

  it('correrla dos veces deja lo mismo', async () => {
    const huella = async () =>
      JSON.stringify(
        [
          ...(await de(aprobadorId)),
          ...(await de(llenaId)),
          ...(await de(direccionId)),
        ].map((a) => [
          a.id,
          a.motivoCierre,
          a.reemplazadaPorId,
          a.leidaEn?.toISOString() ?? null,
          a.requiereAccion,
          a.fechaJornada?.toISOString() ?? null,
          a.departamento,
        ]),
      );
    const antes = await huella();
    correr();
    expect(await huella()).toBe(antes);
  }, 120_000);
});
