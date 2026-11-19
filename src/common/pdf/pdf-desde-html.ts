/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Documentos
 * Archivo: pdf-desde-html.ts
 * Responsabilidad: Imprimir un HTML propio como PDF A4 horizontal con Chromium sin interfaz.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-17
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 * CHROMIUM DEL SISTEMA, CON `puppeteer-core` (autorizado el 2026-11-17).
 *
 * La Matriz Consolidada se diseña como HTML (las plantillas aprobadas) y se imprime con el mismo
 * motor que la dibujó: así el PDF se ve IGUAL a la plantilla, sin reinterpretarla en PDFKit.
 * `puppeteer-core` no descarga ningún navegador: usa el Chromium de la imagen (`Dockerfile`,
 * `CHROMIUM_PATH=/usr/bin/chromium`) o, en desarrollo, Chrome o Edge instalados.
 *
 * SOLO PINTA HTML NUESTRO, Y AUN ASÍ SE ENCIERRA:
 *   · JavaScript apagado: la plantilla no lo necesita;
 *   · toda petición de red se aborta: lo que no viene en el HTML (`data:`) no se carga;
 *   · `--no-sandbox` porque el proceso corre como `nestjs` sin privilegios en el contenedor; con
 *     las dos barreras anteriores no hay contenido ajeno que aislar.
 * Un navegador por documento (se cierra siempre), como mucho DOS a la vez y 30 s por documento.
 * ═══════════════════════════════════════════════════════════════════════════════
 */

import { existsSync } from 'node:fs';

import puppeteer from 'puppeteer-core';

/** Dónde se busca el navegador, en orden. La variable manda. */
function candidatos(): string[] {
  return [
    process.env.CHROMIUM_PATH ?? '',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  ].filter(Boolean);
}

/** La ruta del Chromium que se usará, o `null` si no hay ninguno. */
export function rutaDeChromium(): string | null {
  return candidatos().find((ruta) => existsSync(ruta)) ?? null;
}

/** Como mucho dos navegadores a la vez: cada uno ocupa ~200 MB mientras imprime. */
const MAXIMO_SIMULTANEO = 2;
const TIEMPO_MAXIMO_MS = 30_000;

let enCurso = 0;
const enEspera: (() => void)[] = [];

async function turno(): Promise<() => void> {
  if (enCurso >= MAXIMO_SIMULTANEO) {
    await new Promise<void>((resolver) => enEspera.push(resolver));
  }
  enCurso += 1;
  return () => {
    enCurso -= 1;
    enEspera.shift()?.();
  };
}

/** Escapa un texto para el pie, que Chromium arma con su propia plantilla HTML. */
function escapar(texto: string): string {
  return texto
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export interface OpcionesPdf {
  /** El texto izquierdo del pie de cada página. A la derecha va «Página X de N». */
  pie: string;
}

/**
 * El PDF del HTML: A4 horizontal, con fondos, márgenes de 12/10/14/10 mm y el pie en cada página.
 */
export async function pdfDesdeHtml(
  html: string,
  opciones: OpcionesPdf,
): Promise<Buffer> {
  const ejecutable = rutaDeChromium();
  if (!ejecutable) {
    throw new Error(
      'No se encontró Chromium para generar el PDF. Defina CHROMIUM_PATH con la ruta del navegador.',
    );
  }

  const liberar = await turno();
  const navegador = await puppeteer.launch({
    executablePath: ejecutable,
    headless: true,
    args: [
      '--no-sandbox',
      '--disable-gpu',
      '--disable-dev-shm-usage',
      '--font-render-hinting=none',
    ],
  });
  try {
    const pagina = await navegador.newPage();
    pagina.setDefaultTimeout(TIEMPO_MAXIMO_MS);
    await pagina.setJavaScriptEnabled(false);
    await pagina.setRequestInterception(true);
    pagina.on('request', (pedido) => {
      const url = pedido.url();
      if (url.startsWith('data:') || url === 'about:blank') {
        void pedido.continue();
      } else {
        void pedido.abort();
      }
    });
    await pagina.setContent(html, { waitUntil: 'load' });

    const pdf = await pagina.pdf({
      format: 'A4',
      landscape: true,
      printBackground: true,
      margin: { top: '12mm', right: '10mm', bottom: '14mm', left: '10mm' },
      displayHeaderFooter: true,
      headerTemplate: '<span></span>',
      footerTemplate: `<div style="width:100%;padding:0 10mm;display:flex;justify-content:space-between;font-family:Arial,Helvetica,sans-serif;font-size:6px;color:#26365f"><span>${escapar(opciones.pie)}</span><span>Página <span class="pageNumber"></span> de <span class="totalPages"></span></span></div>`,
      timeout: TIEMPO_MAXIMO_MS,
    });
    return Buffer.from(pdf);
  } finally {
    await navegador.close();
    liberar();
  }
}
