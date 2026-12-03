/**
 * App: Transporte
 * Módulo: Transporte (DAF)
 * Feature: Planificar el día · Reporte de distribución
 * Archivo: exportador-distribucion.ts
 * Responsabilidad: Dibujar el modelo del reporte «Distribución personal - vehicular» en un libro de
 *   Excel (una hoja por día) y en el HTML que se imprime en PDF.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-12-02
 *
 * Plan `docs/PLAN-reporte-distribucion.md`, con el formato de `Distribucion_Personal_Vehicular_2026-12-03.xlsx`:
 * título B2:K2, grupos TURNO DÍA (B:E, 9BC2E6) · INFORMACIÓN A CONSIDERAR (F:G, 9BC2E6) · TURNO NOCHE
 * (H:K, D0CECE), encabezados, filas de día en DDEBF7 y de noche en D0CECE, coordinación en A9D08E
 * (negrita) o, con cambio de custodio, en FFC000 (negrita), y los bloques de abajo. Calibri 11, bordes
 * finos, centrado con ajuste de línea y los anchos de columna del Excel. `exceljs` autorizado por el
 * usuario para este reporte (2026-12-02).
 */

import * as ExcelJS from 'exceljs';

import type {
  BloqueConductor,
  ModeloDistribucion,
} from './politicas/reporte-distribucion';

const AZUL = '9BC2E6';
const AZUL_CLARO = 'DDEBF7';
const GRIS = 'D0CECE';
const VERDE = 'A9D08E';
const NARANJA = 'FFC000';
const VERDE_FUERTE = '4FD14F';
const AMARILLO = 'FFFF00';
const ROJO_CLARO = 'F8CBAD';

/** Los anchos de A a K del Excel que arma la DAF. */
const ANCHOS = [3, 26, 13, 13, 28, 24, 24, 26, 13, 13, 30];

const BORDE: Partial<ExcelJS.Borders> = {
  top: { style: 'thin' },
  left: { style: 'thin' },
  bottom: { style: 'thin' },
  right: { style: 'thin' },
};

type Estilo = { relleno?: string; negrita?: boolean };

/** Escribe una celda con el estilo del reporte. */
const celda = (
  hoja: ExcelJS.Worksheet,
  direccion: string,
  valor: string,
  estilo: Estilo = {},
) => {
  const c = hoja.getCell(direccion);
  c.value = valor;
  c.font = { name: 'Calibri', size: 11, bold: estilo.negrita ?? false };
  c.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
  c.border = BORDE;
  if (estilo.relleno) {
    c.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: `00${estilo.relleno}` },
    };
  }
};

/** Combina y escribe: el valor y el estilo van en todas las celdas del rango (bordes completos). */
const combinada = (
  hoja: ExcelJS.Worksheet,
  desde: string,
  hasta: string,
  valor: string,
  estilo: Estilo,
) => {
  const columnaDe = (dir: string) => dir.replace(/\d+/g, '');
  const fila = Number(desde.replace(/\D+/g, ''));
  const inicio = columnaDe(desde).charCodeAt(0);
  const fin = columnaDe(hasta).charCodeAt(0);
  for (let c = inicio; c <= fin; c += 1)
    celda(hoja, `${String.fromCharCode(c)}${fila}`, valor, estilo);
  hoja.mergeCells(`${desde}:${hasta}`);
};

const escribirBloque = (
  hoja: ExcelJS.Worksheet,
  fila: number,
  columnas: [string, string, string, string],
  bloque: BloqueConductor | null,
  relleno: string,
) => {
  const valores = bloque
    ? [
        bloque.conductor,
        bloque.domicilio,
        bloque.placa,
        bloque.actividad.join('\n'),
      ]
    : ['', '', '', ''];
  columnas.forEach((col, i) =>
    celda(hoja, `${col}${fila}`, valores[i], { relleno }),
  );
};

/** Dibuja el reporte de un día en su hoja. */
export function escribirHojaDistribucion(
  hoja: ExcelJS.Worksheet,
  modelo: ModeloDistribucion,
): void {
  ANCHOS.forEach((ancho, i) => {
    hoja.getColumn(i + 1).width = ancho;
  });

  combinada(hoja, 'B2', 'K2', modelo.titulo, { negrita: true });
  combinada(hoja, 'B3', 'E3', 'TURNO DÍA', { relleno: AZUL, negrita: true });
  combinada(hoja, 'F3', 'G3', 'INFORMACIÓN A CONSIDERAR', {
    relleno: AZUL,
    negrita: true,
  });
  combinada(hoja, 'H3', 'K3', 'TURNO NOCHE', { relleno: GRIS, negrita: true });
  const encabezados: [string, string, string][] = [
    ['B', 'CONDUCTOR', AZUL],
    ['C', 'DOMICILIO', AZUL],
    ['D', 'PLACA VEHÍCULO', AZUL],
    ['E', 'ACTIVIDAD', AZUL],
    ['F', 'COORDINACIÓN', AZUL],
    ['G', 'CAMBIO DE CUSTODIO', AZUL],
    ['H', 'CONDUCTOR', GRIS],
    ['I', 'DOMICILIO', GRIS],
    ['J', 'PLACA VEHÍCULO', GRIS],
    ['K', 'ACTIVIDAD', GRIS],
  ];
  for (const [col, texto, relleno] of encabezados)
    celda(hoja, `${col}4`, texto, { relleno, negrita: true });

  let fila = 5;
  for (const una of modelo.filas) {
    escribirBloque(hoja, fila, ['B', 'C', 'D', 'E'], una.dia, AZUL_CLARO);
    const coordinacion = una.coordinacion;
    const relleno = coordinacion
      ? coordinacion.custodio
        ? NARANJA
        : VERDE
      : undefined;
    celda(hoja, `F${fila}`, coordinacion?.texto ?? '', {
      relleno,
      negrita: Boolean(coordinacion),
    });
    celda(hoja, `G${fila}`, una.cambioCustodio ?? '', {
      relleno: una.cambioCustodio ? NARANJA : undefined,
      negrita: Boolean(una.cambioCustodio),
    });
    escribirBloque(hoja, fila, ['H', 'I', 'J', 'K'], una.noche, GRIS);
    const lineas = Math.max(
      1,
      una.dia?.actividad.length ?? 0,
      una.noche?.actividad.length ?? 0,
    );
    hoja.getRow(fila).height = lineas > 1 ? 15 * lineas : 30;
    fila += 1;
  }

  // ── Bloques de abajo: izquierda (supervisor, horarios, citas, notas) y derecha (sin asignar) ──
  const base = fila + 1;
  celda(hoja, `B${base}`, `SUPERVISOR: ${modelo.supervisor.nombre}`, {
    relleno: AZUL_CLARO,
    negrita: true,
  });
  celda(hoja, `C${base}`, modelo.supervisor.placa, { relleno: AZUL_CLARO });
  celda(hoja, `B${base + 2}`, 'DÍA');
  celda(hoja, `C${base + 2}`, modelo.horarios.dia);
  celda(hoja, `B${base + 3}`, 'NOCHE');
  celda(hoja, `C${base + 3}`, modelo.horarios.noche);
  combinada(
    hoja,
    `B${base + 4}`,
    `C${base + 4}`,
    'CUMPLIR CON LAS 8 HORAS LABORABLES',
    {
      relleno: VERDE_FUERTE,
      negrita: true,
    },
  );
  let izquierda = base + 6;
  celda(hoja, `B${izquierda}`, 'CITAS DE TALLER', {
    relleno: AZUL,
    negrita: true,
  });
  celda(hoja, `C${izquierda}`, 'DETALLE', { relleno: AZUL, negrita: true });
  izquierda += 1;
  for (const cita of modelo.citas) {
    celda(hoja, `B${izquierda}`, cita.conductor);
    celda(hoja, `C${izquierda}`, cita.detalle);
    izquierda += 1;
  }
  if (modelo.notas.length > 0) {
    izquierda += 1;
    combinada(hoja, `B${izquierda}`, `E${izquierda}`, 'NOTAS DEL DÍA', {
      relleno: AZUL,
      negrita: true,
    });
    izquierda += 1;
    for (const nota of modelo.notas) {
      combinada(hoja, `B${izquierda}`, `E${izquierda}`, nota, {});
      izquierda += 1;
    }
  }

  let derecha = base;
  celda(hoja, `H${derecha}`, 'VEHÍCULOS SIN ASIGNAR', {
    relleno: AZUL,
    negrita: true,
  });
  celda(hoja, `I${derecha}`, 'UBICACIÓN', { relleno: AZUL, negrita: true });
  derecha += 1;
  for (const vehiculo of modelo.sinAsignar) {
    celda(hoja, `H${derecha}`, vehiculo.placa, { relleno: AZUL_CLARO });
    celda(hoja, `I${derecha}`, vehiculo.ubicacion, {
      relleno: vehiculo.taller ? AMARILLO : AZUL_CLARO,
      negrita: vehiculo.taller,
    });
    derecha += 1;
  }
  celda(hoja, `H${derecha}`, 'TOTAL', { negrita: true });
  celda(hoja, `I${derecha}`, `${modelo.totalVehiculos} VEHÍCULOS`, {
    negrita: true,
  });
  derecha += 1;

  // ── Operativos sin cubrir, al final ──
  if (modelo.sinCubrir.length > 0) {
    let abajo = Math.max(izquierda, derecha) + 1;
    combinada(hoja, `B${abajo}`, `K${abajo}`, 'SIN CUBRIR', {
      relleno: ROJO_CLARO,
      negrita: true,
    });
    abajo += 1;
    for (const texto of modelo.sinCubrir) {
      combinada(hoja, `B${abajo}`, `K${abajo}`, texto, {});
      abajo += 1;
    }
  }

  hoja.pageSetup = {
    orientation: 'landscape',
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: 0,
  };
}

/** El libro con una hoja por día, en el orden recibido. */
export async function libroDistribucion(
  modelos: readonly ModeloDistribucion[],
): Promise<Buffer> {
  const libro = new ExcelJS.Workbook();
  libro.creator = 'SIGOC';
  for (const modelo of modelos)
    escribirHojaDistribucion(libro.addWorksheet(modelo.hoja), modelo);
  return Buffer.from(await libro.xlsx.writeBuffer());
}

/** Escapa un texto para el HTML del PDF (React no está aquí: lo hacemos a mano). */
const escaparHtml = (texto: string): string =>
  texto
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

const td = (texto: string, clase = '') =>
  `<td class="${clase}">${escaparHtml(texto).replace(/\n/g, '<br>')}</td>`;

const tdsBloque = (bloque: BloqueConductor | null, clase: string) =>
  bloque
    ? [
        bloque.conductor,
        bloque.domicilio,
        bloque.placa,
        bloque.actividad.join('\n'),
      ]
        .map((t) => td(t, clase))
        .join('')
    : td('', clase).repeat(4);

/** El HTML del PDF: la misma tabla, horizontal y ajustada a una página de ancho. */
export function htmlDistribucion(modelo: ModeloDistribucion): string {
  const filas = modelo.filas
    .map((f) => {
      const coord = f.coordinacion
        ? f.coordinacion.custodio
          ? 'naranja'
          : 'verde'
        : '';
      return `<tr>${tdsBloque(f.dia, 'dia')}${td(f.coordinacion?.texto ?? '', coord)}${td(f.cambioCustodio ?? '', f.cambioCustodio ? 'naranja' : '')}${tdsBloque(f.noche, 'noche')}</tr>`;
    })
    .join('');
  const sinAsignar = modelo.sinAsignar
    .map(
      (v) =>
        `<tr>${td(v.placa, 'dia')}${td(v.ubicacion, v.taller ? 'amarillo' : 'dia')}</tr>`,
    )
    .join('');
  const citas = modelo.citas
    .map((c) => `<tr>${td(c.conductor)}${td(c.detalle)}</tr>`)
    .join('');
  const notas = modelo.notas.map((n) => `<li>${escaparHtml(n)}</li>`).join('');
  const sinCubrir = modelo.sinCubrir
    .map((s) => `<li>${escaparHtml(s)}</li>`)
    .join('');
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><style>
    @page { size: A4 landscape; }
    body { font-family: Calibri, Carlito, Arial, sans-serif; font-size: 8.5pt; margin: 0; }
    table { border-collapse: collapse; width: 100%; table-layout: fixed; }
    td, th { border: 0.5pt solid #000; text-align: center; vertical-align: middle; padding: 2pt; overflow-wrap: anywhere; }
    th { font-weight: 700; }
    .titulo { font-weight: 700; font-size: 11pt; }
    .azul { background: #${AZUL}; } .gris, .noche { background: #${GRIS}; } .dia { background: #${AZUL_CLARO}; }
    .verde { background: #${VERDE}; font-weight: 700; } .naranja { background: #${NARANJA}; font-weight: 700; }
    .amarillo { background: #${AMARILLO}; font-weight: 700; } .fuerte { background: #${VERDE_FUERTE}; font-weight: 700; }
    .rojo { background: #${ROJO_CLARO}; font-weight: 700; }
    .abajo { display: flex; gap: 16pt; margin-top: 10pt; align-items: flex-start; }
    .abajo table { width: auto; min-width: 200pt; }
    ul { margin: 2pt 0 0 14pt; padding: 0; }
  </style></head><body>
  <table>
    <colgroup>${ANCHOS.slice(1)
      .map((a) => `<col style="width:${((a / 210) * 100).toFixed(2)}%">`)
      .join('')}</colgroup>
    <tr><th colspan="10" class="titulo">${escaparHtml(modelo.titulo)}</th></tr>
    <tr><th colspan="4" class="azul">TURNO DÍA</th><th colspan="2" class="azul">INFORMACIÓN A CONSIDERAR</th><th colspan="4" class="gris">TURNO NOCHE</th></tr>
    <tr>${[
      'CONDUCTOR',
      'DOMICILIO',
      'PLACA VEHÍCULO',
      'ACTIVIDAD',
      'COORDINACIÓN',
      'CAMBIO DE CUSTODIO',
    ]
      .map((t) => `<th class="azul">${t}</th>`)
      .join(
        '',
      )}${['CONDUCTOR', 'DOMICILIO', 'PLACA VEHÍCULO', 'ACTIVIDAD'].map((t) => `<th class="gris">${t}</th>`).join('')}</tr>
    ${filas}
  </table>
  <div class="abajo">
    <div>
      <table><tr><th class="dia">SUPERVISOR: ${escaparHtml(modelo.supervisor.nombre)}</th>${td(modelo.supervisor.placa, 'dia')}</tr>
        <tr>${td('DÍA')}${td(modelo.horarios.dia)}</tr><tr>${td('NOCHE')}${td(modelo.horarios.noche)}</tr>
        <tr><td colspan="2" class="fuerte">CUMPLIR CON LAS 8 HORAS LABORABLES</td></tr></table>
      <table style="margin-top:8pt"><tr><th class="azul">CITAS DE TALLER</th><th class="azul">DETALLE</th></tr>${citas}</table>
      ${notas ? `<p><b>NOTAS DEL DÍA</b></p><ul>${notas}</ul>` : ''}
    </div>
    <table><tr><th class="azul">VEHÍCULOS SIN ASIGNAR</th><th class="azul">UBICACIÓN</th></tr>${sinAsignar}
      <tr><th>TOTAL</th><th>${modelo.totalVehiculos} VEHÍCULOS</th></tr></table>
  </div>
  ${sinCubrir ? `<table style="margin-top:10pt"><tr><th class="rojo">SIN CUBRIR</th></tr><tr><td style="text-align:left"><ul>${sinCubrir}</ul></td></tr></table>` : ''}
  </body></html>`;
}
