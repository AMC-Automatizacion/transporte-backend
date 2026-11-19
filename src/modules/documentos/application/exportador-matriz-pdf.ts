/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Matriz consolidada
 * Archivo: exportador-matriz-pdf.ts
 * Responsabilidad: Imprimir la Matriz Consolidada como PDF con la plantilla HTML aprobada.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-17
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 * REEMPLAZA AL GENERADOR PDFKIT (`exportador-matriz.ts`, 2026-08-06 a 2026-11-17).
 *
 * El PDF debía verse IGUAL a las plantillas aprobadas, y reinterpretarlas en PDFKit nunca lo
 * lograba. Ahora la plantilla ES el documento: `src/assets/plantillas/matriz-consolidada.css`
 * (copia literal) y `.hbs` (el marcado, con variables), los datos de `vista-matriz-pdf.ts` —los
 * mismos del Excel— y Chromium (`common/pdf/pdf-desde-html.ts`) para imprimir.
 *
 * DOS DOCUMENTOS:
 *   · la VISTA PREVIA: insignia «BORRADOR · SIN FIRMA», marca de agua y sin bloque de firma;
 *   · el que se FIRMA al aprobar el cuadro: insignia «✓ APROBADO Y FIRMADO» y el bloque de firma
 *     con el hueco del sello. Auth estampa el sello (QR y «Firmado electrónicamente por») en la
 *     página y la posición que se devuelven aquí.
 *
 * DÓNDE VA EL SELLO. El hueco es un enlace a `MARCA_SELLO`; Chromium lo deja como anotación con su
 * rectángulo exacto en puntos. Se lee con `pdf-lib`, se quita la anotación y se devuelve la página y
 * la esquina superior izquierda, como las pedía el servicio de firmas con el generador anterior.
 *
 * Las plantillas viven en `src/assets`, que el `Dockerfile` copia a la imagen; `nest-cli.json` no
 * copia activos a `dist`, así que se buscan desde el `cwd`, como el logotipo.
 * ═══════════════════════════════════════════════════════════════════════════════
 */

import { existsSync, readFileSync } from 'node:fs';
import * as path from 'node:path';

import Handlebars from 'handlebars';
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFString,
} from 'pdf-lib';

import { pdfDesdeHtml } from '../../../common/pdf/pdf-desde-html';
import type { MatrizCompuesta } from './matriz-consolidada.service';
import {
  MARCA_SELLO,
  vistaMatrizPdf,
  type FirmaMatriz,
} from './vista-matriz-pdf';

export type { FirmaMatriz } from './vista-matriz-pdf';

/** Dónde estampa Auth el sello: página (desde 1) y esquina superior izquierda, en puntos. */
export interface UbicacionSelloMatriz {
  pagina: number;
  x: number;
  y: number;
}

const CARPETA = path.resolve(process.cwd(), 'src', 'assets');

interface Plantilla {
  pintar: Handlebars.TemplateDelegate;
  css: string;
  logo: string | null;
}

let plantilla: Plantilla | null = null;

/** La plantilla compilada, leída una sola vez. */
function cargarPlantilla(): Plantilla {
  if (plantilla) return plantilla;
  const rutaLogo = path.join(CARPETA, 'logo-amc.png');
  plantilla = {
    pintar: Handlebars.create().compile(
      readFileSync(
        path.join(CARPETA, 'plantillas', 'matriz-consolidada.hbs'),
        'utf8',
      ),
    ),
    css: readFileSync(
      path.join(CARPETA, 'plantillas', 'matriz-consolidada.css'),
      'utf8',
    ),
    // El PNG institucional de producción, a 196 pt de ancho (lo fija el CSS: `.top img`).
    logo: existsSync(rutaLogo)
      ? `data:image/png;base64,${readFileSync(rutaLogo).toString('base64')}`
      : null,
  };
  return plantilla;
}

/** El HTML del documento. Público para las pruebas, que lo revisan sin abrir el navegador. */
export function htmlDeMatriz(
  matriz: MatrizCompuesta,
  firma: FirmaMatriz | null,
): { html: string; pie: string } {
  const { pintar, css, logo } = cargarPlantilla();
  const vista = vistaMatrizPdf(matriz, firma);
  return { html: pintar({ ...vista, css, logo }), pie: vista.pie };
}

/** La VISTA PREVIA: borrador, con marca de agua y sin bloque de firma. */
export async function exportarMatriz(matriz: MatrizCompuesta): Promise<Buffer> {
  const { html, pie } = htmlDeMatriz(matriz, null);
  return pdfDesdeHtml(html, { pie });
}

/**
 * El PDF que se firma al aprobar el cuadro, con dónde va el sello. Sin el hueco del sello en el
 * documento no se firma: es un error del generador, no del usuario.
 */
export async function exportarMatrizParaFirmar(
  matriz: MatrizCompuesta,
  firma: FirmaMatriz,
): Promise<{ pdf: Buffer; ubicacionSello: UbicacionSelloMatriz }> {
  const { html, pie } = htmlDeMatriz(matriz, firma);
  const { pdf, ubicacion } = await extraerSello(
    await pdfDesdeHtml(html, { pie }),
  );
  if (!ubicacion) {
    throw new Error('No se pudo ubicar el bloque de firma en la matriz.');
  }
  return { pdf, ubicacionSello: ubicacion };
}

/**
 * Busca la anotación del hueco del sello, la quita y devuelve su posición: la página (desde 1) y la
 * esquina superior izquierda en puntos, con el origen arriba como lo pide Auth.
 */
export async function extraerSello(
  pdf: Buffer,
): Promise<{ pdf: Buffer; ubicacion: UbicacionSelloMatriz | null }> {
  const documento = await PDFDocument.load(pdf);
  let ubicacion: UbicacionSelloMatriz | null = null;

  documento.getPages().forEach((pagina, indice) => {
    const anotaciones = pagina.node.Annots();
    if (!anotaciones) return;
    for (let i = anotaciones.size() - 1; i >= 0; i--) {
      const anotacion = anotaciones.lookupMaybe(i, PDFDict);
      const accion = anotacion?.lookupMaybe(PDFName.of('A'), PDFDict);
      const uri = accion
        ?.lookupMaybe(PDFName.of('URI'), PDFString, PDFHexString)
        ?.decodeText();
      if (!anotacion || !uri?.startsWith(MARCA_SELLO)) continue;

      const rect = anotacion.lookup(PDFName.of('Rect'), PDFArray).asRectangle();
      ubicacion ??= {
        pagina: indice + 1,
        x: Math.round(rect.x),
        y: Math.round(pagina.getHeight() - (rect.y + rect.height)),
      };
      anotaciones.remove(i);
    }
  });

  if (!ubicacion) return { pdf, ubicacion: null };
  return { pdf: Buffer.from(await documento.save()), ubicacion };
}
