/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Formularios y catálogos
 * Archivo: catalogos.service.ts
 * Responsabilidad: Publicar los catálogos delimitados y gobernar su administración.
 * Desarrollador: Steven Matute
 * Fecha: 2026-08-05
 *
 * TRES REGLAS GOBIERNAN ESTE ARCHIVO.
 *
 * RN-16 · Cada formulario despliega SUS catálogos. La consulta pasa siempre por las
 * tablas puente. Un formulario sin delimitación devuelve listas vacías; nunca el
 * catálogo completo.
 *
 * RN-18 · Las zonales se ofrecen siempre completas. No dependen del formulario.
 *
 * RF-058 e INV-22 · Un valor de catálogo NO SE ELIMINA. `eliminar` desactiva, y lo
 * hace siempre, esté o no usado en cuadros históricos. La alternativa —borrar cuando
 * nadie lo usa— exige acertar en la comprobación cada vez; desactivar siempre lo
 * garantiza por construcción. Las claves foráneas hacia el catálogo son `RESTRICT`,
 * de modo que un borrado físico fallaría en la base de todos modos.
 */

import { Injectable } from '@nestjs/common';
import {
  AccionAuditoria,
  type Institucion,
  type Prisma,
  type PuntoEncuentro,
  type TipoControl,
  type Zonal,
} from '@prisma/client';

import {
  AuditoriaService,
  type CambioCampo,
} from '../../../common/auditoria/auditoria.service';
import {
  RecursoNoEncontradoError,
  ValidacionError,
} from '../../../common/errors/errores-dominio';
import { normalizarParaComparar } from '../../../common/utilidades/texto';
import {
  CatalogosRepository,
  type CatalogosDelimitados,
} from '../infrastructure/catalogos.repository';
import { FormulariosService } from './formularios.service';

/** Catálogos de un formulario, con lo que la pantalla necesita para dibujarlos. */
export interface CatalogosDeFormulario extends CatalogosDelimitados {
  zonales: Zonal[];
  permiteCapturaLibre: boolean;
}

/** Resultado de una baja lógica, con el motivo que se le muestra al administrador. */
export interface ResultadoBaja<T> {
  registro: T;
  usosHistoricos: number;
  mensaje: string;
}

@Injectable()
export class CatalogosService {
  constructor(
    private readonly repositorio: CatalogosRepository,
    private readonly formularios: FormulariosService,
    private readonly auditoria: AuditoriaService,
  ) {}

  // ─────────────────────────── Consulta ───────────────────────────

  /** RN-18. Las once filas: las diez zonales más el ámbito distrital. */
  async listarZonales(): Promise<Zonal[]> {
    return this.repositorio.listarZonales();
  }

  async obtenerCatalogos(codigo: string): Promise<CatalogosDeFormulario> {
    const formulario = await this.formularios.obtenerDefinicion(codigo);

    const [delimitados, zonales] = await Promise.all([
      this.repositorio.catalogosDeFormulario(formulario.id),
      this.repositorio.listarZonales(),
    ]);

    return {
      ...delimitados,
      zonales,
      permiteCapturaLibre: formulario.permiteCapturaLibre,
    };
  }

  /** RN-17. Los puntos del formulario que pertenecen a la zonal indicada. */
  async obtenerPuntos(
    codigo: string,
    zonalId: number,
  ): Promise<PuntoEncuentro[]> {
    const formulario = await this.formularios.obtenerDefinicion(codigo);
    await this.exigirZonal(zonalId);

    return this.repositorio.puntosDeFormularioYZonal(formulario.id, zonalId);
  }

  // ─────────────────── Administración · puntos ───────────────────

  async crearPunto(
    datos: { nombre: string; zonalId: number; formularioIds?: number[] },
    usuarioId: number,
  ): Promise<PuntoEncuentro> {
    const nombre = datos.nombre.trim();
    await this.exigirZonal(datos.zonalId);
    await this.exigirFormulariosExistentes(datos.formularioIds);

    const existentes = await this.repositorio.nombresDePuntosDeZonal(
      datos.zonalId,
    );
    this.exigirDenominacionLibre(
      nombre,
      existentes.map((fila) => fila.nombre),
      'punto de encuentro',
    );

    return this.escribirConTraza(
      't_punto_encuentro',
      AccionAuditoria.CREAR,
      usuarioId,
      async (cliente) => {
        const punto = await this.repositorio.crearPunto(
          { nombre, zonalId: datos.zonalId },
          cliente,
        );
        await this.repositorio.vincularPunto(
          punto.id,
          datos.formularioIds ?? [],
          cliente,
        );
        return punto;
      },
    );
  }

  async actualizarPunto(
    id: number,
    datos: { nombre?: string; zonalId?: number; activo?: boolean },
    usuarioId: number,
  ): Promise<PuntoEncuentro> {
    const punto = await this.exigirPunto(id);
    const nombre = datos.nombre?.trim();
    const zonalId = datos.zonalId ?? punto.zonalId;

    if (datos.zonalId !== undefined) await this.exigirZonal(datos.zonalId);

    if (nombre !== undefined && nombre !== punto.nombre) {
      const existentes = await this.repositorio.nombresDePuntosDeZonal(zonalId);
      this.exigirDenominacionLibre(
        nombre,
        existentes.filter((fila) => fila.id !== id).map((fila) => fila.nombre),
        'punto de encuentro',
      );
    }

    // Las claves son NOMBRES DE COLUMNA, no propiedades del modelo: la traza la lee
    // quien investiga un cambio en la base, y una auditoría que unas veces dice
    // `nombre` y otras `pcto_activo` obliga a traducir mentalmente en cada consulta.
    const cambios = this.auditoria.compararCambios(
      {
        pcto_nombre: punto.nombre,
        zona_id: punto.zonalId,
        pcto_activo: punto.activo,
      },
      {
        pcto_nombre: nombre ?? punto.nombre,
        zona_id: zonalId,
        pcto_activo: datos.activo ?? punto.activo,
      },
    );
    if (cambios.length === 0) return punto;

    return this.escribirConTraza(
      't_punto_encuentro',
      AccionAuditoria.ACTUALIZAR,
      usuarioId,
      (cliente) =>
        this.repositorio.actualizarPunto(
          id,
          { nombre, zonalId: datos.zonalId, activo: datos.activo },
          cliente,
        ),
      cambios,
    );
  }

  async desactivarPunto(
    id: number,
    usuarioId: number,
  ): Promise<ResultadoBaja<PuntoEncuentro>> {
    const punto = await this.exigirPunto(id);
    const usos = await this.repositorio.contarOperativosConPunto(id);

    if (!punto.activo) {
      return this.bajaSinCambio(punto, usos, punto.nombre);
    }

    const registro = await this.escribirConTraza(
      't_punto_encuentro',
      AccionAuditoria.ELIMINAR,
      usuarioId,
      (cliente) =>
        this.repositorio.actualizarPunto(id, { activo: false }, cliente),
      [{ campo: 'pcto_activo', valorAnterior: 'true', valorNuevo: 'false' }],
    );

    return {
      registro,
      usosHistoricos: usos,
      mensaje: this.mensajeDeBaja(punto.nombre, usos),
    };
  }

  // ───────────── Administración · tipos de control ─────────────

  async crearTipoControl(
    datos: { nombre: string; formularioIds?: number[] },
    usuarioId: number,
  ): Promise<TipoControl> {
    const nombre = datos.nombre.trim();
    await this.exigirFormulariosExistentes(datos.formularioIds);

    const existentes = await this.repositorio.nombresDeTiposControl();
    this.exigirDenominacionLibre(
      nombre,
      existentes.map((fila) => fila.nombre),
      'tipo de control',
    );

    return this.escribirConTraza(
      't_tipo_control',
      AccionAuditoria.CREAR,
      usuarioId,
      async (cliente) => {
        const tipo = await this.repositorio.crearTipoControl(nombre, cliente);
        await this.repositorio.vincularTipoControl(
          tipo.id,
          datos.formularioIds ?? [],
          cliente,
        );
        return tipo;
      },
    );
  }

  async actualizarTipoControl(
    id: number,
    datos: { nombre?: string; activo?: boolean },
    usuarioId: number,
  ): Promise<TipoControl> {
    const tipo = await this.exigirTipoControl(id);
    const nombre = datos.nombre?.trim();

    if (nombre !== undefined && nombre !== tipo.nombre) {
      const existentes = await this.repositorio.nombresDeTiposControl();
      this.exigirDenominacionLibre(
        nombre,
        existentes.filter((fila) => fila.id !== id).map((fila) => fila.nombre),
        'tipo de control',
      );
    }

    const cambios = this.auditoria.compararCambios(
      { tico_nombre: tipo.nombre, tico_activo: tipo.activo },
      {
        tico_nombre: nombre ?? tipo.nombre,
        tico_activo: datos.activo ?? tipo.activo,
      },
    );
    if (cambios.length === 0) return tipo;

    return this.escribirConTraza(
      't_tipo_control',
      AccionAuditoria.ACTUALIZAR,
      usuarioId,
      (cliente) =>
        this.repositorio.actualizarTipoControl(
          id,
          { nombre, activo: datos.activo },
          cliente,
        ),
      cambios,
    );
  }

  async desactivarTipoControl(
    id: number,
    usuarioId: number,
  ): Promise<ResultadoBaja<TipoControl>> {
    const tipo = await this.exigirTipoControl(id);
    const usos = await this.repositorio.contarOperativosConTipoControl(id);

    if (!tipo.activo) return this.bajaSinCambio(tipo, usos, tipo.nombre);

    const registro = await this.escribirConTraza(
      't_tipo_control',
      AccionAuditoria.ELIMINAR,
      usuarioId,
      (cliente) =>
        this.repositorio.actualizarTipoControl(id, { activo: false }, cliente),
      [{ campo: 'tico_activo', valorAnterior: 'true', valorNuevo: 'false' }],
    );

    return {
      registro,
      usosHistoricos: usos,
      mensaje: this.mensajeDeBaja(tipo.nombre, usos),
    };
  }

  // ─────────────── Administración · instituciones ───────────────

  async crearInstitucion(
    datos: { sigla: string; nombre: string; formularioIds?: number[] },
    usuarioId: number,
  ): Promise<Institucion> {
    const sigla = datos.sigla.trim();
    const nombre = datos.nombre.trim();
    await this.exigirFormulariosExistentes(datos.formularioIds);

    const existentes = await this.repositorio.siglasDeInstituciones();
    this.exigirDenominacionLibre(
      sigla,
      existentes.map((fila) => fila.sigla),
      'institución',
    );

    return this.escribirConTraza(
      't_institucion',
      AccionAuditoria.CREAR,
      usuarioId,
      async (cliente) => {
        const institucion = await this.repositorio.crearInstitucion(
          { sigla, nombre },
          cliente,
        );
        await this.repositorio.vincularInstitucion(
          institucion.id,
          datos.formularioIds ?? [],
          cliente,
        );
        return institucion;
      },
    );
  }

  async actualizarInstitucion(
    id: number,
    datos: { sigla?: string; nombre?: string; activo?: boolean },
    usuarioId: number,
  ): Promise<Institucion> {
    const institucion = await this.exigirInstitucion(id);
    const sigla = datos.sigla?.trim();
    const nombre = datos.nombre?.trim();

    if (sigla !== undefined && sigla !== institucion.sigla) {
      const existentes = await this.repositorio.siglasDeInstituciones();
      this.exigirDenominacionLibre(
        sigla,
        existentes.filter((fila) => fila.id !== id).map((fila) => fila.sigla),
        'institución',
      );
    }

    const cambios = this.auditoria.compararCambios(
      {
        inst_sigla: institucion.sigla,
        inst_nombre: institucion.nombre,
        inst_activo: institucion.activo,
      },
      {
        inst_sigla: sigla ?? institucion.sigla,
        inst_nombre: nombre ?? institucion.nombre,
        inst_activo: datos.activo ?? institucion.activo,
      },
    );
    if (cambios.length === 0) return institucion;

    return this.escribirConTraza(
      't_institucion',
      AccionAuditoria.ACTUALIZAR,
      usuarioId,
      (cliente) =>
        this.repositorio.actualizarInstitucion(
          id,
          { sigla, nombre, activo: datos.activo },
          cliente,
        ),
      cambios,
    );
  }

  async desactivarInstitucion(
    id: number,
    usuarioId: number,
  ): Promise<ResultadoBaja<Institucion>> {
    const institucion = await this.exigirInstitucion(id);
    const usos = await this.repositorio.contarOperativosConInstitucion(id);

    if (!institucion.activo) {
      return this.bajaSinCambio(institucion, usos, institucion.sigla);
    }

    const registro = await this.escribirConTraza(
      't_institucion',
      AccionAuditoria.ELIMINAR,
      usuarioId,
      (cliente) =>
        this.repositorio.actualizarInstitucion(id, { activo: false }, cliente),
      [{ campo: 'inst_activo', valorAnterior: 'true', valorNuevo: 'false' }],
    );

    return {
      registro,
      usosHistoricos: usos,
      mensaje: this.mensajeDeBaja(institucion.sigla, usos),
    };
  }

  // ─────────────────────────── Apoyo ───────────────────────────

  /**
   * Escribe y audita en la misma transacción (DA-09).
   *
   * Concentra aquí lo que las nueve operaciones de administración comparten: abrir la
   * transacción, dejar la traza con el identificador que la operación produjo —que en
   * un alta solo se conoce después de insertar— y devolver la fila.
   */
  private async escribirConTraza<T extends { id: number }>(
    entidad: string,
    accion: AccionAuditoria,
    usuarioId: number,
    operacion: (cliente: Prisma.TransactionClient) => Promise<T>,
    cambios?: CambioCampo[],
  ): Promise<T> {
    return this.repositorio.ejecutarEnTransaccion(async (cliente) => {
      const fila = await operacion(cliente);

      await this.auditoria.registrar(
        {
          entidad,
          entidadId: fila.id,
          accion,
          cambios,
          usuario: usuarioId,
        },
        cliente,
      );

      return fila;
    });
  }

  /** Una baja repetida no escribe ni audita: la traza diría que no cambió nada. */
  private bajaSinCambio<T>(
    registro: T,
    usos: number,
    denominacion: string,
  ): ResultadoBaja<T> {
    return {
      registro,
      usosHistoricos: usos,
      mensaje: `${denominacion} ya estaba fuera de uso. No se modificó nada.`,
    };
  }

  private mensajeDeBaja(denominacion: string, usos: number): string {
    if (usos === 0) {
      return `${denominacion} se retiró del catálogo. Los valores de catálogo no se eliminan: se conservan para que los cuadros anteriores sigan siendo legibles.`;
    }
    return `${denominacion} se retiró del catálogo y ya no se ofrecerá al registrar. No se elimina porque está registrado en ${usos} operativo${usos === 1 ? '' : 's'} anterior${usos === 1 ? '' : 'es'}.`;
  }

  /**
   * Impide dos escrituras de la misma cosa.
   *
   * La unicidad de la base distingue mayúsculas y acentos, de modo que «Control de
   * ruido» y «CONTROL DE RUIDO» conviven como filas distintas del mismo catálogo. La
   * semilla de M-03 detecta esos casos en los datos de origen pero no puede impedir
   * los nuevos; esta comprobación sí. Ver M07_FORMULARIOS_CATALOGOS.md §5.
   */
  private exigirDenominacionLibre(
    denominacion: string,
    existentes: string[],
    catalogo: string,
  ): void {
    const canonica = normalizarParaComparar(denominacion);
    const choque = existentes.find(
      (valor) => normalizarParaComparar(valor) === canonica,
    );

    if (choque) {
      throw new ValidacionError(
        `Ya existe un ${catalogo} registrado como «${choque}». Los catálogos no distinguen mayúsculas ni acentos: use el valor existente o cámbiele el nombre a ese.`,
        { denominacionPropuesta: denominacion, denominacionExistente: choque },
      );
    }
  }

  private async exigirZonal(zonalId: number): Promise<Zonal> {
    const zonal = await this.repositorio.buscarZonal(zonalId);
    if (!zonal) {
      throw new RecursoNoEncontradoError(
        `No existe la zonal con identificador ${zonalId}.`,
        { zonalId },
      );
    }
    return zonal;
  }

  private async exigirPunto(id: number): Promise<PuntoEncuentro> {
    const punto = await this.repositorio.buscarPunto(id);
    if (!punto) {
      throw new RecursoNoEncontradoError(
        `No existe el punto de encuentro con identificador ${id}.`,
        { id },
      );
    }
    return punto;
  }

  private async exigirTipoControl(id: number): Promise<TipoControl> {
    const tipo = await this.repositorio.buscarTipoControl(id);
    if (!tipo) {
      throw new RecursoNoEncontradoError(
        `No existe el tipo de control con identificador ${id}.`,
        { id },
      );
    }
    return tipo;
  }

  private async exigirInstitucion(id: number): Promise<Institucion> {
    const institucion = await this.repositorio.buscarInstitucion(id);
    if (!institucion) {
      throw new RecursoNoEncontradoError(
        `No existe la institución con identificador ${id}.`,
        { id },
      );
    }
    return institucion;
  }

  /**
   * RF-051 a RF-053. Un valor puede nacer ya delimitado a ciertos formularios.
   * Vincularlo a un formulario inexistente dejaría una fila puente huérfana que
   * ninguna pantalla volvería a mostrar.
   */
  private async exigirFormulariosExistentes(
    formularioIds: number[] | undefined,
  ): Promise<void> {
    if (!formularioIds || formularioIds.length === 0) return;

    const inexistentes = await this.formularios.verificarExisten(formularioIds);
    if (inexistentes.length > 0) {
      throw new ValidacionError(
        `No existen los formularios con identificador ${inexistentes.join(', ')}.`,
        { formulariosInexistentes: inexistentes },
      );
    }
  }
}
