/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Zonas de la ciudad
 * Archivo: zonas-ciudad.service.ts
 * Responsabilidad: Administrar las zonas de la ciudad (t_zonal), la tabla maestra de las zonales.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-05
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 * LAS ZONAS DE LA CIUDAD VUELVEN A ADMINISTRARSE (2026-11-05, decisión del negocio).
 *
 * Del 2026-09-04 al 2026-10-13 el administrador creaba zonales en `t_zonal` desde Catálogos; con
 * la zonal por formulario esa alta pasó a `t_zonal_formulario` y `t_zonal` quedó cerrada: una zona
 * nueva («Matriz») exigía una migración. Ahora tiene su pantalla propia, separada de Catálogos
 * porque no depende de ningún formulario:
 *
 *   - CREAR: nombre en formato título y único sin tildes ni mayúsculas, sector obligatorio (de él
 *     sale el traslado por defecto «mismo sector»), código derivado del nombre y fijo.
 *   - EDITAR: nombre, sector y orden. El código no cambia nunca.
 *   - DESACTIVAR / ELIMINAR: las reglas de `politicas/zona-ciudad.ts`.
 *   - El DMQ no se toca.
 *
 * Una zona nueva no aparece sola en ningún formulario: cada uno la agrega en Catálogos. Sí aparece
 * en personal, flota y la matriz de traslados, que leen `t_zonal` directamente (`GET /zonales`).
 *
 * LA AUDITORÍA SE ESCRIBE DENTRO DE LA TRANSACCIÓN (DA-09).
 * ═══════════════════════════════════════════════════════════════════════════════
 */

import { Injectable } from '@nestjs/common';
import {
  AccionAuditoria,
  Prisma,
  type RolDepartamental,
  type SectorCiudad,
  type Zonal,
} from '@prisma/client';

import { AuditoriaService } from '../../../common/auditoria/auditoria.service';
import { CODIGOS_ERROR } from '../../../common/errors/codigos-error';
import {
  RecursoNoEncontradoError,
  ReglaNegocioError,
  ValidacionError,
} from '../../../common/errors/errores-dominio';
import {
  aFormatoTitulo,
  normalizarParaComparar,
} from '../../../common/utilidades/texto';
import {
  ZonasCiudadRepository,
  type DatosZonaCiudad,
  type ZonaConUso,
} from '../infrastructure/zonas-ciudad.repository';
import {
  codigoDeZona,
  MOTIVO_DMQ,
  puedeDesactivarZona,
  puedeEliminarZona,
  type UsoDeZona,
  type VeredictoZona,
} from './politicas/zona-ciudad';

/** Quién escribe, para la auditoría. */
export interface AutorZona {
  usuarioId: number;
  rol: RolDepartamental;
}

/** Una zona tal como la ve la administración. */
export interface VistaZonaCiudad {
  zona: Zonal;
  uso: UsoDeZona;
  /** Números de los formularios que la tienen activa. */
  formulariosActivos: number[];
  /** Pares de la matriz con otra zona activa que todavía usan la regla general. */
  paresSinTiempo: number;
  desactivar: VeredictoZona;
  eliminar: VeredictoZona;
}

const LARGO_MINIMO_NOMBRE = 3;
const LARGO_MAXIMO_NOMBRE = 90;

/** Las columnas de la traza. */
const comoColumnas = (z: Zonal): Record<string, unknown> => ({
  zona_nombre: z.nombre,
  zona_sector: z.sector,
  zona_orden: z.orden,
  zona_activo: z.activo,
});

@Injectable()
export class ZonasCiudadService {
  constructor(
    private readonly repositorio: ZonasCiudadRepository,
    private readonly auditoria: AuditoriaService,
  ) {}

  async listar(): Promise<VistaZonaCiudad[]> {
    const [zonas, activas] = await Promise.all([
      this.repositorio.listar(),
      this.repositorio.contarActivasSinDmq(),
    ]);
    return zonas.map((zona) => this.vista(zona, activas));
  }

  async crear(
    datos: { nombre: string; sector: SectorCiudad; orden?: number },
    autor: AutorZona,
  ): Promise<VistaZonaCiudad> {
    const nombre = this.nombreValido(datos.nombre);
    const existentes = await this.repositorio.resumenes();
    this.exigirNombreLibre(nombre, existentes);

    const codigo = codigoDeZona(
      nombre,
      new Set(existentes.map((z) => z.codigo)),
    );
    const orden =
      datos.orden ?? Math.max(0, ...existentes.map((z) => z.orden)) + 1;

    const id = await this.escribir(async (cliente) => {
      const creada = await this.repositorio.crear(
        { codigo, nombre, sector: datos.sector, orden },
        cliente,
      );
      await this.auditoria.registrar(
        {
          entidad: 't_zonal',
          entidadId: creada.id,
          accion: AccionAuditoria.CREAR,
          usuario: autor.usuarioId,
          rol: autor.rol,
        },
        cliente,
      );
      return creada.id;
    });
    return this.obtener(id);
  }

  async actualizar(
    id: number,
    datos: { nombre?: string; sector?: SectorCiudad; orden?: number },
    autor: AutorZona,
  ): Promise<VistaZonaCiudad> {
    const actual = await this.exigirEditable(id);
    const cambios: DatosZonaCiudad = {
      sector: datos.sector,
      orden: datos.orden,
    };
    if (datos.nombre !== undefined) {
      const nombre = this.nombreValido(datos.nombre);
      if (nombre !== actual.nombre) {
        this.exigirNombreLibre(
          nombre,
          (await this.repositorio.resumenes()).filter((z) => z.id !== id),
        );
        cambios.nombre = nombre;
      }
    }
    return this.aplicar(actual, cambios, autor);
  }

  async desactivar(id: number, autor: AutorZona): Promise<VistaZonaCiudad> {
    const actual = await this.exigir(id);
    if (!actual.activo) return this.obtener(id);
    const veredicto = puedeDesactivarZona(
      actual.esDmq,
      actual.formularios.map((f) => String(f.formulario.numero)),
    );
    if (!veredicto.permitido) {
      throw new ReglaNegocioError(
        CODIGOS_ERROR.CATALOGO_EN_USO,
        veredicto.motivo as string,
        { zonaId: id },
      );
    }
    return this.aplicar(actual, { activo: false }, autor);
  }

  async reactivar(id: number, autor: AutorZona): Promise<VistaZonaCiudad> {
    const actual = await this.exigir(id);
    if (actual.activo) return this.obtener(id);
    return this.aplicar(actual, { activo: true }, autor);
  }

  /** Borrado definitivo, solo de una zona sin ningún uso. Sus pares de traslado se van con ella. */
  async eliminar(id: number, autor: AutorZona): Promise<string> {
    const actual = await this.exigir(id);
    const veredicto = puedeEliminarZona(actual.esDmq, usoDe(actual));
    if (!veredicto.permitido) {
      throw new ReglaNegocioError(
        CODIGOS_ERROR.CATALOGO_EN_USO,
        veredicto.motivo as string,
        { zonaId: id },
      );
    }
    await this.escribir(async (cliente) => {
      await this.auditoria.registrar(
        {
          entidad: 't_zonal',
          entidadId: id,
          accion: AccionAuditoria.ELIMINAR,
          usuario: autor.usuarioId,
          rol: autor.rol,
          cambios: [{ campo: 'zona_nombre', valorAnterior: actual.nombre }],
        },
        cliente,
      );
      await this.repositorio.eliminar(id, cliente);
    });
    return actual.nombre;
  }

  private async aplicar(
    actual: ZonaConUso,
    cambios: DatosZonaCiudad,
    autor: AutorZona,
  ): Promise<VistaZonaCiudad> {
    const pedidos = Object.fromEntries(
      Object.entries({
        zona_nombre: cambios.nombre,
        zona_sector: cambios.sector,
        zona_orden: cambios.orden,
        zona_activo: cambios.activo,
      }).filter(([, valor]) => valor !== undefined),
    );
    const traza = this.auditoria.compararCambios(comoColumnas(actual), pedidos);
    if (traza.length === 0) return this.obtener(actual.id);

    await this.escribir(async (cliente) => {
      await this.repositorio.actualizar(actual.id, cambios, cliente);
      await this.auditoria.registrar(
        {
          entidad: 't_zonal',
          entidadId: actual.id,
          accion: AccionAuditoria.ACTUALIZAR,
          usuario: autor.usuarioId,
          rol: autor.rol,
          cambios: traza,
        },
        cliente,
      );
    });
    return this.obtener(actual.id);
  }

  /**
   * Escribe en una transacción y traduce el choque con `uq_zonal_nombre` (dos altas simultáneas
   * con el mismo nombre) al mismo 409 que la comprobación previa.
   */
  private async escribir<T>(
    operacion: (cliente: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    try {
      return await this.repositorio.ejecutarEnTransaccion(operacion);
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ReglaNegocioError(
          CODIGOS_ERROR.CATALOGO_DUPLICADO,
          'Ya existe una zona de la ciudad con ese nombre.',
        );
      }
      throw error;
    }
  }

  private async obtener(id: number): Promise<VistaZonaCiudad> {
    const [zona, activas] = await Promise.all([
      this.exigir(id),
      this.repositorio.contarActivasSinDmq(),
    ]);
    return this.vista(zona, activas);
  }

  private vista(zona: ZonaConUso, activasSinDmq: number): VistaZonaCiudad {
    const uso = usoDe(zona);
    const formulariosActivos = zona.formularios.map((f) => f.formulario.numero);
    const vigente = zona.activo && !zona.esDmq;
    const conTiempo = zona._count.trasladosDesde + zona._count.trasladosHacia;
    return {
      zona,
      uso,
      formulariosActivos,
      paresSinTiempo: vigente
        ? Math.max(0, 2 * (activasSinDmq - 1) - conTiempo)
        : 0,
      desactivar: zona.activo
        ? puedeDesactivarZona(zona.esDmq, formulariosActivos.map(String))
        : { permitido: false, motivo: 'Ya está desactivada.' },
      eliminar: puedeEliminarZona(zona.esDmq, uso),
    };
  }

  private async exigir(id: number): Promise<ZonaConUso> {
    const zona = await this.repositorio.buscar(id);
    if (!zona) {
      throw new RecursoNoEncontradoError(
        'La zona de la ciudad indicada no existe.',
        { zonaId: id },
      );
    }
    return zona;
  }

  private async exigirEditable(id: number): Promise<ZonaConUso> {
    const zona = await this.exigir(id);
    if (zona.esDmq) throw new ValidacionError(MOTIVO_DMQ, { zonaId: id });
    return zona;
  }

  /** Formato título, como las zonales de formulario: «MATRIZ» → «Matriz». */
  private nombreValido(nombre: string): string {
    const limpio = aFormatoTitulo(nombre);
    if (
      limpio.length < LARGO_MINIMO_NOMBRE ||
      limpio.length > LARGO_MAXIMO_NOMBRE
    ) {
      throw new ValidacionError(
        `El nombre de la zona tiene de ${LARGO_MINIMO_NOMBRE} a ${LARGO_MAXIMO_NOMBRE} caracteres.`,
        { campo: 'nombre' },
      );
    }
    return limpio;
  }

  /** «Calderón» y «CALDERON» son la misma zona. */
  private exigirNombreLibre(nombre: string, otras: { nombre: string }[]): void {
    const clave = normalizarParaComparar(nombre);
    const igual = otras.find((z) => normalizarParaComparar(z.nombre) === clave);
    if (igual) {
      throw new ReglaNegocioError(
        CODIGOS_ERROR.CATALOGO_DUPLICADO,
        `Ya existe la zona «${igual.nombre}». Use otro nombre o edite esa.`,
        { nombre },
      );
    }
  }
}

/** El uso de una zona, agrupado como lo pregunta la política. */
function usoDe(zona: ZonaConUso): UsoDeZona {
  const c = zona._count;
  return {
    operativos:
      c.operativos + c.tramosDesde + c.tramosHacia + c.registrosPrincipales,
    formularios: c.formularios,
    puntos: c.puntos,
    personal: c.funcionarios,
    flota: c.ubicaciones + c.talleres,
  };
}
