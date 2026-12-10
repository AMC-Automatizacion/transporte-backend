/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Matriz consolidada
 * Archivo: vista-matriz-pdf.ts
 * Responsabilidad: Convertir la matriz en los datos que pinta la plantilla HTML del PDF.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-17
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 * LOS MISMOS DATOS QUE EL EXCEL, NO UNA COPIA (2026-11-17).
 *
 * El PDF se rehízo con las plantillas aprobadas (`src/assets/plantillas/matriz-consolidada.*`)
 * y lee lo que lee el Excel de la matriz:
 *   · los formularios y sus bloques, de `libroDeMatriz` (`exportador-matriz-xlsx.ts`);
 *   · el texto de cada celda, de `filasDelBloque` —conductor y placa dicen «Propios medios»,
 *     «Otra institución», «No se activa», «Sin asignar» o lo asignado; nunca «Pendiente»—;
 *   · qué celdas se combinan, de `columnasCombinadas`;
 *   · los indicadores, de `totalesDelLibro`, la misma cuenta de la hoja Resumen.
 * Así el PDF y el Excel no pueden decir cosas distintas del mismo operativo.
 *
 * Es pura: no lee archivos ni abre el navegador. La prueban `vista-matriz-pdf.spec.ts` y, con
 * Chromium, `exportador-matriz.spec.ts`.
 * ═══════════════════════════════════════════════════════════════════════════════
 */

import { EstadoAprobacion, RolDepartamental } from '@prisma/client';

import { NOMBRE_ROL } from '../../../common/roles/catalogo-roles';
import { marcaDeTiempo } from '../../../common/utilidades/marca-tiempo';
import { filasEnOrden, type BloqueMatriz } from './agrupacion-matriz';
import { libroDeMatriz } from './exportador-matriz-xlsx';
import {
  COLUMNAS_CUADRO,
  columnasCombinadas,
  conMayuscula,
  fechaHoraLarga,
  filasDelBloque,
  totalesDelLibro,
  type FilaLibro,
} from './libro-cuadro-xlsx';
import type {
  MatrizCompuesta,
  SeccionMatriz,
} from './matriz-consolidada.service';
import { detalleEnLinea } from '../../aprobacion/domain/estado-compartido';
import { operativosDelDepartamento } from './aprobacion-por-persona';
import { comoHoraInstitucional } from './reglas-matriz';

/** Quién aprueba y firma el cuadro: el bloque de firma y el pie. */
export interface FirmaMatriz {
  nombre: string;
  cargo: string;
  dependencia: string;
  firmadoEn: Date;
}

/** Una celda de la tabla. `marca` envuelve el texto en un `<span>` con esa clase. */
export interface CeldaPdf {
  texto: string;
  clase?: string;
  marca?: string;
  rowspan?: number;
  /** Observaciones: una caja por nota, con autor y hora debajo. */
  notas?: { texto: string; pie: string }[];
  /** «Sin trámite - memorando - motivo» bajo el identificador (2026-12-10). */
  sub?: string;
}

export interface FilaPdf {
  clase: string;
  celdas: CeldaPdf[];
}

export interface SeccionPdf {
  numero: number;
  nombre: string;
  color: string;
  responsable: string;
  conteo: string;
  filas: FilaPdf[];
  /**
   * Franja y filas en un bloque que no se parte (`tbody.fg`, 2026-11-24): solo si el formulario
   * cabe en una página. Uno más largo, indivisible, se iría entero a la página siguiente y dejaría
   * la anterior en blanco; se parte, y su franja sigue pegada a la primera fila (`break-after`).
   */
  juntas: boolean;
}

/** Filas de tabla que caben de sobra en una página A4 horizontal bajo el encabezado. */
export const FILAS_QUE_CABEN_JUNTAS = 15;

/** Lo que pinta `matriz-consolidada.hbs`. */
export interface VistaMatrizPdf {
  titulo: string;
  cuadro: string;
  fecha: string;
  semana: string;
  insignia: { clase: string; texto: string };
  indicadores: { valor: number; rotulo: string; aviso: boolean }[];
  aprobaciones: { departamento: string; texto: string; borde: string }[];
  secciones: SeccionPdf[];
  sinInformacion: {
    numero: number;
    nombre: string;
    color: string;
    detalle: string;
  }[];
  firma: {
    nombre: string;
    cargo: string;
    dependencia: string;
    fecha: string;
    marcaSello: string;
  } | null;
  /** El texto izquierdo del pie de cada página; a la derecha va «Página X de N». */
  pie: string;
}

/**
 * El destino del enlace que marca el hueco del sello. No se visita nunca: Chromium lo deja como
 * anotación y `exportador-matriz.ts` la busca para saber dónde estampa Auth, y la quita.
 */
export const MARCA_SELLO = 'https://sello.sigoc.invalid/matriz';

/** Los tres departamentos que llenan el cuadro, en el orden de la franja de aprobación. */
const DEPARTAMENTOS: RolDepartamental[] = [
  RolDepartamental.DMIP_OPERATIVOS,
  RolDepartamental.DMIP_INSPECCIONES,
  RolDepartamental.DMIT_INSTRUCTOR,
];

/** Los bordes de la franja de aprobación, por estado. */
const BORDE = {
  neutro: '#c9d0de',
  revision: '#1b77bb',
  devuelto: '#f48a42',
  aprobado: '#1f8f6e',
  pendiente: '#f48a42',
} as const;

const COL = {
  identificador: 0,
  personal: 2,
  telefono: 3,
  conductor: 8,
  placa: 9,
  estado: 10,
  observaciones: 11,
} as const;

/** Un color de la base solo entra al CSS si es un hexadecimal de 6 dígitos. */
function colorSeguro(color: string): string {
  return /^#[0-9a-f]{6}$/i.test(color) ? color : '#d9d9d9';
}

/** «13/11 15H15», en Quito: la hora de una nota, como la plantilla. */
function fechaDeNota(iso: string): string {
  if (!iso) return '';
  const m = marcaDeTiempo(new Date(iso));
  return `${m.slice(8, 10)}/${m.slice(5, 7)} ${m.slice(11, 13)}H${m.slice(14, 16)}`;
}

/** «1 operativo» / «2 operativos». */
const operativos = (cantidad: number): string =>
  cantidad === 1 ? '1 operativo' : `${cantidad} operativos`;

/** Las observaciones del bloque: las notas de su primera fila, como el Excel. */
function celdaDeObservaciones(bloque: BloqueMatriz<FilaLibro>): CeldaPdf {
  const primera = filasEnOrden(bloque)[0];
  // APROBACIÓN POR PERSONA (2026-11-19): el operativo compartido dice primero su estado, con el
  // detalle por departamento debajo, en la misma caja que las notas.
  const compartida = primera.aprobacionCompartida;
  const aprobacion = compartida
    ? [
        {
          texto: `${compartida.estado === 'TODOS' ? '✓' : compartida.estado === 'PARCIAL' ? '◐' : '!'} ${compartida.texto}`,
          pie: detalleEnLinea(compartida),
        },
      ]
    : [];
  const notas =
    primera.notas.length > 0
      ? primera.notas.map((nota) => ({
          texto: nota.texto,
          pie: [nota.autor, fechaDeNota(nota.fecha)]
            .filter(Boolean)
            .join(' · '),
        }))
      : primera.observaciones.map((texto) => ({ texto, pie: '' }));
  if (aprobacion.length + notas.length === 0) {
    return { texto: '—', marca: 'na' };
  }
  return { texto: '', notas: [...aprobacion, ...notas] };
}

/** Una celda con su texto y su aspecto: el de la plantilla para cada caso. */
function celda(columna: number, texto: string, alertada: boolean): CeldaPdf {
  if (columna === COL.identificador) return { texto, clase: 'mono' };
  if (alertada) return { texto, clase: 'al' };
  if (columna === COL.telefono && texto === 'Sin teléfono') {
    return { texto, marca: 'sint' };
  }
  if (columna === COL.estado && texto === 'Pendiente') {
    return { texto, marca: 'est' };
  }
  // Asignado en verde (2026-11-24, plan de columnas D1 = opción A); Propios medios y Otra
  // institución quedan en texto neutro: no hay nada que la DAF tenga que resolver.
  if (columna === COL.estado && texto === 'Asignado') {
    return { texto, marca: 'est ok' };
  }
  if (texto === '—' || texto === '') return { texto: '—', marca: 'na' };
  return { texto };
}

/**
 * Las filas HTML de un bloque: una por persona, como la hoja del Excel. Lo que dice lo mismo en
 * todas (`columnasCombinadas`) va UNA vez, con `rowspan`.
 */
export function filasPdfDelBloque(bloque: BloqueMatriz<FilaLibro>): FilaPdf[] {
  const filas = filasDelBloque(bloque);
  const combinadas = new Set(columnasCombinadas(filas));
  const observaciones = celdaDeObservaciones(bloque);
  const total = filas.length;

  return filas.map((fila, indice) => {
    const celdas: CeldaPdf[] = [];
    COLUMNAS_CUADRO.forEach((_, columna) => {
      const combinada = combinadas.has(columna);
      if (combinada && indice > 0) return;
      const base =
        columna === COL.observaciones
          ? { ...observaciones }
          : columna === COL.identificador && fila.sinTramite
            ? {
                ...celda(columna, fila.celdas[columna], false),
                sub: fila.sinTramite,
              }
            : celda(columna, fila.celdas[columna], fila.alertas.has(columna));
      celdas.push(combinada && total > 1 ? { ...base, rowspan: total } : base);
    });
    const clase = [
      'op',
      indice === 0 ? 'first' : '',
      indice === total - 1 ? 'last' : '',
    ]
      .filter(Boolean)
      .join(' ');
    return { clase, celdas };
  });
}

/** El texto de la ventana de un formulario vacío. */
function detalleDeVentana(seccion: SeccionMatriz): string {
  const ventana = seccion.ventana;
  const partes = [seccion.responsable];
  if (ventana?.horaCierre) {
    const hora = comoHoraInstitucional(ventana.horaCierre);
    partes.push(
      ventana.activa && ventana.abierta
        ? `ventana abierta hasta ${hora}`
        : `cierre ${hora}`,
    );
  }
  return partes.join(' · ');
}

/**
 * La franja de aprobación de un departamento:
 *   · sin operativos en la matriz → «Sin información registrada»;
 *   · sujeto al flujo → su estado (Borrador, En revisión, Devuelto, «✓ Aprobado por … · HH:MM»);
 *   · con operativos y sin Aprobador → pendiente: el cuadro no se firma así (2026-11-17).
 */
function franjaDe(
  matriz: MatrizCompuesta,
  departamento: RolDepartamental,
): { departamento: string; texto: string; borde: string } {
  const nombre = NOMBRE_ROL[departamento];
  // Por persona desde el 2026-11-19: cuenta el departamento que solo aporta en un compartido.
  const tieneOperativos =
    operativosDelDepartamento(matriz.secciones, departamento) > 0;
  if (!tieneOperativos) {
    return {
      departamento: nombre,
      texto: 'Sin información registrada',
      borde: BORDE.neutro,
    };
  }

  const aprobacion = matriz.aprobaciones.find(
    (fila) => fila.departamento === departamento,
  );
  if (!aprobacion) {
    return {
      departamento: nombre,
      texto: 'Pendiente de aprobación · sin Aprobador asignado',
      borde: BORDE.pendiente,
    };
  }

  switch (aprobacion.estado) {
    case EstadoAprobacion.APROBADO: {
      const hora = aprobacion.aprobadoEn
        ? ` · ${marcaDeTiempo(new Date(aprobacion.aprobadoEn)).slice(11, 16)}`
        : '';
      return {
        departamento: nombre,
        texto: `✓ Aprobado por ${aprobacion.aprobadoPor ?? 'el Aprobador'}${hora}`,
        borde: BORDE.aprobado,
      };
    }
    case EstadoAprobacion.EN_REVISION:
      return {
        departamento: nombre,
        texto: 'En revisión',
        borde: BORDE.revision,
      };
    case EstadoAprobacion.DEVUELTO:
      return {
        departamento: nombre,
        texto: 'Devuelto con observaciones',
        borde: BORDE.devuelto,
      };
    default:
      return {
        departamento: nombre,
        texto: 'Borrador · aún no enviada a aprobación',
        borde: BORDE.neutro,
      };
  }
}

/** La vista completa del PDF. Con `firma`, el documento aprobado y firmado; sin ella, el borrador. */
export function vistaMatrizPdf(
  matriz: MatrizCompuesta,
  firma: FirmaMatriz | null,
): VistaMatrizPdf {
  const { cuadro } = matriz;
  const libro = libroDeMatriz(matriz, { nombre: '', rol: '' }, new Date());
  const [total, personas, sinTelefono, conAlerta, pendientes] =
    totalesDelLibro(libro);
  const vacias = matriz.secciones.filter(
    (seccion) => seccion.bloques.length === 0,
  );

  const secciones: SeccionPdf[] = libro.secciones
    .filter((seccion) => seccion.bloques.length > 0)
    .map((seccion) => ({
      numero: seccion.numero,
      nombre: seccion.nombre,
      color: colorSeguro(seccion.colorFondo),
      responsable: seccion.responsable,
      conteo: operativos(seccion.bloques.length),
      filas: seccion.bloques.flatMap(filasPdfDelBloque),
    }))
    .map((seccion) => ({
      ...seccion,
      juntas: seccion.filas.length <= FILAS_QUE_CABEN_JUNTAS,
    }));

  const fechaFirma = firma ? fechaHoraLarga(firma.firmadoEn) : '';

  return {
    titulo: `Matriz Consolidada ${cuadro.ordenTrabajo}`,
    cuadro: cuadro.ordenTrabajo,
    fecha: conMayuscula(matriz.fechaNatural),
    semana: `${cuadro.nroSemana} de ${cuadro.anioSemana}`,
    insignia: firma
      ? { clase: 'b-ok', texto: '✓ APROBADO Y FIRMADO' }
      : { clase: 'bdr', texto: 'BORRADOR · SIN FIRMA' },
    indicadores: [
      { valor: total, rotulo: 'operativos', aviso: false },
      { valor: personas, rotulo: 'personas', aviso: false },
      {
        valor: conAlerta,
        rotulo: 'con alerta logística',
        aviso: conAlerta > 0,
      },
      { valor: sinTelefono, rotulo: 'sin teléfono', aviso: false },
      {
        valor: pendientes,
        rotulo: 'pendientes de validar',
        aviso: pendientes > 0,
      },
      {
        valor: vacias.length,
        rotulo: 'formularios sin información',
        aviso: false,
      },
    ],
    aprobaciones: DEPARTAMENTOS.map((departamento) =>
      franjaDe(matriz, departamento),
    ),
    secciones,
    sinInformacion: vacias.map((seccion) => ({
      numero: seccion.formulario.numero,
      nombre: seccion.formulario.nombre,
      color: colorSeguro(seccion.formulario.colorFondo),
      detalle: detalleDeVentana(seccion),
    })),
    firma: firma
      ? {
          nombre: firma.nombre,
          cargo: firma.cargo,
          dependencia: firma.dependencia.toUpperCase(),
          fecha: fechaFirma,
          marcaSello: MARCA_SELLO,
        }
      : null,
    pie: firma
      ? `SIGOC · Matriz Consolidada ${cuadro.ordenTrabajo} · Firmado electrónicamente el ${fechaFirma}`
      : `SIGOC · Matriz Consolidada ${cuadro.ordenTrabajo} · Borrador sin firma`,
  };
}
