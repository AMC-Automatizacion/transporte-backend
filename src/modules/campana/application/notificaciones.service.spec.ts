/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Campana de notificaciones
 * Archivo: notificaciones.service.spec.ts
 * Responsabilidad: Fijar que cada aviso es de un usuario, sin repetir, que un fallo no propaga, y el
 *   ciclo de vida: leída, obsoleta por jornada + departamento, resuelta, reemplazo por operativo,
 *   panel en tres secciones (15 filas, pendientes de cualquier antigüedad), «Ver todas» por semana con
 *   filtros y la retención de 30 días que conserva los pendientes.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-12
 *
 * CICLO DE VIDA (2026-11-19): el servicio corre con el repositorio REAL sobre una tabla en memoria
 * (`prismaEnMemoria`), así cada prueba mira el estado final de los avisos y no las llamadas.
 *
 * PANEL COMPACTO (2026-11-23, `docs/PLAN-notificaciones-panel-compacto.md` §4): los casos del pedido.
 */

import type { Notificacion, Prisma } from '@prisma/client';

import type { LoggerService } from '../../../common/logger/logger.service';
import type { PrismaService } from '../../../prisma/prisma.service';
import type { ParametroPoliticaService } from '../../configuracion/application/parametro-politica.service';
import { NotificacionesRepository } from '../infrastructure/notificaciones.repository';
import {
  anterioresPorAviso,
  semanaIso,
  type ItemCampana,
  type PanelCampana,
} from './agrupacion-campana';
import { NotificacionesService } from './notificaciones.service';
import { RetencionNotificacionesService } from './retencion-notificaciones.service';

type Filtro = Prisma.NotificacionWhereInput;

const UN_DIA = 24 * 60 * 60 * 1000;
const AHORA = new Date('2026-11-19T15:00:00.000Z');

/** ¿La fila cumple el filtro? Solo las formas que usa el repositorio. */
function cumple(fila: Notificacion, filtro: Filtro): boolean {
  const todas = Array.isArray(filtro.AND) ? filtro.AND : [];
  if (!todas.every((f) => cumple(fila, f))) return false;
  if (filtro.OR && !filtro.OR.some((o) => cumple(fila, o))) {
    return false;
  }
  for (const [campo, condicion] of Object.entries(filtro)) {
    if (campo === 'OR' || campo === 'AND') continue;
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
          requiereAccion: d.requiereAccion ?? false,
          fechaJornada: d.fechaJornada ?? null,
          departamento: d.departamento ?? null,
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
    extra: Partial<Notificacion> = {},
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
      requiereAccion: false,
      fechaJornada: null,
      departamento: null,
      ...extra,
    });
  };
  return { prisma: prisma as unknown as PrismaService, filas, sembrar };
}

const armar = () => {
  const memoria = prismaEnMemoria();
  const repositorio = new NotificacionesRepository(memoria.prisma);
  const error = jest.fn();
  const servicio = new NotificacionesService(
    repositorio,
    {
      obtenerEntero: () => Promise.resolve(30),
    } as unknown as ParametroPoliticaService,
    { error, log: jest.fn() } as unknown as LoggerService,
  );
  return { ...memoria, repositorio, servicio, error };
};

const JORNADA = 'jornada:2026-11-20:DMIT_INSTRUCTOR';
const OTRA_JORNADA = 'jornada:2026-11-21:DMIT_INSTRUCTOR';
const OTRO_DEPARTAMENTO = 'jornada:2026-11-20:DMIP_OPERATIVOS';
const LLENA = 10;
const DIRECCION = 90;
const APROBADOR = 50;

/** Las filas del panel, en el orden en que se ven. */
const items = (panel: PanelCampana): ItemCampana[] => [
  ...panel.atencion,
  ...panel.hoy,
  ...panel.anteriores.items,
];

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
    expect(items(panel)).toHaveLength(2);
    expect(items(panel).find((a) => a.texto === 'a')).toMatchObject({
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
    expect(items(panel).map((a) => a.texto)).not.toContain(
      'Salazar devolvió la jornada',
    );
    const reabierta = items(panel).find(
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
      items(await servicio.listar(LLENA, AHORA)).find(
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

  it('panel: 7 días; lo de hoy en «Hoy», lo previo en «Anteriores»', async () => {
    const { servicio, sembrar } = armar();
    sembrar(LLENA, new Date(AHORA.getTime() - 8 * UN_DIA));
    sembrar(LLENA, new Date(AHORA.getTime() - 6 * UN_DIA));
    sembrar(LLENA, new Date(AHORA.getTime() - 60_000));
    sembrar(DIRECCION, new Date(AHORA.getTime() - UN_DIA));

    const panel = await servicio.listar(LLENA, AHORA);
    expect(panel.atencion).toHaveLength(0);
    expect(panel.hoy).toHaveLength(1);
    expect(panel.anteriores).toMatchObject({ total: 1, sinLeer: 1 });
    // Las sin leer de más de 7 días que no piden acción no cuentan en la campana.
    expect(panel.sinLeer).toBe(2);
  });

  it('panel con 25 avisos: como mucho 15 filas y el resto en «Ver todas»', async () => {
    const { servicio, sembrar } = armar();
    for (let i = 0; i < 25; i += 1) {
      sembrar(LLENA, new Date(AHORA.getTime() - (i + 1) * 3 * 60 * 60_000));
    }

    const panel = await servicio.listar(LLENA, AHORA);
    expect(items(panel)).toHaveLength(15);
    expect(panel.masEnVerTodas).toBe(10);
    expect(panel.hoy.length + panel.anteriores.total).toBe(25);
  });

  it('«Requiere su atención» no se corta y desplaza a lo demás del límite', async () => {
    const { servicio, sembrar } = armar();
    for (let i = 0; i < 3; i += 1) {
      sembrar(APROBADOR, new Date(AHORA.getTime() - (i + 1) * 60_000), null, {
        requiereAccion: true,
        tipo: 'ENVIO',
      });
    }
    for (let i = 0; i < 20; i += 1) {
      sembrar(APROBADOR, new Date(AHORA.getTime() - (i + 10) * 60_000));
    }

    const panel = await servicio.listar(APROBADOR, AHORA);
    expect(panel.atencion).toHaveLength(3);
    expect(items(panel)).toHaveLength(15);
    expect(panel.masEnVerTodas).toBe(8);
  });

  it('una pendiente de 35 días sigue en «Requiere su atención» y cuenta en la campana', async () => {
    const { servicio, sembrar } = armar();
    sembrar(LLENA, new Date(AHORA.getTime() - 35 * UN_DIA), JORNADA, {
      requiereAccion: true,
      tipo: 'DEVUELTO',
    });

    const panel = await servicio.listar(LLENA, AHORA);
    expect(panel.atencion.map((a) => a.tipo)).toEqual(['DEVUELTO']);
    expect(panel.sinLeer).toBe(1);
  });

  it('solo pide acción a quien se indica: la devuelta va a «atención» de quien llena, no de la Dirección', async () => {
    const { servicio } = armar();
    await servicio.notificar([LLENA, DIRECCION], {
      texto: 'Navarrete devolvió la jornada',
      tipo: 'DEVUELTO',
      clave: OTRO_DEPARTAMENTO,
      requiereAccionPara: [LLENA],
    });

    const llena = await servicio.listar(LLENA, AHORA);
    expect(llena.atencion.map((a) => a.texto)).toEqual([
      'Navarrete devolvió la jornada',
    ]);
    expect(llena.atencion[0]).toMatchObject({
      fechaJornada: '2026-11-20',
      departamento: 'DMIP_OPERATIVOS',
      departamentoCorto: 'Operativos',
      eventos: 1,
    });
    expect((await servicio.listar(DIRECCION, AHORA)).atencion).toHaveLength(0);
  });

  it('un aviso que nace cerrado nunca pide acción', async () => {
    const { servicio, filas } = armar();
    await servicio.notificar([APROBADOR], {
      texto: 'Operativos retiró el envío',
      tipo: 'RETIRO',
      clave: JORNADA,
      cerradaCon: 'RESUELTA',
      requiereAccionPara: [APROBADOR],
    });
    expect(filas[0].requiereAccion).toBe(false);
  });

  it('«Ver todas»: una fila por jornada con ×N, por semana ISO y de a `tamano`', async () => {
    const { servicio, sembrar } = armar();
    for (let i = 0; i < 7; i += 1) {
      sembrar(LLENA, new Date(AHORA.getTime() - i * 4 * UN_DIA));
    }
    sembrar(LLENA, new Date(AHORA.getTime() - 31 * UN_DIA), null, {
      leidaEn: AHORA,
    });
    sembrar(DIRECCION, AHORA);
    // Una jornada con dos eventos: el obsoleto cuenta bajo el último.
    await servicio.notificar([LLENA], { texto: 'envío', clave: JORNADA });
    await servicio.notificar([LLENA], { texto: 'reenvío', clave: JORNADA });

    const primera = await servicio.todas(LLENA, {}, 1, 3, AHORA);
    expect(primera).toMatchObject({
      total: 8,
      pagina: 1,
      paginas: 3,
      retencionDias: 30,
    });
    const filasPrimera = primera.semanas.flatMap((s) => s.items);
    expect(filasPrimera).toHaveLength(3);
    // Lo de más de 30 días no entra; la página se reparte en semanas ISO.
    const todas = await servicio.todas(LLENA, {}, 1, 50, AHORA);
    const filasTodas = todas.semanas.flatMap((s) => s.items);
    expect(filasTodas).toHaveLength(8);
    expect(filasTodas.find((i) => i.texto === 'reenvío')?.eventos).toBe(2);
    expect(todas.semanas[0]).toMatchObject({
      numero: 47,
      desde: '2026-11-16',
      hasta: '2026-11-22',
    });
    // El tamaño se acota a 50.
    expect((await servicio.todas(LLENA, {}, 1, 500, AHORA)).paginas).toBe(1);
  });

  it('«Ver todas» filtra por tipo, departamento, estado y fecha de jornada', async () => {
    const { servicio } = armar();
    await servicio.notificar([LLENA], {
      texto: 'Navarrete devolvió la jornada',
      tipo: 'DEVUELTO',
      clave: OTRO_DEPARTAMENTO,
    });
    await servicio.notificar([LLENA], {
      texto: 'Salazar aprobó la jornada',
      tipo: 'APROBADO',
      clave: OTRA_JORNADA,
    });
    await servicio.notificar([LLENA], {
      texto: 'Salazar reabrió la jornada',
      tipo: 'REABIERTO',
      clave: OTRA_JORNADA,
    });

    const textos = async (filtros: Parameters<typeof servicio.todas>[1]) =>
      (await servicio.todas(LLENA, filtros, 1, 50, AHORA)).semanas
        .flatMap((s) => s.items)
        .map((i) => i.texto);

    expect(await textos({ tipo: 'DEVUELTO' })).toEqual([
      'Navarrete devolvió la jornada',
    ]);
    expect(await textos({ departamento: 'DMIT_INSTRUCTOR' })).toEqual([
      'Salazar reabrió la jornada',
    ]);
    expect(await textos({ fechaJornada: '2026-11-20' })).toEqual([
      'Navarrete devolvió la jornada',
    ]);
    expect(await textos({ estado: 'OBSOLETA' })).toEqual([
      'Salazar aprobó la jornada',
    ]);
    expect(await textos({ estado: 'SIN_LEER' })).toHaveLength(2);
  });

  it('retención: leída de 31 días se borra, de 29 se conserva y la pendiente de 35 sigue', async () => {
    const { servicio, repositorio, sembrar, filas } = armar();
    const hace = (dias: number) => new Date(AHORA.getTime() - dias * UN_DIA);
    sembrar(LLENA, hace(31), null, { leidaEn: hace(30), texto: 'leída 31' });
    sembrar(LLENA, hace(29), null, { leidaEn: hace(28), texto: 'leída 29' });
    sembrar(LLENA, hace(35), JORNADA, {
      requiereAccion: true,
      tipo: 'DEVUELTO',
      texto: 'pendiente 35',
    });
    sembrar(LLENA, hace(40), null, { texto: 'informativa 40' });
    const retencion = new RetencionNotificacionesService(
      repositorio,
      servicio,
      { log: jest.fn(), error: jest.fn() } as unknown as LoggerService,
    );

    expect(await retencion.borrarVencidas(AHORA)).toBe(2);
    expect(filas.map((f) => f.texto).sort()).toEqual([
      'leída 29',
      'pendiente 35',
    ]);
    // Resuelta, la pendiente ya se puede borrar.
    await servicio.resolver(JORNADA, ['DEVUELTO']);
    expect(await retencion.borrarVencidas(AHORA)).toBe(1);
  });

  it('marcar una: la del usuario; ajena o inexistente responde 404', async () => {
    const { servicio, filas } = armar();
    await servicio.notificar([LLENA, DIRECCION], { texto: 'a' });
    const propia = filas.find((f) => f.usuarioId === LLENA)?.id as number;
    const ajena = filas.find((f) => f.usuarioId === DIRECCION)?.id as number;

    await expect(servicio.marcarLeida(LLENA, propia)).resolves.toEqual({
      marcadas: 1,
    });
    await expect(servicio.marcarLeida(LLENA, ajena)).rejects.toMatchObject({
      statusCode: 404,
    });
    await expect(servicio.marcarLeida(LLENA, 999)).rejects.toMatchObject({
      statusCode: 404,
    });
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
    requiereAccionPara: [NAVARRETE],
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
    expect(items(panel)).toHaveLength(1);
    expect(items(panel)[0]).toMatchObject({
      texto: 'Operativos retiró el envío',
      tipo: 'RETIRO',
      motivoCierre: 'RESUELTA',
      leida: true,
    });
    expect(panel.atencion).toHaveLength(0);
    expect(items(panel)[0].eventos).toBe(3);
    expect(items(panel)[0].anteriores.map((a) => a.texto)).toEqual([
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
    expect(items(panel)).toHaveLength(1);
    expect(items(panel)[0]).toMatchObject({
      texto: 'Operativos reenvió la jornada · envío 3',
      leida: false,
      motivoCierre: null,
    });
    expect(items(panel)[0].anteriores).toHaveLength(3);
    expect(panel.atencion.map((a) => a.eventos)).toEqual([4]);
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
    expect(items(panel).map((a) => [a.texto, a.motivoCierre])).toEqual([
      ['Operativos envió la jornada', 'RESUELTA'],
    ]);
  });
});

describe('semanaIso', () => {
  it('lunes a domingo, con el número ISO', () => {
    expect(semanaIso('2026-11-23')).toEqual({
      numero: 48,
      desde: '2026-11-23',
      hasta: '2026-11-29',
    });
    expect(semanaIso('2026-11-22').numero).toBe(47);
    // El 1 de enero de 2027 (viernes) es de la semana 53 de 2026.
    expect(semanaIso('2027-01-01').numero).toBe(53);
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
