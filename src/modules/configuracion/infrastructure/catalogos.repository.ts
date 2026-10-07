/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Formularios y catálogos
 * Archivo: catalogos.repository.ts
 * Responsabilidad: Leer y administrar zonales, puntos, tipos de control e instituciones.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-08-05
 *
 * Único punto del submódulo que toca PrismaService para los catálogos.
 *
 * LA DELIMITACIÓN NO TIENE RESPALDO. RN-16 exige que cada formulario despliegue sus
 * propios catálogos, y eso se consulta por las tablas puente. Cuando un formulario no
 * tiene filas puente, la respuesta es vacía: devolver el catálogo completo «mientras
 * llega la delimitación» incumpliría RN-16 en silencio y ofrecería al funcionario
 * opciones de otro departamento. Ver M07_FORMULARIOS_CATALOGOS.md §4.
 */

import { Injectable } from '@nestjs/common';
import type {
  Institucion,
  Prisma,
  PuntoEncuentro,
  TipoControl,
  Zonal,
} from '@prisma/client';

import { RepositorioPrisma } from '../../../common/persistencia/repositorio-prisma';
import { PrismaService } from '../../../prisma/prisma.service';

/**
 * Los tres catálogos se leen con sus formularios a cuestas desde el 2026-09-02, para
 * cerrar L-07: la pantalla necesita saber a qué formularios pertenece cada valor antes
 * de poder cambiarlos, y hasta ahora esa información no salía del servidor.
 */
const CON_FORMULARIOS = { select: { formularioId: true } } as const;

/** Punto de encuentro con su zonal y los formularios que lo despliegan. */
export type PuntoConZonal = Prisma.PuntoEncuentroGetPayload<{
  include: { zonal: true; formularios: { select: { formularioId: true } } };
}>;

/**
 * Un tipo de control pertenece a UN formulario (2026-09-07): ya no lleva una lista de
 * formularios a cuestas como el punto y la institución, sino su `formularioId` directo.
 */
export type TipoControlDelimitado = TipoControl;

export type InstitucionDelimitada = Prisma.InstitucionGetPayload<{
  include: { formularios: { select: { formularioId: true } } };
}>;

/** Catálogos delimitados de un formulario. */
export interface CatalogosDelimitados {
  puntos: PuntoConZonal[];
  tiposControl: TipoControlDelimitado[];
  instituciones: InstitucionDelimitada[];
}

/** Cuántos operativos de cada formulario usan un valor de catálogo. */
export interface UsoPorFormulario {
  formularioId: number;
  total: number;
}

@Injectable()
export class CatalogosRepository extends RepositorioPrisma {
  constructor(prisma: PrismaService) {
    super(prisma);
  }

  // ─────────────────────────── Lectura ───────────────────────────

  /**
   * Las zonales, para ADMINISTRACION: P-08 la necesita entera para poder dar de alta el
   * primer punto de una zonal que todavia no tiene ninguno, que es la razon de ser de esa
   * pantalla. Por omision solo las vigentes; con `incluirInactivas` tambien las
   * desactivadas, que es lo que esa pantalla pide para reactivarlas.
   *
   * Para registrar un operativo NO se usa esta, sino `zonalesDeFormulario`.
   */
  async listarZonales(incluirInactivas = false): Promise<Zonal[]> {
    return this.prisma.zonal.findMany({
      where: incluirInactivas ? undefined : { activo: true },
      orderBy: { orden: 'asc' },
    });
  }

  async crearZonal(
    datos: { codigo: string; nombre: string; orden: number; esDmq: boolean },
    cliente: Prisma.TransactionClient,
  ): Promise<Zonal> {
    return cliente.zonal.create({ data: datos });
  }

  async actualizarZonal(
    id: number,
    datos: { nombre?: string; activo?: boolean },
    cliente: Prisma.TransactionClient,
  ): Promise<Zonal> {
    return cliente.zonal.update({ where: { id }, data: datos });
  }

  /** Para comprobar el nombre duplicado, con acentos y mayúsculas normalizados aparte. */
  async nombresDeZonales(): Promise<{ id: number; nombre: string }[]> {
    return this.prisma.zonal.findMany({ select: { id: true, nombre: true } });
  }

  /** Para garantizar el código único que se autogenera del nombre. */
  async codigosDeZonales(): Promise<string[]> {
    const filas = await this.prisma.zonal.findMany({
      select: { codigo: true },
    });
    return filas.map((fila) => fila.codigo);
  }

  /** El orden de una zonal nueva es el siguiente al mayor: se agrega al final de la lista. */
  async maxOrdenZonal(): Promise<number> {
    const fila = await this.prisma.zonal.aggregate({ _max: { orden: true } });
    return fila._max.orden ?? 0;
  }

  async contarOperativosConZonal(zonalId: number): Promise<number> {
    return this.prisma.operativoZonal.count({ where: { zonalId } });
  }

  /** Cuántos puntos (activos o no) cuelgan de una zonal: bloquean su borrado físico. */
  async contarPuntosDeZonal(zonalId: number): Promise<number> {
    return this.prisma.puntoEncuentro.count({ where: { zonalId } });
  }

  // ─────────── Borrado FÍSICO (baja definitiva). Solo lo llama el servicio tras comprobar
  // que el valor no se usó en ningún operativo (las FK hacia el catálogo son RESTRICT). ───────────

  async eliminarZonal(
    id: number,
    cliente: Prisma.TransactionClient,
  ): Promise<void> {
    await cliente.zonal.delete({ where: { id } });
  }

  async eliminarPunto(
    id: number,
    cliente: Prisma.TransactionClient,
  ): Promise<void> {
    await cliente.puntoEncuentro.delete({ where: { id } });
  }

  async eliminarTipoControl(
    id: number,
    cliente: Prisma.TransactionClient,
  ): Promise<void> {
    await cliente.tipoControl.delete({ where: { id } });
  }

  async eliminarInstitucion(
    id: number,
    cliente: Prisma.TransactionClient,
  ): Promise<void> {
    await cliente.institucion.delete({ where: { id } });
  }

  /**
   * Los puntos VIGENTES de una zonal, sin distinguir formulario. Es lo que se desactiva en
   * cascada al dar de baja la zonal: un punto pertenece a la zonal por `zonalId`, no por
   * el formulario.
   */
  async puntosActivosDeZonal(
    zonalId: number,
  ): Promise<{ id: number; nombre: string }[]> {
    return this.prisma.puntoEncuentro.findMany({
      where: { zonalId, activo: true },
      select: { id: true, nombre: true },
    });
  }

  /**
   * Las zonales que ese formulario ofrece de verdad: aquellas donde tiene al menos un
   * punto de encuentro vigente.
   *
   * RN-18 decia que la lista no se filtraba nunca, y el motivo escrito aqui era que
   * «lo que delimita el formulario son los PUNTOS, de modo que el filtro se aplica
   * solo». Se aplicaba tarde: el punto de encuentro es OBLIGATORIO al registrar y
   * ningun formulario admite captura libre de punto, asi que una zonal sin puntos no
   * es una lista vacia, es un callejon sin salida. Ofrecerla es ofrecer un error.
   *
   * Al derivarla de los puntos no hay nada que mantener aparte ni que se pueda
   * desincronizar: se agrega un punto en una zonal y la zonal aparece; se retira el
   * ultimo y desaparece.
   */
  async zonalesDeFormulario(formularioId: number): Promise<Zonal[]> {
    return this.prisma.zonal.findMany({
      where: {
        activo: true,
        puntos: {
          some: { activo: true, formularios: { some: { formularioId } } },
        },
      },
      orderBy: { orden: 'asc' },
    });
  }

  async buscarZonal(zonalId: number): Promise<Zonal | null> {
    return this.prisma.zonal.findUnique({ where: { id: zonalId } });
  }

  async catalogosDeFormulario(
    formularioId: number,
  ): Promise<CatalogosDelimitados> {
    const [puntos, tipos, instituciones] = await Promise.all([
      this.prisma.puntoEncuentro.findMany({
        where: { activo: true, formularios: { some: { formularioId } } },
        include: { zonal: true, formularios: CON_FORMULARIOS },
        orderBy: { nombre: 'asc' },
      }),
      this.prisma.tipoControl.findMany({
        where: { activo: true, formularioId },
        orderBy: { nombre: 'asc' },
      }),
      this.prisma.institucion.findMany({
        where: { activo: true, formularios: { some: { formularioId } } },
        include: { formularios: CON_FORMULARIOS },
        orderBy: { sigla: 'asc' },
      }),
    ]);

    return { puntos, tiposControl: tipos, instituciones };
  }

  /**
   * Igual que `catalogosDeFormulario` PERO INCLUYE LOS DESACTIVADOS, para la
   * administración. Es lo que cierra PV-36: el camino operativo filtra `activo: true`
   * —lo comparte con el registro de operativos y no puede ver lo retirado—, así que
   * reactivar exigía un camino propio que sí lo viera.
   *
   * La baja conserva las filas puente, de modo que un valor desactivado sigue
   * perteneciendo a su formulario y aparece aquí con `activo: false`.
   */
  async catalogosDeFormularioConInactivos(
    formularioId: number,
  ): Promise<CatalogosDelimitados> {
    const [puntos, tipos, instituciones] = await Promise.all([
      this.prisma.puntoEncuentro.findMany({
        where: { formularios: { some: { formularioId } } },
        include: { zonal: true, formularios: CON_FORMULARIOS },
        orderBy: [{ activo: 'desc' }, { nombre: 'asc' }],
      }),
      this.prisma.tipoControl.findMany({
        where: { formularioId },
        orderBy: [{ activo: 'desc' }, { nombre: 'asc' }],
      }),
      this.prisma.institucion.findMany({
        where: { formularios: { some: { formularioId } } },
        include: { formularios: CON_FORMULARIOS },
        orderBy: [{ activo: 'desc' }, { sigla: 'asc' }],
      }),
    ]);

    return { puntos, tiposControl: tipos, instituciones };
  }

  /** RN-17. El punto depende de la zonal, dentro de los del formulario. */
  async puntosDeFormularioYZonal(
    formularioId: number,
    zonalId: number,
  ): Promise<PuntoEncuentro[]> {
    return this.prisma.puntoEncuentro.findMany({
      where: {
        activo: true,
        zonalId,
        formularios: { some: { formularioId } },
      },
      orderBy: { nombre: 'asc' },
    });
  }

  // ───────────────── Denominaciones, para evitar duplicados ─────────────────

  async nombresDePuntosDeZonal(
    zonalId: number,
  ): Promise<{ id: number; nombre: string }[]> {
    return this.prisma.puntoEncuentro.findMany({
      where: { zonalId },
      select: { id: true, nombre: true },
    });
  }

  async nombresDeTiposControlDeFormulario(
    formularioId: number,
  ): Promise<{ id: number; nombre: string }[]> {
    return this.prisma.tipoControl.findMany({
      where: { formularioId },
      select: { id: true, nombre: true },
    });
  }

  async siglasDeInstituciones(): Promise<{ id: number; sigla: string }[]> {
    return this.prisma.institucion.findMany({
      select: { id: true, sigla: true },
    });
  }

  // ─────────────────────────── Escritura ───────────────────────────

  async crearPunto(
    datos: { nombre: string; zonalId: number },
    cliente: Prisma.TransactionClient,
  ): Promise<PuntoEncuentro> {
    return cliente.puntoEncuentro.create({ data: datos });
  }

  async actualizarPunto(
    id: number,
    datos: { nombre?: string; zonalId?: number; activo?: boolean },
    cliente: Prisma.TransactionClient,
  ): Promise<PuntoEncuentro> {
    return cliente.puntoEncuentro.update({ where: { id }, data: datos });
  }

  async buscarPunto(id: number): Promise<PuntoEncuentro | null> {
    return this.prisma.puntoEncuentro.findUnique({ where: { id } });
  }

  async crearTipoControl(
    nombre: string,
    formularioId: number,
    cliente: Prisma.TransactionClient,
  ): Promise<TipoControl> {
    return cliente.tipoControl.create({ data: { nombre, formularioId } });
  }

  async actualizarTipoControl(
    id: number,
    datos: { nombre?: string; activo?: boolean },
    cliente: Prisma.TransactionClient,
  ): Promise<TipoControl> {
    return cliente.tipoControl.update({ where: { id }, data: datos });
  }

  async buscarTipoControl(id: number): Promise<TipoControl | null> {
    return this.prisma.tipoControl.findUnique({ where: { id } });
  }

  async crearInstitucion(
    datos: { sigla: string; nombre: string },
    cliente: Prisma.TransactionClient,
  ): Promise<Institucion> {
    return cliente.institucion.create({ data: datos });
  }

  async actualizarInstitucion(
    id: number,
    datos: { sigla?: string; nombre?: string; activo?: boolean },
    cliente: Prisma.TransactionClient,
  ): Promise<Institucion> {
    return cliente.institucion.update({ where: { id }, data: datos });
  }

  async buscarInstitucion(id: number): Promise<Institucion | null> {
    return this.prisma.institucion.findUnique({ where: { id } });
  }

  // ──────────────────── Delimitación por formulario ────────────────────

  async vincularPunto(
    puntoId: number,
    formularioIds: number[],
    cliente: Prisma.TransactionClient,
  ): Promise<void> {
    if (formularioIds.length === 0) return;
    await cliente.formularioPunto.createMany({
      data: formularioIds.map((formularioId) => ({ formularioId, puntoId })),
      skipDuplicates: true,
    });
  }

  async vincularInstitucion(
    institucionId: number,
    formularioIds: number[],
    cliente: Prisma.TransactionClient,
  ): Promise<void> {
    if (formularioIds.length === 0) return;
    await cliente.formularioInstitucion.createMany({
      data: formularioIds.map((formularioId) => ({
        formularioId,
        institucionId,
      })),
      skipDuplicates: true,
    });
  }

  // ──────────────── Re-delimitación · L-07, 2026-09-02 ────────────────

  /**
   * La delimitación vigente de un valor. Se lee ANTES de cambiarla porque la regla que
   * la protege mira lo que se retira, y solo se retira lo que estaba puesto: un
   * formulario con operativos sobre el valor pero sin fila puente —los hay, por arrastre
   * histórico— no se está retirando de nada y no debe bloquear nada.
   */
  async formulariosDePunto(puntoId: number): Promise<number[]> {
    const filas = await this.prisma.formularioPunto.findMany({
      where: { puntoId },
      select: { formularioId: true },
    });
    return filas.map((fila) => fila.formularioId);
  }

  async formulariosDeInstitucion(institucionId: number): Promise<number[]> {
    const filas = await this.prisma.formularioInstitucion.findMany({
      where: { institucionId },
      select: { formularioId: true },
    });
    return filas.map((fila) => fila.formularioId);
  }

  /**
   * DEJA LA DELIMITACIÓN EXACTAMENTE EN `formularioIds`: retira las que sobran y agrega
   * las que faltan.
   *
   * Se retira primero y se agrega después, dentro de la misma transacción, para que un
   * valor nunca quede sin ninguna delimitación a mitad de camino: sin filas puente no
   * aparece en ningún catálogo y se vuelve invisible incluso para quien lo está
   * editando. Quién puede quedarse sin cuáles lo decide el servicio, que es quien sabe
   * qué operativos hay detrás.
   */
  async redelimitarPunto(
    puntoId: number,
    formularioIds: number[],
    cliente: Prisma.TransactionClient,
  ): Promise<void> {
    await cliente.formularioPunto.deleteMany({
      where: { puntoId, formularioId: { notIn: formularioIds } },
    });
    await this.vincularPunto(puntoId, formularioIds, cliente);
  }

  async redelimitarInstitucion(
    institucionId: number,
    formularioIds: number[],
    cliente: Prisma.TransactionClient,
  ): Promise<void> {
    await cliente.formularioInstitucion.deleteMany({
      where: { institucionId, formularioId: { notIn: formularioIds } },
    });
    await this.vincularInstitucion(institucionId, formularioIds, cliente);
  }

  /**
   * Cuántos operativos DE CADA FORMULARIO usan el valor. No basta el total: retirar un
   * valor del formulario 1 es inocuo si los doce operativos que lo usan son del 5.
   */
  async usosDePuntoPorFormulario(puntoId: number): Promise<UsoPorFormulario[]> {
    const filas = await this.prisma.operativo.groupBy({
      by: ['formularioId'],
      where: { puntoEncuentroId: puntoId },
      _count: true,
    });
    return filas.map((fila) => ({
      formularioId: fila.formularioId,
      total: fila._count,
    }));
  }

  async usosDeTipoControlPorFormulario(
    tipoControlId: number,
  ): Promise<UsoPorFormulario[]> {
    const filas = await this.prisma.operativo.groupBy({
      by: ['formularioId'],
      where: { tipoControlId },
      _count: true,
    });
    return filas.map((fila) => ({
      formularioId: fila.formularioId,
      total: fila._count,
    }));
  }

  async usosDeInstitucionPorFormulario(
    institucionId: number,
  ): Promise<UsoPorFormulario[]> {
    // Aquí no sirve `groupBy`: la institución cuelga de la tabla puente y el formulario
    // del operativo, de modo que agrupar exigiría agrupar por una columna de otra tabla.
    // Se traen los formularios y se cuentan aquí; son decenas de filas, no millones.
    const filas = await this.prisma.operativoInstitucion.findMany({
      where: { institucionId },
      select: { operativo: { select: { formularioId: true } } },
    });

    const conteo = new Map<number, number>();
    for (const fila of filas) {
      const formularioId = fila.operativo.formularioId;
      conteo.set(formularioId, (conteo.get(formularioId) ?? 0) + 1);
    }
    return [...conteo].map(([formularioId, total]) => ({
      formularioId,
      total,
    }));
  }

  // ─────────────────────── Uso en cuadros históricos ───────────────────────

  /** RF-058. Cuántos operativos registran este punto de encuentro. */
  async contarOperativosConPunto(puntoId: number): Promise<number> {
    return this.prisma.operativo.count({
      where: { puntoEncuentroId: puntoId },
    });
  }

  async contarOperativosConTipoControl(tipoId: number): Promise<number> {
    return this.prisma.operativo.count({ where: { tipoControlId: tipoId } });
  }

  async contarOperativosConInstitucion(institucionId: number): Promise<number> {
    return this.prisma.operativoInstitucion.count({ where: { institucionId } });
  }
}
