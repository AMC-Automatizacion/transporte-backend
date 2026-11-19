/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Campana de notificaciones
 * Archivo: notificaciones.service.spec.ts
 * Responsabilidad: Fijar que cada aviso es de un usuario, sin repetir, que un fallo no propaga, y el
 *   ciclo de vida: leída, obsoleta por jornada + departamento, resuelta, reemplazo por operativo,
 *   panel de 7 días y «Ver todas».
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-12
 *
 * CICLO DE VIDA (2026-11-19): el servicio corre con el repositorio REAL sobre una tabla en memoria
 * (`prismaEnMemoria`), así cada prueba mira el estado final de los avisos y no las llamadas.
 */

import type { Notificacion, Prisma } from '@prisma/client';

import type { LoggerService } from '../../../common/logger/logger.service';
import type { PrismaService } from '../../../prisma/prisma.service';
import { NotificacionesRepository } from '../infrastructure/notificaciones.repository';
import {
  anterioresPorAviso,
  NotificacionesService,
} from './notificaciones.service';

type Filtro = Prisma.NotificacionWhereInput;

const UN_DIA = 24 * 60 * 60 * 1000;
const AHORA = new Date('2026-11-19T15:00:00.000Z');

/** ¿La fila cumple el filtro? Solo las formas que usa el repositorio. */
function cumple(fila: Notificacion, filtro: Filtro): boolean {
  if (filtro.OR && !filtro.OR.some((o) => cumple(fila, o))) {
    return false;
  }
  for (const [campo, condicion] of Object.entries(filtro)) {
    if (campo === 'OR') continue;
    const valor = fila[campo as keyof Notificacion] as unknown;
    if (condicion === null) {
      if (valor !== null) return false;
      continue;
    }
    if (typeof condicion !== 'object' || condicion instanceof Date) {
      if (valor !== condicion) return false;
      continue;
    }
    const c = condicion as {
      in?: unknown[];
      not?: unknown;
      gte?: Date | number;
      lt?: Date | number;
    };
    if (c.in && !c.in.includes(valor)) return false;
    if ('not' in c && (valor === null || valor === c.not)) return false;
    const n = (v: unknown): number =>
      v instanceof Date ? v.getTime() : Number(v);
    if (c.gte !== undefined && !(n(valor) >= n(c.gte))) return false;
    if (c.lt !== undefined && !(n(valor) < n(c.lt))) return false;
  }
  return true;
}

/** `t_notificacion` en memoria, con el reloj de la prueba para `creadaEn`. */
function prismaEnMemoria() {
  const filas: Notificacion[] = [];
  const reloj = { ahora: new Date(AHORA.getTime() - UN_DIA) };
  let siguiente = 1;
  const ordenar = (lista: Notificacion[]) =>
    [...lista].sort(
      (a, b) => b.creadaEn.getTime() - a.creadaEn.getTime() || b.id - a.id,
    );
  const notificacion = {
    createManyAndReturn: ({ data }: { data: Partial<Notificacion>[] }) => {
      const creadas: Notificacion[] = [];
      for (const d of data) {
        reloj.ahora = new Date(reloj.ahora.getTime() + 60_000);
        const fila: Notificacion = {
          id: siguiente++,
          usuarioId: d.usuarioId as number,
          texto: d.texto as string,
          enlace: d.enlace ?? null,
          leidaEn: d.leidaEn ?? null,
          motivoCierre: d.motivoCierre ?? null,
          creadaEn: d.creadaEn ?? reloj.ahora,
          tipo: d.tipo ?? null,
          detalle: d.detalle ?? null,
          clave: d.clave ?? null,
          reemplazadaPorId: null,
        };
        filas.push(fila);
        creadas.push({ ...fila });
      }
      return Promise.resolve(creadas);
    },
    updateMany: ({
      where,
      data,
    }: {
      where: Filtro;
      data: Partial<Notificacion>;
    }) => {
      const tocadas = filas.filter((f) => cumple(f, where));
      for (const f of tocadas) Object.assign(f, data);
      return Promise.resolve({ count: tocadas.length });
    },
    findMany: ({
      where,
      skip = 0,
      take,
    }: {
      where: Filtro;
      skip?: number;
      take?: number;
    }) => {
      const lista = ordenar(filas.filter((f) => cumple(f, where))).slice(skip);
      return Promise.resolve(take === undefined ? lista : lista.slice(0, take));
    },
    count: ({ where }: { where: Filtro }) =>
      Promise.resolve(filas.filter((f) => cumple(f, where)).length),
    deleteMany: ({ where }: { where: Filtro }) => {
      const quedan = filas.filter((f) => !cumple(f, where));
      const borradas = filas.length - quedan.length;
      filas.splice(0, filas.length, ...quedan);
      return Promise.resolve({ count: borradas });
    },
  };
  const prisma = {
    notificacion,
    $transaction: <T>(fn: (tx: unknown) => Promise<T>) => fn(prisma),
  };
  /** Agrega un aviso con fecha fija (para la retención y el panel de 7 días). */
  const sembrar = (
    usuarioId: number,
    creadaEn: Date,
    clave: string | null = null,
  ) => {
    filas.push({
      id: siguiente++,
      usuarioId,
      texto: `aviso ${siguiente}`,
      enlace: null,
      leidaEn: null,
      motivoCierre: null,
      creadaEn,
      tipo: 'APROBADO',
      detalle: null,
      clave,
      reemplazadaPorId: null,
    });
  };
  return { prisma: prisma as unknown as PrismaService, filas, sembrar };
}

const armar = () => {
  const memoria = prismaEnMemoria();
  const repositorio = new NotificacionesRepository(memoria.prisma);
  const error = jest.fn();
  const servicio = new NotificacionesService(repositorio, {
    error,
  } as unknown as LoggerService);
  return { ...memoria, repositorio, servicio, error };
};

const JORNADA = 'jornada:2026-11-20:DMIT_INSTRUCTOR';
const OTRA_JORNADA = 'jornada:2026-11-21:DMIT_INSTRUCTOR';
const OTRO_DEPARTAMENTO = 'jornada:2026-11-20:DMIP_OPERATIVOS';
const LLENA = 10;
const DIRECCION = 90;
const APROBADOR = 50;

describe('NotificacionesService · emitir', () => {
  it('un aviso por usuario, sin repetir destinatarios', async () => {
    const { servicio, filas } = armar();

    await servicio.notificar(
      [10, 11, 10],
      'Osorio aprobó la jornada',
      '/cuadro/jornada',
    );

    expect(filas.map((f) => [f.usuarioId, f.texto, f.enlace])).toEqual([
      [10, 'Osorio aprobó la jornada', '/cuadro/jornada'],
      [11, 'Osorio aprobó la jornada', '/cuadro/jornada'],
    ]);
  });

  it('excluye a quien actuó y guarda el tipo, el detalle y la clave', async () => {
    const { servicio, filas } = armar();

    await servicio.notificar([10, 11, 12], {
      texto: 'OCECU-001: Aprobación parcial · 1 de 2',
      detalle: 'Falta DMIT · Instrucción · jornada 20/11',
      tipo: 'PARCIAL',
      clave: 'compartido:2026-11-20:g1',
      excluir: 11,
    });

    expect(filas.map((f) => f.usuarioId)).toEqual([10, 12]);
    expect(filas[0]).toMatchObject({
      tipo: 'PARCIAL',
      detalle: 'Falta DMIT · Instrucción · jornada 20/11',
      clave: 'compartido:2026-11-20:g1',
    });
  });

  it('si emitir o resolver falla, lo registra y no tumba la acción que lo originó', async () => {
    const { servicio, error, repositorio } = armar();
    jest.spyOn(repositorio, 'crear').mockRejectedValue(new Error('sin base'));
    jest
      .spyOn(repositorio, 'resolver')
      .mockRejectedValue(new Error('sin base'));

    await expect(servicio.notificar([10], 'x')).resolves.toBeUndefined();
    await expect(
      servicio.resolver(JORNADA, ['ENVIO']),
    ).resolves.toBeUndefined();
    expect(error).toHaveBeenCalledTimes(2);
  });
});

describe('NotificacionesService · ciclo de vida (2026-11-19)', () => {
  it('leída: el clic guarda leidaEn y LEIDA; no se borra y baja el contador', async () => {
    const { servicio, filas } = armar();
    await servicio.notificar([LLENA], { texto: 'a', clave: JORNADA });
    await servicio.notificar([LLENA], { texto: 'b', clave: OTRA_JORNADA });

    expect((await servicio.listar(LLENA, AHORA)).sinLeer).toBe(2);
    await servicio.marcarLeidas(LLENA, [filas[0].id]);

    const panel = await servicio.listar(LLENA, AHORA);
    expect(panel.sinLeer).toBe(1);
    expect(panel.avisos).toHaveLength(2);
    expect(panel.avisos.find((a) => a.texto === 'a')).toMatchObject({
      leida: true,
      motivoCierre: 'LEIDA',
    });
    expect(filas).toHaveLength(2);
  });

  it('obsoleta por jornada + departamento: solo queda sin leer la más reciente', async () => {
    const { servicio, filas } = armar();
    await servicio.notificar([LLENA, DIRECCION], {
      texto: 'Salazar devolvió la jornada',
      tipo: 'DEVUELTO',
      clave: JORNADA,
    });
    await servicio.notificar([LLENA], {
      texto: 'otra jornada',
      clave: OTRA_JORNADA,
    });
    await servicio.notificar([LLENA], {
      texto: 'otro departamento',
      clave: OTRO_DEPARTAMENTO,
    });
    await servicio.notificar([LLENA], {
      texto: 'Salazar reabrió la jornada',
      tipo: 'REABIERTO',
      clave: JORNADA,
    });

    const de = (usuario: number, texto: string) =>
      filas.find((f) => f.usuarioId === usuario && f.texto === texto);
    expect(de(LLENA, 'Salazar devolvió la jornada')).toMatchObject({
      motivoCierre: 'OBSOLETA',
    });
    expect(de(LLENA, 'Salazar devolvió la jornada')?.leidaEn).not.toBeNull();
    expect(de(LLENA, 'Salazar reabrió la jornada')?.leidaEn).toBeNull();
    // Otra jornada, otro departamento y otro usuario no se tocan.
    expect(de(LLENA, 'otra jornada')?.leidaEn).toBeNull();
    expect(de(LLENA, 'otro departamento')?.leidaEn).toBeNull();
    expect(de(DIRECCION, 'Salazar devolvió la jornada')?.leidaEn).toBeNull();

    // En el panel, la obsoleta no va suelta: va bajo la nueva como «anterior».
    const panel = await servicio.listar(LLENA, AHORA);
    expect(panel.avisos.map((a) => a.texto)).not.toContain(
      'Salazar devolvió la jornada',
    );
    const reabierta = panel.avisos.find(
      (a) => a.texto === 'Salazar reabrió la jornada',
    );
    expect(reabierta?.anteriores.map((a) => a.texto)).toEqual([
      'Salazar devolvió la jornada',
    ]);
    expect(panel.sinLeer).toBe(3);
  });

  it('una ya leída también pasa a obsoleta (D2), conserva su fecha y apunta a la nueva', async () => {
    const { servicio, filas } = armar();
    await servicio.notificar([LLENA], { texto: 'a', clave: JORNADA });
    await servicio.marcarLeidas(LLENA);
    const leidaEn = filas[0].leidaEn;
    await servicio.notificar([LLENA], { texto: 'b', clave: JORNADA });

    expect(filas[0]).toMatchObject({
      motivoCierre: 'OBSOLETA',
      reemplazadaPorId: filas[1].id,
      leidaEn,
    });
  });

  it('resuelta: reenviar resuelve la devuelta y la reabierta sin leer, de todos sus destinatarios', async () => {
    const { servicio, filas } = armar();
    await servicio.notificar([LLENA, DIRECCION], {
      texto: 'Salazar devolvió la jornada',
      tipo: 'DEVUELTO',
      clave: JORNADA,
    });
    await servicio.notificar([LLENA], {
      texto: 'aprobada antes',
      tipo: 'APROBADO',
      clave: OTRA_JORNADA,
    });

    await servicio.resolver(JORNADA, ['DEVUELTO', 'REABIERTO']);

    const devueltas = filas.filter((f) => f.tipo === 'DEVUELTO');
    expect(devueltas.map((f) => f.motivoCierre)).toEqual([
      'RESUELTA',
      'RESUELTA',
    ]);
    expect(devueltas.every((f) => f.leidaEn !== null)).toBe(true);
    expect(filas.find((f) => f.texto === 'aprobada antes')?.leidaEn).toBeNull();
    expect(
      (await servicio.listar(LLENA, AHORA)).avisos.find(
        (a) => a.tipo === 'DEVUELTO',
      ),
    ).toMatchObject({ motivoCierre: 'RESUELTA', leida: true });
  });

  it('resuelta: aprobar o devolver resuelve el envío del Aprobador, no los otros tipos', async () => {
    const { servicio, filas } = armar();
    await servicio.notificar([APROBADOR, 51], {
      texto: 'Instrucción envió la jornada',
      tipo: 'ENVIO',
      clave: JORNADA,
    });
    await servicio.notificar([APROBADOR], {
      texto: 'cambio',
      tipo: 'CAMBIO',
      clave: OTRO_DEPARTAMENTO,
    });

    await servicio.resolver(JORNADA, ['ENVIO']);

    expect(
      filas.filter((f) => f.tipo === 'ENVIO').map((f) => f.motivoCierre),
    ).toEqual(['RESUELTA', 'RESUELTA']);
    expect(filas.find((f) => f.tipo === 'CAMBIO')?.leidaEn).toBeNull();
  });

  it('una leída también se marca resuelta; una obsoleta no se toca', async () => {
    const { servicio, filas } = armar();
    await servicio.notificar([APROBADOR], {
      texto: 'envío',
      tipo: 'ENVIO',
      clave: JORNADA,
    });
    await servicio.notificar([APROBADOR], {
      texto: 'reenvío',
      tipo: 'ENVIO',
      clave: JORNADA,
    });
    await servicio.marcarLeidas(APROBADOR);
    await servicio.resolver(JORNADA, ['ENVIO']);
    expect(filas.map((f) => f.motivoCierre)).toEqual(['OBSOLETA', 'RESUELTA']);
  });

  it('reemplazo por operativo: «aprobado por todos» deja obsoleto el «parcial», también el de quien aprobó', async () => {
    const { servicio, filas } = armar();
    const clave = 'compartido:2026-11-20:g1';
    await servicio.notificar([APROBADOR, 60, DIRECCION], {
      texto: 'OCECU-001: Aprobación parcial · 1 de 2',
      tipo: 'PARCIAL',
      clave,
      excluir: 50_000,
    });
    // Salazar (60) aprueba: no recibe el nuevo, pero su «parcial» ya no corresponde.
    await servicio.notificar([APROBADOR, 60, DIRECCION, LLENA], {
      texto: 'Operativo OCECU-001 aprobado por todos los departamentos',
      tipo: 'APROBADO',
      clave,
      excluir: 60,
      obsoletarDelActor: true,
    });

    const parciales = filas.filter((f) => f.tipo === 'PARCIAL');
    expect(parciales).toHaveLength(3);
    expect(parciales.every((f) => f.motivoCierre === 'OBSOLETA')).toBe(true);
    expect(
      filas.filter((f) => f.tipo === 'APROBADO').map((f) => f.usuarioId),
    ).toEqual([APROBADOR, DIRECCION, LLENA]);
    // Uno solo sin leer por operativo y usuario.
    expect((await servicio.listar(DIRECCION, AHORA)).sinLeer).toBe(1);
    expect((await servicio.listar(60, AHORA)).sinLeer).toBe(0);
  });

  it('panel de 7 días, como mucho 50; las más antiguas se cuentan aparte', async () => {
    const { servicio, sembrar } = armar();
    sembrar(LLENA, new Date(AHORA.getTime() - 8 * UN_DIA));
    sembrar(LLENA, new Date(AHORA.getTime() - 30 * UN_DIA));
    sembrar(LLENA, new Date(AHORA.getTime() - 6 * UN_DIA));
    sembrar(DIRECCION, new Date(AHORA.getTime() - UN_DIA));

    const panel = await servicio.listar(LLENA, AHORA);
    expect(panel.avisos).toHaveLength(1);
    expect(panel.masAntiguas).toBe(2);
    // Las sin leer de más de 7 días no cuentan en la campana (decisión D3).
    expect(panel.sinLeer).toBe(1);

    for (let i = 0; i < 60; i += 1) {
      sembrar(LLENA, new Date(AHORA.getTime() - i * 60_000));
    }
    expect((await servicio.listar(LLENA, AHORA)).avisos).toHaveLength(50);
  });

  it('«Ver todas» pagina todo lo del usuario, obsoletas incluidas', async () => {
    const { servicio, sembrar } = armar();
    for (let i = 0; i < 7; i += 1) {
      sembrar(LLENA, new Date(AHORA.getTime() - i * 10 * UN_DIA));
    }
    sembrar(DIRECCION, AHORA);

    const primera = await servicio.todas(LLENA, 1, 3);
    expect(primera).toMatchObject({ total: 7, pagina: 1, paginas: 3 });
    expect(primera.items).toHaveLength(3);
    const tercera = await servicio.todas(LLENA, 3, 3);
    expect(tercera.items).toHaveLength(1);
    // El tamaño se acota a 50.
    expect((await servicio.todas(LLENA, 1, 500)).paginas).toBe(1);
  });

  it('con ids marca solo esos y siempre del propio usuario', async () => {
    const { servicio, filas } = armar();
    await servicio.notificar([LLENA, DIRECCION], { texto: 'a' });
    const ajeno = filas.find((f) => f.usuarioId === DIRECCION)?.id as number;

    expect(await servicio.marcarLeidas(LLENA, [ajeno])).toEqual({
      marcadas: 0,
    });
    expect(await servicio.marcarLeidas(LLENA)).toEqual({ marcadas: 1 });
  });
});

describe('NotificacionesService · el caso de Navarrete (prototipo, 2026-11-19)', () => {
  const NAVARRETE = 5;
  const envio = (texto: string) => ({
    texto,
    tipo: 'ENVIO' as const,
    clave: JORNADA,
    excluir: LLENA,
  });
  /** Lo que hace la aprobación al retirar: resuelve el envío y el retiro nace resuelto. */
  const retirar = async (servicio: NotificacionesService) => {
    await servicio.resolver(JORNADA, ['ENVIO']);
    await servicio.notificar([NAVARRETE], {
      texto: 'Operativos retiró el envío',
      tipo: 'RETIRO',
      clave: JORNADA,
      excluir: LLENA,
      cerradaCon: 'RESUELTA',
    });
  };

  it('envío → reenvío → retiro: 0 sin leer, 1 visible (el retiro) con 2 anteriores', async () => {
    const { servicio, filas } = armar();
    await servicio.notificar([NAVARRETE], envio('Operativos envió la jornada'));
    await servicio.notificar(
      [NAVARRETE],
      envio('Operativos reenvió la jornada · envío 2'),
    );
    await retirar(servicio);

    const panel = await servicio.listar(NAVARRETE, AHORA);
    expect(panel.sinLeer).toBe(0);
    expect(panel.avisos).toHaveLength(1);
    expect(panel.avisos[0]).toMatchObject({
      texto: 'Operativos retiró el envío',
      tipo: 'RETIRO',
      motivoCierre: 'RESUELTA',
      leida: true,
    });
    expect(panel.avisos[0].anteriores.map((a) => a.texto)).toEqual([
      'Operativos reenvió la jornada · envío 2',
      'Operativos envió la jornada',
    ]);
    // La cadena: envío → reenvío → retiro.
    expect(filas.map((f) => f.reemplazadaPorId)).toEqual([
      filas[1].id,
      filas[2].id,
      null,
    ]);
  });

  it('reenvío después del retiro: 1 sin leer con 3 anteriores', async () => {
    const { servicio } = armar();
    await servicio.notificar([NAVARRETE], envio('Operativos envió la jornada'));
    await servicio.notificar(
      [NAVARRETE],
      envio('Operativos reenvió la jornada · envío 2'),
    );
    await retirar(servicio);
    await servicio.notificar(
      [NAVARRETE],
      envio('Operativos reenvió la jornada · envío 3'),
    );

    const panel = await servicio.listar(NAVARRETE, AHORA);
    expect(panel.sinLeer).toBe(1);
    expect(panel.avisos).toHaveLength(1);
    expect(panel.avisos[0]).toMatchObject({
      texto: 'Operativos reenvió la jornada · envío 3',
      leida: false,
      motivoCierre: null,
    });
    expect(panel.avisos[0].anteriores).toHaveLength(3);
  });

  it('aprobar resuelve el envío y Navarrete lo sigue viendo como «Resuelta», sin aviso propio', async () => {
    const { servicio } = armar();
    await servicio.notificar([NAVARRETE], envio('Operativos envió la jornada'));
    await servicio.resolver(JORNADA, ['ENVIO']);
    await servicio.notificar([LLENA, NAVARRETE], {
      texto: 'Navarrete aprobó la jornada',
      tipo: 'APROBADO',
      clave: JORNADA,
      excluir: NAVARRETE,
    });

    const panel = await servicio.listar(NAVARRETE, AHORA);
    expect(panel.sinLeer).toBe(0);
    expect(panel.avisos.map((a) => [a.texto, a.motivoCierre])).toEqual([
      ['Operativos envió la jornada', 'RESUELTA'],
    ]);
  });
});

describe('anterioresPorAviso', () => {
  const fila = (id: number, minuto: number, clave: string): Notificacion =>
    ({
      id,
      clave,
      creadaEn: new Date(AHORA.getTime() + minuto * 60_000),
    }) as Notificacion;

  it('cada obsoleta va bajo el aviso del panel más próximo que la siguió, de su clave', () => {
    const panel = [
      fila(5, 50, JORNADA),
      fila(3, 30, JORNADA),
      fila(4, 40, OTRA_JORNADA),
    ];
    const obsoletas = [
      fila(2, 20, JORNADA),
      fila(1, 10, JORNADA),
      fila(6, 60, JORNADA),
    ];

    const resultado = anterioresPorAviso(panel, obsoletas);
    expect(resultado.get(3)?.map((o) => o.id)).toEqual([2, 1]);
    expect(resultado.has(5)).toBe(false);
    expect(resultado.has(4)).toBe(false);
  });
});
