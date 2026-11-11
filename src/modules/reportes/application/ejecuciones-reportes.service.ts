/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Reportes · generador
 * Archivo: ejecuciones-reportes.service.ts
 * Responsabilidad: Descargar ahora, encolar, listar, entregar, reintentar, cancelar y quitar los
 *                  reportes del centro de descargas de cada persona.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-10
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 * CADA PERSONA VE SOLO LO SUYO. Una ejecución ajena responde 404, no 403: no se confirma que existe.
 *
 * PERMISO Y ALCANCE TRES VECES: al pedir (el guard y `validar`), al generar (el trabajador revalida
 * los roles guardados contra «Permisos por rol») y al descargar (los roles de la sesión de ese
 * momento). Si a alguien le retiran el reporte, su archivo pendiente no se entrega.
 *
 * «DESCARGAR AHORA» TAMBIÉN QUEDA EN EL CENTRO (referencia visual, aprobado el 2026-11-10): el mismo
 * archivo que se entrega se guarda cifrado 7 días. Solo hasta 31 días de periodo.
 *
 * TÍTULO Y HUELLA (2026-11-10): cada ejecución guarda su título (el de la plantilla de la que salió,
 * o el reporte y su filtro principal) y la huella de su configuración. Si ya tiene una LISTA sin
 * caducar con la misma huella, «Descargar ahora» y «Generar en segundo plano» responden 409
 * `REPORTE_YA_LISTO` con esa ejecución; con `repetir: true` se genera de nuevo.
 *
 * TRAZA: cada archivo generado deja EMITIR (entidad `reporte`, como desde el 2026-11-09) y cada
 * descarga desde el centro deja DESCARGAR (entidad `reporte_ejecucion`).
 * ═══════════════════════════════════════════════════════════════════════════════
 */

import { Injectable } from '@nestjs/common';
import {
  AccionAuditoria,
  EstadoEjecucionReporte,
  type ReporteEjecucion,
  type RolDepartamental,
} from '@prisma/client';
import { randomUUID } from 'node:crypto';
import type { Readable } from 'node:stream';

import { AuditoriaService } from '../../../common/auditoria/auditoria.service';
import type { UsuarioAutenticado } from '../../../common/auth/interfaces/usuario-autenticado.interface';
import { RecursoNoEncontradoError } from '../../../common/errors/errores-dominio';
import { AlmacenReportes } from '../infrastructure/almacen-reportes';
import { EjecucionesRepository } from '../infrastructure/ejecuciones.repository';
import { PlantillasRepository } from '../infrastructure/plantillas.repository';
import {
  LimiteEnCursoError,
  ReporteCaducadoError,
  ReporteNoListoError,
  ReporteYaListoError,
} from './errores-reportes';
import {
  GeneradorReportesService,
  TIPO_MIME,
  type PedidoReporte,
} from './generador-reportes.service';
import { TIPOS_REPORTE, type TipoReporte } from './politicas/alcance-reporte';
import { huellaDe, tituloDeEjecucion } from './politicas/huella-reporte';
import { nombreDeArchivo } from './politicas/documento-reporte';
import {
  ESTADOS_EN_CURSO,
  MOTIVO_CANCELADO,
  caducidadDe,
  enCurso,
  exigirCancelable,
  exigirDescargaDirecta,
  exigirReintentable,
} from './politicas/ejecucion-reporte';
import {
  aFormatoPrisma,
  aTipoPrisma,
  deFormatoPrisma,
  deTipoPrisma,
} from './politicas/enumerados-reporte';
import type { FiltrosReporte } from './reportes.service';

/** Lo que acompaña a un pedido: de qué plantilla sale y si se repite a sabiendas. */
export interface OpcionesEjecucion {
  plantillaId?: number;
  /** Generar aunque ya tenga uno igual listo. */
  repetir?: boolean;
}

/** Un archivo listo para responder. */
export interface ArchivoReporte {
  nombre: string;
  tipoMime: string;
  contenido: Readable;
}

/** El centro de descargas de una persona. */
export interface CentroDescargas {
  ejecuciones: ReporteEjecucion[];
  conteo: Record<EstadoEjecucionReporte, number>;
  /** Listos que todavía no vio: el número de la campana. */
  noVistos: number;
}

/** Los filtros tal como se guardan en la ejecución. */
export const filtrosGuardados = (filtros: FiltrosReporte) => ({
  desde: filtros.desde,
  hasta: filtros.hasta,
  departamento: filtros.departamento ?? null,
  formularioId: filtros.formularioId ?? null,
  zonaId: filtros.zonaId ?? null,
});

/** Los filtros de una ejecución guardada, con la forma que usa el servicio. */
export function filtrosDe(ejecucion: ReporteEjecucion): FiltrosReporte {
  const f = ejecucion.filtros as ReturnType<typeof filtrosGuardados>;
  return {
    desde: f.desde,
    hasta: f.hasta,
    ...(f.departamento ? { departamento: f.departamento } : {}),
    ...(f.formularioId ? { formularioId: f.formularioId } : {}),
    ...(f.zonaId ? { zonaId: f.zonaId } : {}),
  };
}

/** El nombre con que se descarga. */
export const nombreDeEjecucion = (ejecucion: ReporteEjecucion): string =>
  nombreDeArchivo(
    deTipoPrisma(ejecucion.tipo),
    filtrosDe(ejecucion),
    deFormatoPrisma(ejecucion.formato),
  );

@Injectable()
export class EjecucionesReportesService {
  constructor(
    private readonly generador: GeneradorReportesService,
    private readonly repositorio: EjecucionesRepository,
    private readonly plantillas: PlantillasRepository,
    private readonly almacen: AlmacenReportes,
    private readonly auditoria: AuditoriaService,
  ) {}

  /** «Descargar ahora»: genera, guarda en el centro y entrega el mismo archivo. */
  async descargarAhora(
    pedido: Omit<PedidoReporte, 'roles'>,
    usuario: UsuarioAutenticado,
    opciones: OpcionesEjecucion = {},
  ): Promise<ArchivoReporte> {
    const completo = { ...pedido, roles: usuario.roles };
    const validado = await this.generador.validar(completo);
    const { descargaDirectaMaxDias, caducidadDias } =
      await this.generador.limites();
    exigirDescargaDirecta(validado.periodo.dias, descargaDirectaMaxDias);
    const identidad = await this.identidadDe(
      pedido,
      validado,
      usuario,
      opciones,
    );

    const id = randomUUID();
    const escritura = await this.almacen.abrirEscritura(id);
    let filas: number;
    try {
      ({ filas } = await this.generador.generar(completo, escritura.destino));
    } catch (error) {
      await escritura.descartar();
      throw error;
    }
    const { ruta, bytes } = await escritura.terminar();
    const ahora = new Date();
    const ejecucion = await this.repositorio.crear({
      id,
      usuarioId: usuario.usuarioId,
      rol: usuario.rol,
      roles: usuario.roles,
      tipo: aTipoPrisma(pedido.tipo),
      formato: aFormatoPrisma(pedido.formato),
      columnas: validado.columnas.map((c) => c.clave),
      filtros: filtrosGuardados(pedido.filtros),
      alcanceTexto: validado.alcance.texto,
      ...identidad,
      estado: EstadoEjecucionReporte.LISTO,
      progreso: 100,
      filas,
      tamanoBytes: bytes,
      ruta,
      intentos: 1,
      iniciadoEn: ahora,
      terminadoEn: ahora,
      caducaEn: caducidadDe(ahora, caducidadDias),
      // Se descargó en el momento: no suma a la campana.
      vistoEn: ahora,
    });
    await this.trazarEmision(ejecucion);
    return this.archivoDe(ejecucion);
  }

  /** Encola un pedido para segundo plano. */
  async encolar(
    pedido: Omit<PedidoReporte, 'roles'>,
    usuario: UsuarioAutenticado,
    opciones: OpcionesEjecucion = {},
  ): Promise<ReporteEjecucion> {
    const validado = await this.generador.validar({
      ...pedido,
      roles: usuario.roles,
    });
    const identidad = await this.identidadDe(
      pedido,
      validado,
      usuario,
      opciones,
    );
    await this.exigirCupo(usuario.usuarioId);
    return this.repositorio.crear({
      usuarioId: usuario.usuarioId,
      rol: usuario.rol,
      roles: usuario.roles,
      tipo: aTipoPrisma(pedido.tipo),
      formato: aFormatoPrisma(pedido.formato),
      columnas: validado.columnas.map((c) => c.clave),
      filtros: filtrosGuardados(pedido.filtros),
      alcanceTexto: validado.alcance.texto,
      ...identidad,
    });
  }

  async centro(usuario: UsuarioAutenticado): Promise<CentroDescargas> {
    const ejecuciones = await this.repositorio.listarDe(usuario.usuarioId);
    const conteo = Object.fromEntries(
      Object.values(EstadoEjecucionReporte).map((estado) => [
        estado,
        ejecuciones.filter((e) => e.estado === estado).length,
      ]),
    ) as Record<EstadoEjecucionReporte, number>;
    return {
      ejecuciones,
      conteo,
      noVistos: ejecuciones.filter(
        (e) => e.estado === EstadoEjecucionReporte.LISTO && e.vistoEn === null,
      ).length,
    };
  }

  /** El archivo de una ejecución lista, con su traza. */
  async descargar(
    id: string,
    usuario: UsuarioAutenticado,
  ): Promise<ArchivoReporte> {
    const ejecucion = await this.suya(id, usuario);
    if (ejecucion.estado === EstadoEjecucionReporte.CADUCADO) {
      throw new ReporteCaducadoError();
    }
    if (ejecucion.estado !== EstadoEjecucionReporte.LISTO || !ejecucion.ruta) {
      throw new ReporteNoListoError();
    }
    await this.exigirPermiso(deTipoPrisma(ejecucion.tipo), usuario.roles);
    const archivo = await this.archivoDe(ejecucion);
    await this.auditoria.registrar({
      entidad: 'reporte_ejecucion',
      entidadId: TIPOS_REPORTE.indexOf(deTipoPrisma(ejecucion.tipo)) + 1,
      accion: AccionAuditoria.DESCARGAR,
      cambios: [
        { campo: 'ejecucion', valorNuevo: ejecucion.id },
        { campo: 'reporte', valorNuevo: deTipoPrisma(ejecucion.tipo) },
        { campo: 'formato', valorNuevo: deFormatoPrisma(ejecucion.formato) },
      ],
    });
    if (ejecucion.vistoEn === null) {
      await this.repositorio.actualizarSi(id, [EstadoEjecucionReporte.LISTO], {
        vistoEn: new Date(),
      });
    }
    return archivo;
  }

  /** «Reintentar» (fallido) o «Volver a generar» (caducado): la misma fila vuelve a la cola. */
  async reintentar(
    id: string,
    usuario: UsuarioAutenticado,
  ): Promise<ReporteEjecucion> {
    const ejecucion = await this.suya(id, usuario);
    exigirReintentable(ejecucion.estado);
    await this.exigirPermiso(deTipoPrisma(ejecucion.tipo), usuario.roles);
    await this.exigirCupo(usuario.usuarioId);
    const cambio = await this.repositorio.actualizarSi(id, [ejecucion.estado], {
      estado: EstadoEjecucionReporte.EN_COLA,
      progreso: 0,
      motivoFallo: null,
      filas: null,
      tamanoBytes: null,
      ruta: null,
      intentos: 0,
      solicitadoEn: new Date(),
      iniciadoEn: null,
      terminadoEn: null,
      caducaEn: null,
      vistoEn: null,
      // Con los roles de ahora: el trabajador los revalida.
      roles: usuario.roles,
      rol: usuario.rol,
    });
    if (!cambio)
      throw new ReporteNoListoError(
        'El reporte cambió de estado. Actualice la lista.',
      );
    return this.suya(id, usuario);
  }

  async cancelar(
    id: string,
    usuario: UsuarioAutenticado,
  ): Promise<ReporteEjecucion> {
    const ejecucion = await this.suya(id, usuario);
    exigirCancelable(ejecucion.estado);
    const cambio = await this.repositorio.actualizarSi(id, ESTADOS_EN_CURSO, {
      estado: EstadoEjecucionReporte.FALLIDO,
      motivoFallo: MOTIVO_CANCELADO,
      terminadoEn: new Date(),
    });
    if (!cambio)
      throw new ReporteNoListoError(
        'Este reporte ya terminó: no se puede cancelar.',
      );
    return this.suya(id, usuario);
  }

  /**
   * «Quitar»: lo saca del centro. Si estaba en curso se cancela; si tenía archivo se borra (queda
   * CADUCADO en el historial, porque un LISTO sin archivo no existe).
   */
  async quitar(id: string, usuario: UsuarioAutenticado): Promise<void> {
    const ejecucion = await this.suya(id, usuario);
    if (ejecucion.ruta) await this.almacen.borrar(ejecucion.ruta);
    const ahora = new Date();
    await this.repositorio.actualizarSi(id, [ejecucion.estado], {
      quitadoEn: ahora,
      ruta: null,
      ...(enCurso(ejecucion.estado)
        ? {
            estado: EstadoEjecucionReporte.FALLIDO,
            motivoFallo: MOTIVO_CANCELADO,
            terminadoEn: ahora,
          }
        : {}),
      ...(ejecucion.estado === EstadoEjecucionReporte.LISTO
        ? { estado: EstadoEjecucionReporte.CADUCADO }
        : {}),
    });
  }

  quitarCaducados(usuario: UsuarioAutenticado): Promise<number> {
    return this.repositorio.quitarCaducadas(usuario.usuarioId);
  }

  marcarVistas(usuario: UsuarioAutenticado): Promise<number> {
    return this.repositorio.marcarVistas(usuario.usuarioId);
  }

  /** EMITIR: el archivo quedó generado. Usuario y rol explícitos (el trabajador no tiene petición). */
  async trazarEmision(ejecucion: ReporteEjecucion): Promise<void> {
    const tipo = deTipoPrisma(ejecucion.tipo);
    await this.auditoria.registrar({
      entidad: 'reporte',
      // No hay fila de reporte: el id es la posición del tipo (1 operativos … 4 zonas).
      entidadId: TIPOS_REPORTE.indexOf(tipo) + 1,
      accion: AccionAuditoria.EMITIR,
      usuario: ejecucion.usuarioId,
      rol: ejecucion.rol,
      cambios: [
        { campo: 'reporte', valorNuevo: tipo },
        { campo: 'formato', valorNuevo: deFormatoPrisma(ejecucion.formato) },
        { campo: 'filtros', valorNuevo: JSON.stringify(ejecucion.filtros) },
        { campo: 'alcance', valorNuevo: ejecucion.alcanceTexto },
        { campo: 'columnas', valorNuevo: ejecucion.columnas.join(',') },
        { campo: 'ejecucion', valorNuevo: ejecucion.id },
      ],
    });
  }

  /** ¿Los roles dados tienen todavía el permiso del reporte? */
  tienePermiso(
    tipo: TipoReporte,
    roles: readonly RolDepartamental[],
  ): Promise<boolean> {
    return this.generador.tienePermiso(tipo, roles);
  }

  private exigirPermiso(
    tipo: TipoReporte,
    roles: readonly RolDepartamental[],
  ): Promise<void> {
    return this.generador.exigirPermiso(tipo, roles);
  }

  /**
   * Título, plantilla y huella de un pedido. Si ya tiene uno igual listo y no pidió repetir, 409
   * `REPORTE_YA_LISTO`. Una plantilla ajena o quitada: 404 (no se confirma que existe).
   */
  private async identidadDe(
    pedido: Omit<PedidoReporte, 'roles'>,
    validado: {
      periodo: { desde: string; hasta: string };
      columnas: readonly { clave: string }[];
    },
    usuario: UsuarioAutenticado,
    opciones: OpcionesEjecucion,
  ): Promise<{ titulo: string; plantillaId: number | null; huella: string }> {
    const plantilla =
      opciones.plantillaId === undefined
        ? null
        : await this.plantillas.buscarDe(
            opciones.plantillaId,
            usuario.usuarioId,
          );
    if (opciones.plantillaId !== undefined && !plantilla) {
      throw new RecursoNoEncontradoError(
        'No encontramos esa plantilla entre las suyas.',
        { plantillaId: opciones.plantillaId },
      );
    }
    const { filtros } = pedido;
    const huella = huellaDe({
      tipo: pedido.tipo,
      formato: pedido.formato,
      columnas: validado.columnas.map((c) => c.clave),
      desde: validado.periodo.desde,
      hasta: validado.periodo.hasta,
      departamento: filtros.departamento,
      formularioId: filtros.formularioId,
      zonaId: filtros.zonaId,
    });
    if (!opciones.repetir) {
      const igual = await this.repositorio.buscarListaPorHuella(
        usuario.usuarioId,
        huella,
        new Date(),
      );
      if (igual) {
        throw new ReporteYaListoError({
          id: igual.id,
          titulo: igual.titulo,
          formato: deFormatoPrisma(igual.formato),
          solicitadoEn: igual.solicitadoEn.toISOString(),
          caducaEn: igual.caducaEn?.toISOString() ?? null,
        });
      }
    }
    const zona =
      filtros.zonaId !== undefined
        ? await this.generador.nombreDeZona(filtros.zonaId)
        : null;
    return {
      titulo: tituloDeEjecucion({
        tipo: pedido.tipo,
        plantilla: plantilla?.nombre,
        zona,
        departamento: filtros.departamento,
      }),
      plantillaId: plantilla?.id ?? null,
      huella,
    };
  }

  private async exigirCupo(usuarioId: number): Promise<void> {
    const { enCursoMax } = await this.generador.limites();
    if ((await this.repositorio.contarEnCurso(usuarioId)) >= enCursoMax) {
      throw new LimiteEnCursoError(enCursoMax);
    }
  }

  private async suya(
    id: string,
    usuario: UsuarioAutenticado,
  ): Promise<ReporteEjecucion> {
    const ejecucion = await this.repositorio.buscar(id);
    if (
      !ejecucion ||
      ejecucion.usuarioId !== usuario.usuarioId ||
      ejecucion.quitadoEn
    ) {
      throw new RecursoNoEncontradoError(
        'No encontramos ese reporte en su centro de descargas.',
        { id },
      );
    }
    return ejecucion;
  }

  private async archivoDe(
    ejecucion: ReporteEjecucion,
  ): Promise<ArchivoReporte> {
    return {
      nombre: nombreDeEjecucion(ejecucion),
      tipoMime: TIPO_MIME[deFormatoPrisma(ejecucion.formato)],
      contenido: await this.almacen.abrirLectura(ejecucion.ruta as string),
    };
  }
}
