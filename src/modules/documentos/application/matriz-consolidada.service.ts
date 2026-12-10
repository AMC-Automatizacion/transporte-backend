/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Matriz consolidada
 * Archivo: matriz-consolidada.service.ts
 * Responsabilidad: Componer la matriz del día y entregarla exportada.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-08-06
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 * ES EL ENTREGABLE QUE ORIGINÓ EL ENCARGO, Y TAMBIÉN EL QUE MÁS SE RESTRINGE.
 *
 * El cuadro completo circulaba por WhatsApp y los intervenidos se anticipaban al
 * operativo. PER-02 y RN-48: **la matriz no se sirve a perfiles departamentales**. Cada
 * uno ve lo suyo en P-02; la vista consolidada es de la Dirección.
 *
 * Por eso el control de rol está en la ruta —`@Roles(DIRECTOR)`— y no hay ningún filtro
 * «por si acaso» dentro del servicio: quien llega aquí ya pasó por la guarda, y duplicar
 * la comprobación con otro criterio sería crear una segunda verdad sobre quién puede ver
 * el cuadro entero.
 * ═══════════════════════════════════════════════════════════════════════════════
 *
 * TRES CONSULTAS PARA TODA LA MATRIZ (caso 7 del plan): el cuadro, los formularios y los
 * operativos con sus relaciones. El resto —agrupar, contar alertas, decidir la fila de
 * evidencia— ocurre en memoria sobre lo ya traído.
 *
 * Las ventanas se consultan aparte, desde la caché de M-08, y solo para los formularios
 * que resultaron vacíos.
 */

import { Injectable } from '@nestjs/common';
import { EstadoCuadro, type CuadroDiario } from '@prisma/client';

import { ValidacionError } from '../../../common/errors/errores-dominio';
import { LoggerService } from '../../../common/logger/logger.service';
import { VentanaJornadaService } from '../../../common/auth/application/ventana-jornada.service';
import { CapacidadFlotaService } from '../../transporte/application/capacidad-flota.service';
import { CuadroDiarioService } from '../../cuadro-diario/application/cuadro-diario.service';
import {
  MatrizRepository,
  type FormularioDeMatriz,
  type OperativoDeMatriz,
} from '../infrastructure/matriz.repository';
import {
  bloquesDeFilas,
  tieneAlertaLogistica,
  type BloqueMatriz,
} from './agrupacion-matriz';
import {
  AprobacionJornadaService,
  type EstadoDepartamento,
} from '../../aprobacion/application/aprobacion-jornada.service';
import { contextoDe } from '../../aprobacion/domain/estado-compartido';
import { descifrarArchivo } from '../../../common/cifrado/cifrado-archivos';
import { exportarMatriz } from './exportador-matriz-pdf';
import { sinAlertasDaf } from '../domain/alertas-daf';
import { exportarMatrizXlsx } from './exportador-matriz-xlsx';
import { aFilaMatriz, type FilaMatriz } from './filas-matriz';
import type { QuienExporta } from './libro-cuadro-xlsx';
import {
  componerEvidencia,
  correspondeEvidencia,
  enLenguajeNatural,
  nombreDeDireccion,
  type FilaEvidencia,
} from './reglas-matriz';
import { aprobacionDeSeccion } from './aprobacion-por-persona';

/** Los formatos en que se descarga la matriz: el PDF para firmar, el Excel para trabajar (2026-11-11). */
export type FormatoMatriz = 'pdf' | 'xlsx';

const TIPO_DE_FORMATO: Record<FormatoMatriz, string> = {
  pdf: 'application/pdf',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
};

/** Una sección de la matriz: un formulario con sus filas o su evidencia. */
export interface SeccionMatriz {
  formulario: FormularioDeMatriz;
  responsable: string;
  operativos: OperativoDeMatriz[];
  /** Una fila por operativo, como la pinta P-04 (2026-11-12). */
  filas: FilaMatriz[];
  /** Los operativos tal como se leen: la patrulla, el registro por zonas y las copias del 8 son UNO. */
  bloques: BloqueMatriz[];
  /** RN-53. Presente solo si el formulario quedó vacío y su ventana venció. */
  evidencia: FilaEvidencia | null;
  /**
   * La ventana de carga del dueño, solo en un formulario VACÍO (2026-11-17): el PDF dice «ventana
   * abierta hasta HH:MM» o «cierre HH:MM». `null` si el formulario tiene operativos.
   */
  ventana: VentanaDeSeccion | null;
}

/** La ventana de carga de un formulario vacío, como la lee el PDF. */
export interface VentanaDeSeccion {
  /** `false`: la ventana no está activa (sin restricción horaria, M-08). */
  activa: boolean;
  abierta: boolean;
  horaCierre: string | null;
}

/** La matriz completa, tal como la pinta P-04 y la imprime el PDF. */
export interface MatrizCompuesta {
  cuadro: CuadroDiario;
  fechaNatural: string;
  secciones: SeccionMatriz[];
  /** Todas las áreas aprobaron su parte: recién entonces la DAF asigna (2026-12-09). */
  jornadaAprobada: boolean;
  totales: {
    operativos: number;
    /** Operativos (bloques) con conductor o placa pendientes: la «alerta logística» (2026-11-12). */
    alertas: number;
    formulariosSinCarga: number;
  };
  /** Indicador de flota de M-18. Puede faltar si la DAF no declaró. */
  flota: {
    declarados: number;
    requeridos: number;
    hayAdvertencia: boolean;
  } | null;
  /**
   * La aprobación de cada departamento sujeto al flujo (2026-11-12): la franja de cada formulario
   * dice la de su dueño, y «Cerrar cuadro» avisa las que faltan.
   */
  aprobaciones: EstadoDepartamento[];
}

@Injectable()
export class MatrizConsolidadaService {
  constructor(
    private readonly repositorio: MatrizRepository,
    private readonly cuadros: CuadroDiarioService,
    private readonly ventanaJornada: VentanaJornadaService,
    private readonly capacidad: CapacidadFlotaService,
    private readonly logger: LoggerService,
    private readonly aprobaciones: AprobacionJornadaService,
  ) {}

  /**
   * Compone la matriz de la jornada.
   *
   * Exige que el cuadro exista: la matriz **de un día que nadie abrió** no es una matriz
   * vacía, es una fecha equivocada, y confundirlas ocultaría el error.
   */
  async componer(fecha: Date): Promise<MatrizCompuesta> {
    const inicio = Date.now();
    const cuadro = await this.cuadros.obtenerPorFecha(fecha);

    const [formularios, guardados, flota, aprobaciones, jornadaAprobada] =
      await Promise.all([
        this.repositorio.listarFormularios(),
        this.repositorio.listarOperativos(fecha),
        this.capacidad.verificarDemanda(fecha),
        this.aprobaciones.estadosDelCuadro(fecha),
        this.aprobaciones.jornadaAprobada(fecha),
      ]);
    // Sin la jornada aprobada por todas las áreas, la DAF no tiene nada pendiente (2026-12-09).
    const operativos = sinAlertasDaf(guardados, jornadaAprobada);

    const porFormulario = agruparPorFormulario(operativos);
    const secciones: SeccionMatriz[] = [];
    // Quién tiene Aprobador y el estado de cada jornada: el estado de cada registro (2026-11-19).
    const contexto = contextoDe(aprobaciones);

    for (const formulario of formularios) {
      const suyos = porFormulario.get(formulario.id) ?? [];
      const aprobacion = aprobacionDeSeccion(suyos, formulario.roles, contexto);
      const filas = suyos.map((operativo) =>
        aFilaMatriz(operativo, formulario, aprobacion),
      );

      const ventana =
        suyos.length > 0
          ? null
          : await this.ventanaDe(formulario, fecha.toISOString().slice(0, 10));
      secciones.push({
        formulario,
        responsable: this.responsableDe(formulario),
        operativos: suyos,
        filas,
        bloques: bloquesDeFilas(filas, formulario.numero),
        evidencia: this.evidenciaDe(formulario, ventana),
        ventana,
      });
    }

    const matriz: MatrizCompuesta = {
      cuadro,
      fechaNatural: enLenguajeNatural(cuadro.fecha),
      secciones,
      totales: contarTotales(secciones),
      jornadaAprobada,
      flota: flota.veredicto
        ? {
            declarados: flota.veredicto.vehiculos.declarados,
            requeridos: flota.veredicto.vehiculos.requeridos,
            hayAdvertencia: flota.veredicto.hayAdvertencia,
          }
        : null,
      aprobaciones,
    };

    // Caso 9 del plan: la matriz de un día completo se compone en menos de tres
    // segundos. Se registra el tiempo real para que la regresión se note en el registro
    // antes de que alguien la reporte.
    this.logger.log('Matriz consolidada compuesta', {
      fecha: comoFecha(fecha),
      operativos: matriz.totales.operativos,
      formulariosSinCarga: matriz.totales.formulariosSinCarga,
      duracionMs: Date.now() - inicio,
    });

    return matriz;
  }

  /**
   * RN-47. El documento formal de la jornada.
   *
   * Horizontal, con los banners de color de cada formulario y el bloque de firmas. **Sin
   * ningún control de interfaz**: no es una captura de la pantalla, es el documento que
   * se archiva y se firma.
   *
   * En `xlsx` (2026-11-12) es el libro de tres hojas —Resumen, Matriz y Datos— de
   * `exportador-matriz-xlsx.ts`, con el filtro de formulario de la pantalla (`formulario`, por
   * código; sin él, todos). El PDF no se filtra: es el documento que se archiva y se firma.
   */
  async exportar(
    fecha: Date,
    formato: FormatoMatriz = 'pdf',
    opciones: {
      formulario?: string;
      quien?: QuienExporta;
    } = {},
  ): Promise<{ contenido: Buffer; nombre: string; tipo: string }> {
    /*
      EL PDF DE UN CUADRO APROBADO Y FIRMADO ES EL GUARDADO (2026-11-14), byte a byte: regenerarlo
      daría otro documento —sin la firma, o con otra fecha— y el hash dejaría de coincidir. Sin
      firma vigente sale la vista previa con la marca «BORRADOR · SIN FIRMA».
    */
    if (formato === 'pdf') {
      const firma = await this.cuadros.firmaVigente(fecha);
      if (firma) {
        const firmado = descifrarArchivo(Buffer.from(firma.pdfCifrado));
        this.logger.log('Matriz consolidada firmada descargada', {
          fecha: comoFecha(fecha),
          sha256: firma.sha256,
          bytes: firmado.byteLength,
        });
        return {
          contenido: firmado,
          nombre: `matriz-${comoFecha(fecha)}-firmada.pdf`,
          tipo: TIPO_DE_FORMATO.pdf,
        };
      }
    }

    // Entera: solo la Dirección la exporta (MatrizAccesoGuard, 2026-11-13).
    const matriz = await this.componer(fecha);
    const contenido =
      formato === 'xlsx'
        ? await exportarMatrizXlsx(
            soloFormulario(matriz, opciones.formulario),
            opciones.quien ?? { nombre: 'Sin identificar', rol: '' },
          )
        : await exportarMatriz(matriz);

    this.logger.log('Matriz consolidada exportada', {
      fecha: comoFecha(fecha),
      ordenTrabajo: matriz.cuadro.ordenTrabajo,
      formato,
      formulario: opciones.formulario ?? null,
      bytes: contenido.byteLength,
    });

    return {
      contenido,
      nombre:
        formato === 'xlsx'
          ? `Matriz_Consolidada_${matriz.cuadro.ordenTrabajo}.xlsx`
          : `matriz-${comoFecha(fecha)}.pdf`,
      tipo: TIPO_DE_FORMATO[formato],
    };
  }

  // ─────────────────────────── Apoyo ───────────────────────────

  /**
   * RN-53. Decide si al formulario vacío le corresponde fila de evidencia.
   *
   * Se pregunta a M-08 **solo por los formularios vacíos**: consultar la ventana de los
   * nueve cuando ocho tienen carga sería trabajo que nadie mira.
   */
  private evidenciaDe(
    formulario: FormularioDeMatriz,
    ventana: VentanaDeSeccion | null,
  ): FilaEvidencia | null {
    if (!ventana) return null;

    const estado = {
      activo: ventana.activa,
      abierta: ventana.abierta,
      horaCierre: ventana.horaCierre,
    };
    if (!correspondeEvidencia(false, estado)) return null;

    return componerEvidencia(this.responsableDe(formulario), estado);
  }

  /**
   * El registro de ESA jornada para el dueño de un formulario vacío (RN-56 por jornada,
   * 2026-12-01). Sirve a la evidencia y al PDF.
   */
  private async ventanaDe(
    formulario: FormularioDeMatriz,
    fecha: string,
  ): Promise<VentanaDeSeccion> {
    const estado = await this.ventanaJornada.estado(formulario.rolDueno, fecha);
    return {
      activa: estado.horaCierre !== null,
      abierta: estado.abierta,
      horaCierre: estado.horaCierre,
    };
  }

  /**
   * Quién responde por esta sección. La cabecera de FASE5 los nombra.
   *
   * DESDE EL 2026-08-25 PUEDEN SER VARIOS, y no solo «el dueño más el invitado»: la
   * patrulla ECU la registran dos departamentos. Se enumeran los que **escriben** y a
   * continuación los que **aportan personal**, que es el orden en que responden por lo
   * que hay en la sección.
   *
   * El responsable declarado va primero aunque el orden alfabético diga otra cosa: es el
   * departamento al que la Dirección le reclama la sección entera.
   */
  private responsableDe(formulario: FormularioDeMatriz): string {
    const escriben = formulario.roles
      .filter((fila) => fila.acceso === 'ESCRITURA')
      .map((fila) => fila.rol)
      .sort((uno, otro) =>
        uno === formulario.rolDueno ? -1 : otro === formulario.rolDueno ? 1 : 0,
      );

    const aportan = formulario.roles
      .filter((fila) => fila.acceso === 'APORTA')
      .map((fila) => fila.rol);

    return [...escriben, ...aportan].map(nombreDeDireccion).join(' + ');
  }
}

/** Agrupa en memoria lo que ya se trajo: sin una consulta por formulario. */
function agruparPorFormulario(
  operativos: OperativoDeMatriz[],
): Map<number, OperativoDeMatriz[]> {
  const porFormulario = new Map<number, OperativoDeMatriz[]>();

  for (const operativo of operativos) {
    const suyos = porFormulario.get(operativo.formularioId) ?? [];
    suyos.push(operativo);
    porFormulario.set(operativo.formularioId, suyos);
  }

  return porFormulario;
}

/**
 * La matriz con una sola sección, la del filtro de la pantalla. Sin código, entera. Los totales
 * se recalculan sobre lo que queda, para que el Excel filtrado no cuente lo que no muestra.
 */
function soloFormulario(
  matriz: MatrizCompuesta,
  codigo: string | undefined,
): MatrizCompuesta {
  if (!codigo) return matriz;

  const secciones = matriz.secciones.filter(
    (seccion) => seccion.formulario.codigo === codigo,
  );
  if (secciones.length === 0) {
    throw new ValidacionError(
      `El formulario «${codigo}» no está en la matriz.`,
      { formulario: codigo },
    );
  }

  return {
    ...matriz,
    secciones,
    totales: contarTotales(secciones),
  };
}

/**
 * Los totales de la cabecera de P-04, con el criterio del Excel (2026-11-12): un bloque agrupado
 * (patrulla, registro por zonas, copias del 8) es UN operativo, y la alerta es la logística
 * —conductor o placa pendientes— contada por operativo, no por celda.
 */
function contarTotales(secciones: SeccionMatriz[]): MatrizCompuesta['totales'] {
  return {
    operativos: secciones.reduce((suma, s) => suma + s.bloques.length, 0),
    alertas: secciones.reduce(
      (suma, s) => suma + s.bloques.filter(tieneAlertaLogistica).length,
      0,
    ),
    formulariosSinCarga: secciones.filter((s) => s.evidencia !== null).length,
  };
}

function comoFecha(fecha: Date): string {
  return fecha.toISOString().slice(0, 10);
}

/** Estados en los que el cuadro todavía admite cambios. Lo usa el pie del documento. */
export function admiteCambios(estado: EstadoCuadro): boolean {
  return estado !== EstadoCuadro.CERRADO;
}
