/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Matriz consolidada
 * Archivo: exportador-matriz.ts
 * Responsabilidad: Imprimir la matriz como documento institucional.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-08-06
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 * HORIZONTAL, CON BANNERS Y FIRMAS, SIN NINGÚN CONTROL DE INTERFAZ.
 *
 * Es el caso 8 del plan, y no es una preferencia estética: el documento **se archiva y se
 * firma**. Una captura de la pantalla llevaría botones de exportar y de editar, columnas
 * de acciones y filtros, que en un papel firmado no significan nada.
 *
 * Por eso el PDF se compone desde los datos y no desde la vista: aquí no existe la
 * columna «ACCIONES» de FASE5 §4.3 porque no hay de dónde sacarla.
 * ═══════════════════════════════════════════════════════════════════════════════
 *
 * SE USA `pdfkit`, QUE YA ESTABA INSTALADO. La guía lo lista entre las dependencias
 * presentes (§4.1) junto con `pdf-lib` y `pdfmake`, así que no se agrega ninguna. Entre
 * las tres se eligió `pdfkit` porque **trae sus propias fuentes**: `pdfmake` exige
 * registrar archivos `.ttf` que habría que empaquetar en la imagen del contenedor, y un
 * documento que falla en producción por una fuente ausente es peor que uno más sobrio.
 *
 * SIN LOGOTIPO. El plan pide «logotipo institucional» y aquí solo hay uno de mentira.
 *
 * **Corrección del 2026-08-06 (M-30).** Este comentario decía que el archivo «no existe
 * en este repositorio». Existe: `src/assets/LogoAmc.jpeg`, desde la línea base. Lo que no
 * existe es el logotipo: son **70 bytes, un PNG transparente de 1×1 con extensión
 * `.jpeg`**. El logotipo real vive en el frontend y pesa 98 kB.
 *
 * El efecto práctico no cambia —se imprime la identificación institucional en texto—,
 * pero la razón sí, y es peor de lo que parecía: hay un archivo con el nombre correcto y
 * la ruta correcta que **no es lo que aparenta**. Usarlo sin mirarlo produciría un píxel
 * invisible donde va el membrete de un documento oficial. Ver PV-30.
 */

import PDFDocument from 'pdfkit';

import type {
  MatrizCompuesta,
  SeccionMatriz,
} from './matriz-consolidada.service';
import type { OperativoDeMatriz } from '../infrastructure/matriz.repository';
import { comoHoraInstitucional } from './reglas-matriz';

/** A4 apaisado, en puntos. */
const MARGEN = 28;
const ANCHO_UTIL = 842 - MARGEN * 2;

/** Las diez columnas de FASE5 §4.3, sin la de acciones. */
const COLUMNAS: { titulo: string; ancho: number }[] = [
  { titulo: 'IDENTIFICADOR', ancho: 108 },
  { titulo: 'HORARIO', ancho: 74 },
  { titulo: 'PERSONAL', ancho: 116 },
  { titulo: 'ZONAL', ancho: 78 },
  { titulo: 'PUNTO', ancho: 96 },
  { titulo: 'TIPO', ancho: 78 },
  { titulo: 'INST.', ancho: 54 },
  { titulo: 'CONDUCTOR', ancho: 90 },
  { titulo: 'PLACA', ancho: 52 },
  { titulo: 'OBSERVACIONES', ancho: 40 },
];

const ALTO_FILA = 16;
const ALTO_BANNER = 20;

/** Compone el documento y lo devuelve completo, listo para responder. */
export async function exportarMatriz(matriz: MatrizCompuesta): Promise<Buffer> {
  const documento = new PDFDocument({
    size: 'A4',
    layout: 'landscape',
    margin: MARGEN,
    info: {
      Title: `Matriz Consolidada ${matriz.cuadro.ordenTrabajo}`,
      Author: 'Agencia Metropolitana de Control',
      Subject: `Cuadro de Colores Operativo · ${matriz.fechaNatural}`,
    },
  });

  const partes: Buffer[] = [];
  documento.on('data', (parte: Buffer) => partes.push(parte));

  const terminado = new Promise<Buffer>((resolver) => {
    documento.on('end', () => resolver(Buffer.concat(partes)));
  });

  imprimirCabecera(documento, matriz);

  for (const seccion of matriz.secciones) {
    imprimirSeccion(documento, seccion);
  }

  imprimirFirmas(documento);

  documento.end();
  return terminado;
}

// ─────────────────────────── Cabecera ───────────────────────────

function imprimirCabecera(
  documento: PDFKit.PDFDocument,
  matriz: MatrizCompuesta,
): void {
  documento
    .font('Helvetica-Bold')
    .fontSize(13)
    .fillColor('#000000')
    .text('AGENCIA METROPOLITANA DE CONTROL', MARGEN, MARGEN);

  documento
    .font('Helvetica')
    .fontSize(10)
    .text('Dirección Nacional de Planificación · Matriz Consolidada del Día');

  documento
    .font('Helvetica-Bold')
    .fontSize(9)
    .text(
      `${matriz.cuadro.ordenTrabajo} · ${matriz.fechaNatural} · Semana ${matriz.cuadro.nroSemana} de ${matriz.cuadro.anioSemana} · ${matriz.cuadro.estado}`,
    );

  const resumen = [
    `${matriz.totales.operativos} operativos`,
    `${matriz.totales.alertas} alertas`,
    matriz.flota
      ? `flota ${matriz.flota.requeridos}/${matriz.flota.declarados}${matriz.flota.hayAdvertencia ? ' (excedida)' : ''}`
      : 'flota sin declarar',
  ];

  if (matriz.totales.formulariosSinCarga > 0) {
    resumen.push(
      `${matriz.totales.formulariosSinCarga} formularios sin información`,
    );
  }

  documento
    .font('Helvetica')
    .fontSize(8)
    .fillColor('#444444')
    .text(resumen.join('  ·  '));

  documento.moveDown(0.5);
}

// ─────────────────────────── Secciones ───────────────────────────

function imprimirSeccion(
  documento: PDFKit.PDFDocument,
  seccion: SeccionMatriz,
): void {
  const filas = seccion.operativos.length;
  const alto = ALTO_BANNER + ALTO_FILA * (filas === 0 ? 2 : filas + 1);

  exigirEspacio(documento, alto);
  imprimirBanner(documento, seccion);

  if (seccion.operativos.length === 0) {
    imprimirVacio(documento, seccion);
    return;
  }

  imprimirEncabezadoDeTabla(documento);

  // Vienen ya ordenados: lo planificado primero, los adicionales detrás. Ver
  // `MatrizRepository.listarOperativos`.
  let bandaImpresa = false;

  for (const operativo of seccion.operativos) {
    exigirEspacio(documento, ALTO_FILA * 2);

    // La banda se imprime UNA vez, justo antes del primer adicional de la sección.
    if (operativo.origenId !== null && !bandaImpresa) {
      imprimirBandaDeAdicionales(documento);
      bandaImpresa = true;
    }

    imprimirFila(documento, operativo);
  }

  documento.moveDown(0.4);
}

/**
 * ═══════════════════════════════════════════════════════════════════════════════
 * LA FRANJA QUE SEPARA LO PLANIFICADO DE LO DISPUESTO POR URGENCIA. 2026-08-20.
 *
 * Desde que la Dirección puede sumar un adicional a un cuadro ya cerrado, **existen dos
 * versiones del mismo documento firmado**. Quien compare la matriz de las 16H00 con la de
 * las 18H00 tiene que ver qué se añadió, y no deducirlo de que un identificador empiece
 * por `OCAPMO` en vez de por `OCPMO`.
 *
 * SE RESUELVE CON UNA FRANJA Y NO EN LA COLUMNA DEL IDENTIFICADOR, porque no cabe: son
 * 108 puntos, y `OCAPMO-001-21-AGO-2026` ya ocupa tres cuartas partes. La de
 * observaciones son 40. Ensanchar una columna estrecharía otra, y las once columnas y sus
 * anchos son el diseño aprobado en FASE5 §4.3.
 *
 * La franja no altera ninguna columna: ocupa una fila propia, entre las dos series.
 * ═══════════════════════════════════════════════════════════════════════════════
 */
function imprimirBandaDeAdicionales(documento: PDFKit.PDFDocument): void {
  const y = documento.y;

  documento.rect(MARGEN, y, ANCHO_UTIL, ALTO_FILA).fill('#E8E8E8');

  documento
    .font('Helvetica-Bold')
    .fontSize(6.5)
    .fillColor('#000000')
    .text(
      'OPERATIVOS ADICIONALES · dispuestos por urgencia, fuera de la planificación de la jornada',
      MARGEN + 4,
      y + 5,
      { width: ANCHO_UTIL - 8, lineBreak: false },
    );

  documento.y = y + ALTO_FILA;
}

/** El banner lleva **el color del formulario**, que viene de la base (RN-21). */
function imprimirBanner(
  documento: PDFKit.PDFDocument,
  seccion: SeccionMatriz,
): void {
  const y = documento.y;

  documento
    .rect(MARGEN, y, ANCHO_UTIL, ALTO_BANNER)
    .fill(seccion.formulario.colorFondo);

  documento
    .font('Helvetica-Bold')
    .fontSize(8.5)
    .fillColor(contrasteSobre(seccion.formulario.colorFondo))
    .text(
      `${seccion.formulario.numero}. ${seccion.formulario.nombre}`,
      MARGEN + 6,
      y + 6,
      { width: ANCHO_UTIL - 260, lineBreak: false },
    );

  documento
    .font('Helvetica')
    .fontSize(7.5)
    .text(
      `${seccion.responsable} · ${seccion.operativos.length} ${seccion.operativos.length === 1 ? 'operativo' : 'operativos'}`,
      MARGEN + ANCHO_UTIL - 254,
      y + 7,
      { width: 248, align: 'right', lineBreak: false },
    );

  documento.fillColor('#000000');
  documento.y = y + ALTO_BANNER;
}

/** RN-53 y RN-54, o el simple «sin operativos» cuando la ventana sigue abierta. */
function imprimirVacio(
  documento: PDFKit.PDFDocument,
  seccion: SeccionMatriz,
): void {
  const y = documento.y;

  documento.rect(MARGEN, y, ANCHO_UTIL, ALTO_FILA * 2).fill('#f7f7f7');

  if (seccion.evidencia) {
    documento
      .font('Helvetica-Bold')
      .fontSize(8)
      .fillColor('#8a6d3b')
      .text(seccion.evidencia.leyenda, MARGEN + 8, y + 5);

    documento
      .font('Helvetica')
      .fontSize(7.5)
      .text(
        `Responsable: ${seccion.evidencia.responsable}${
          seccion.evidencia.horaCierre
            ? ` · cierre ${seccion.evidencia.horaCierre}`
            : ''
        }`,
        MARGEN + 8,
        y + 17,
      );
  } else {
    documento
      .font('Helvetica-Oblique')
      .fontSize(8)
      .fillColor('#666666')
      .text(
        'Sin operativos registrados. La ventana de carga sigue abierta.',
        MARGEN + 8,
        y + 11,
      );
  }

  documento.fillColor('#000000');
  documento.y = y + ALTO_FILA * 2 + 6;
}

function imprimirEncabezadoDeTabla(documento: PDFKit.PDFDocument): void {
  const y = documento.y;
  let x = MARGEN;

  documento.rect(MARGEN, y, ANCHO_UTIL, ALTO_FILA).fill('#e9e9e9');
  documento.font('Helvetica-Bold').fontSize(6.5).fillColor('#000000');

  for (const columna of COLUMNAS) {
    documento.text(columna.titulo, x + 3, y + 5, {
      width: columna.ancho - 6,
      lineBreak: false,
    });
    x += columna.ancho;
  }

  documento.y = y + ALTO_FILA;
}

function imprimirFila(
  documento: PDFKit.PDFDocument,
  operativo: OperativoDeMatriz,
): void {
  const y = documento.y;
  let x = MARGEN;

  const celdas = [
    operativo.identificador,
    `${comoHoraInstitucional(operativo.horaInicio)}–${comoHoraInstitucional(operativo.horaFin)}`,
    personalDe(operativo),
    operativo.zonales.map((fila) => fila.zonal.nombre).join(', ') || '—',
    operativo.puntoEncuentro?.nombre ?? operativo.puntoLibre ?? '—',
    operativo.tipoControl?.nombre ?? operativo.tipoLibre ?? '—',
    operativo.instituciones.map((fila) => fila.institucion.sigla).join(', ') ||
      '—',
    operativo.conductor?.nombreCompleto ?? pendiente(operativo),
    operativo.vehiculo?.placa ?? pendiente(operativo),
    operativo.observaciones ?? '—',
  ];

  documento.font('Helvetica').fontSize(6.5).fillColor('#000000');

  for (const [indice, columna] of COLUMNAS.entries()) {
    documento.text(celdas[indice], x + 3, y + 5, {
      width: columna.ancho - 6,
      height: ALTO_FILA,
      ellipsis: true,
      lineBreak: false,
    });
    x += columna.ancho;
  }

  /**
   * DE QUÉ OPERATIVO NACE, bajo su identificador.
   *
   * SE ESCRIBE LA FORMA CORTA —`OCPMO-001` y no `OCPMO-001-21-AGO-2026`— y es inequívoca:
   * la matriz es de **un día** y la fila está dentro de la sección de **un formulario**,
   * así que el prefijo y el secuencial ya identifican al padre sin ambigüedad. El
   * identificador completo no cabe: la columna son 108 puntos y el propio del adicional
   * ya ocupa tres cuartas partes.
   */
  if (operativo.origen) {
    documento
      .fontSize(5)
      .fillColor('#444444')
      .text(
        `de ${formaCorta(operativo.origen.identificador)}`,
        MARGEN + 3,
        y + 11,
        {
          width: COLUMNAS[0].ancho - 6,
          lineBreak: false,
        },
      );
  }

  documento
    .moveTo(MARGEN, y + ALTO_FILA)
    .lineTo(MARGEN + ANCHO_UTIL, y + ALTO_FILA)
    .strokeColor('#dddddd')
    .lineWidth(0.4)
    .stroke();

  documento.y = y + ALTO_FILA;
}

/** RN-40. El transporte pendiente se nombra; no se deja la celda en blanco. */
function pendiente(operativo: OperativoDeMatriz): string {
  return operativo.estadoTransporte === 'PROPIOS_MEDIOS'
    ? 'Propios medios'
    : 'Pendiente';
}

function personalDe(operativo: OperativoDeMatriz): string {
  if (operativo.personal.length === 0) return 'Sin asignar';

  const primero = operativo.personal[0].funcionario;
  const restantes = operativo.personal.length - 1;

  return restantes > 0
    ? `${primero.apellidos} +${restantes}`
    : `${primero.apellidos} ${primero.nombres}`;
}

// ─────────────────────────── Firmas ───────────────────────────

/**
 * El bloque de firmas. Es lo que convierte la impresión en un documento formal, y la
 * razón por la que el PDF no puede ser una captura de la pantalla.
 */
function imprimirFirmas(documento: PDFKit.PDFDocument): void {
  exigirEspacio(documento, 90);
  documento.moveDown(2);

  const y = documento.y;
  const ancho = 220;
  const separacion = (ANCHO_UTIL - ancho * 2) / 3;

  const firmas = [
    { titulo: 'Elaborado por', detalle: 'Dirección Nacional de Planificación' },
    { titulo: 'Aprobado por', detalle: 'Dirección' },
  ];

  firmas.forEach((firma, indice) => {
    const x = MARGEN + separacion + (ancho + separacion) * indice;

    documento
      .moveTo(x, y + 34)
      .lineTo(x + ancho, y + 34)
      .strokeColor('#000000')
      .lineWidth(0.6)
      .stroke();

    documento
      .font('Helvetica-Bold')
      .fontSize(8)
      .fillColor('#000000')
      .text(firma.titulo, x, y + 38, { width: ancho, align: 'center' });

    documento
      .font('Helvetica')
      .fontSize(7.5)
      .text(firma.detalle, x, y + 49, { width: ancho, align: 'center' });
  });
}

// ─────────────────────────── Apoyo ───────────────────────────

/** Abre página nueva si lo que viene no cabe. Evita filas partidas por la mitad. */
function exigirEspacio(documento: PDFKit.PDFDocument, alto: number): void {
  const limite = documento.page.height - MARGEN;

  if (documento.y + alto > limite) {
    documento.addPage();
  }
}

/**
 * Blanco o negro según el fondo, para que el nombre del formulario se lea.
 *
 * Los colores son dato institucional y algunos son oscuros: escribir siempre en negro
 * dejaría ilegible el banner del formulario 6. La fórmula es la luminancia relativa
 * habitual; PV-23 —la verificación formal de contraste— sigue pendiente.
 */
function contrasteSobre(color: string): string {
  const hex = color.replace('#', '');

  if (hex.length !== 6) return '#000000';

  const rojo = Number.parseInt(hex.slice(0, 2), 16);
  const verde = Number.parseInt(hex.slice(2, 4), 16);
  const azul = Number.parseInt(hex.slice(4, 6), 16);

  const luminancia = (0.299 * rojo + 0.587 * verde + 0.114 * azul) / 255;

  return luminancia > 0.6 ? '#000000' : '#ffffff';
}

/**
 * `OCPMO-001-21-AGO-2026` → `OCPMO-001`.
 *
 * La matriz es de un solo día, así que la fecha del identificador se repite en cada fila
 * y no distingue nada. Lo que identifica al operativo dentro de su sección es el prefijo y
 * el secuencial. Si el texto no tuviera la forma esperada se devuelve entero: es mejor una
 * celda apretada que un identificador recortado a la mitad.
 */
function formaCorta(identificador: string): string {
  const partes = /^([A-Z]{1,12}-\d{3})-/.exec(identificador);
  return partes ? partes[1] : identificador;
}
