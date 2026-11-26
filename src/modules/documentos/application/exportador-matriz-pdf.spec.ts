/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Matriz consolidada
 * Archivo: exportador-matriz-pdf.spec.ts
 * Responsabilidad: Fijar el PDF de la matriz hecho con la plantilla HTML aprobada.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-17
 *
 * Tres niveles: la vista (los datos, iguales al Excel), el HTML (lo que la plantilla pinta) y, si
 * hay Chromium en la máquina, el PDF de verdad (una página, sello ubicado, texto extraído). Los
 * datos son los del cuadro del 18/11/2026 de la referencia `Matriz_Consolidada_AMC-2026-11-18_rediseno.pdf`.
 */

import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';

import { PDFDocument } from 'pdf-lib';

import { rutaDeChromium } from '../../../common/pdf/pdf-desde-html';
import { bloquesDeFilas } from './agrupacion-matriz';
import {
  exportarMatriz,
  exportarMatrizParaFirmar,
  htmlDeMatriz,
} from './exportador-matriz-pdf';
import { exportarMatrizXlsx } from './exportador-matriz-xlsx';
import type { FilaMatriz } from './filas-matriz';
import type {
  MatrizCompuesta,
  SeccionMatriz,
} from './matriz-consolidada.service';
import { vistaMatrizPdf, type FirmaMatriz } from './vista-matriz-pdf';
import * as ExcelJS from 'exceljs';

type Persona = FilaMatriz['personal'][number];

const persona = (
  funcionarioId: number,
  nombre: string,
  telefono: string | null,
): Persona => ({
  funcionarioId,
  nombre,
  telefono,
  cargo: null,
  esResponsable: false,
  horaInicio: '08:00',
  horaFin: '16:00',
});

const ALERTAS_DAF = [
  {
    codigo: 'ALV-02',
    campo: 'conductor',
    mensaje: 'La DAF todavía no ha asignado conductor a este operativo.',
    critica: false,
  },
  {
    codigo: 'ALV-03',
    campo: 'placa',
    mensaje: 'La placa del vehículo se completa junto con el conductor.',
    critica: false,
  },
] as FilaMatriz['alertas'];

const fila = (id: number, parcial: Partial<FilaMatriz>): FilaMatriz =>
  ({
    id,
    identificador: `OP-${id}`,
    grupoRegistro: `registro-${id}`,
    esLote: false,
    esZonaPrincipal: null,
    esAdicional: false,
    origen: null,
    horario: '08H00 A 16H00',
    personal: [],
    zonales: ['Zonal Calderón'],
    puntoEncuentro: 'Estación Río Coca',
    tipoControl: 'CONTROL ESPACIO PÚBLICO',
    instituciones: ['AMC'],
    conductor: null,
    placa: null,
    observaciones: [],
    notas: [],
    estadoTransporte: 'PENDIENTE',
    estadoVisible: 'PENDIENTE',
    tipoTransporte: 'COMPLETO',
    esNocturno: false,
    alertas: [],
    ...parcial,
  }) as FilaMatriz;

const DMIP_OPS = 'DMIP · Unidad de Operativos';
const DMIP_INS = 'DMIP · Inspecciones Técnicas y Generales';
const DMIT = 'DMIT · Instrucción';

/** Los diez formularios del cuadro de pruebas, con sus colores. */
const FORMULARIOS: [number, string, string, string, string][] = [
  [1, 'OPERATIVOS DE CONTROL FIJOS', '#a7cbcb', DMIP_OPS, 'DMIP_OPERATIVOS'],
  [
    2,
    'CONTROL DE PUNTO DE MANDO OPERATIVO (PMO)',
    '#fde3c7',
    DMIP_OPS,
    'DMIP_OPERATIVOS',
  ],
  [
    3,
    'OPERATIVOS DE CONTROL LIMPIAPARABRISAS',
    '#b8c9ec',
    DMIP_OPS,
    'DMIP_OPERATIVOS',
  ],
  [
    4,
    'PATRULLA ECU DIURNA',
    '#d9d9d9',
    `${DMIP_OPS} + ${DMIT}`,
    'DMIP_OPERATIVOS',
  ],
  [
    5,
    'PATRULLA ECU DIURNA (UIG - UIT)',
    '#f7caca',
    DMIP_INS,
    'DMIP_INSPECCIONES',
  ],
  [
    6,
    'PATRULLA ECU NOCTURNA',
    '#f2b8b5',
    `${DMIP_INS} + ${DMIT}`,
    'DMIP_INSPECCIONES',
  ],
  [
    7,
    'OPERATIVOS E INTERVENCIONES DMIT-DMIP',
    '#f9d2b6',
    DMIT,
    'DMIT_INSTRUCTOR',
  ],
  [
    8,
    'INSPECCIONES TÉCNICAS Y GENERALES',
    '#d3cbf2',
    DMIP_INS,
    'DMIP_INSPECCIONES',
  ],
  [9, 'OPERATIVO DE CONTROL AMC-CBQ', '#d8ebd3', DMIT, 'DMIT_INSTRUCTOR'],
  [10, 'PRUEBA FORMULARIO', '#b8c9ec', DMIP_INS, 'DMIP_INSPECCIONES'],
];

/** OCF-001: una persona, propios medios. OCECU-001: dos personas sin teléfono, sin transporte. */
const FILAS_DEL_18: Record<number, FilaMatriz[]> = {
  1: [
    fila(1, {
      identificador: 'OCF-001-18-NOV-2026',
      personal: [persona(1, 'ABAD MOLINA VERONICA GABRIELA', '0989801469')],
      tipoControl: 'CONTROL ESPACIO PÚBLICO - LIBADORES',
      conductor: 'Propios medios',
      placa: 'No se activa',
      tipoTransporte: 'PROPIOS_MEDIOS',
      estadoVisible: 'PROPIOS_MEDIOS',
    }),
  ],
  4: [
    fila(2, {
      identificador: 'OCECU-001-18-NOV-2026',
      personal: [
        persona(2, 'VELASQUEZ ARIAS CHRISTIAN GUSTAVO', null),
        persona(3, 'TAIPE REINOSO JHON DANIEL', null),
      ],
      zonales: ['DMQ'],
      puntoEncuentro: 'AMC Eloy Alfaro',
      tipoControl: 'ALERTAS ECU 911',
      alertas: ALERTAS_DAF,
    }),
  ],
};

const seccion = ([
  numero,
  nombre,
  color,
  responsable,
  dueno,
]: (typeof FORMULARIOS)[number]): SeccionMatriz => {
  // Por persona (2026-11-19): cada persona es del departamento dueño, salvo que la fila diga otro.
  const filas = (FILAS_DEL_18[numero] ?? []).map((f) => ({
    ...f,
    personal: f.personal.map((p) => ({ departamento: dueno, ...p })),
  }));
  return {
    formulario: {
      numero,
      codigo: `F${numero}`,
      nombre,
      colorFondo: color,
      colorAcento: '#000000',
      colorNombre: 'color',
      rolDueno: dueno,
      roles: [{ rol: dueno }],
    },
    responsable,
    operativos: filas.map((f) => ({ id: f.id, creadoPorRol: dueno })),
    filas,
    bloques: bloquesDeFilas(filas, numero),
    evidencia: null,
    ventana:
      filas.length > 0
        ? null
        : { activa: true, abierta: true, horaCierre: '19:44' },
  } as unknown as SeccionMatriz;
};

const matrizDel18 = (parcial: Partial<MatrizCompuesta> = {}): MatrizCompuesta =>
  ({
    cuadro: {
      ordenTrabajo: 'AMC-2026-11-18',
      fecha: new Date(Date.UTC(2026, 10, 18)),
      nroSemana: 47,
      anioSemana: 2026,
      estado: 'BORRADOR',
    },
    fechaNatural: 'miércoles 18 de noviembre de 2026',
    secciones: FORMULARIOS.map(seccion),
    totales: { operativos: 2, alertas: 1, formulariosSinCarga: 0 },
    flota: null,
    aprobaciones: [
      {
        departamento: 'DMIP_OPERATIVOS',
        departamentoNombre: DMIP_OPS,
        estado: 'BORRADOR',
        aprobadoPor: null,
        aprobadoEn: null,
        texto: 'Borrador',
      },
    ],
    ...parcial,
  }) as unknown as MatrizCompuesta;

const FIRMA: FirmaMatriz = {
  nombre: 'Lider Franklin De La Guerra Portugal',
  cargo: 'Funcionario Directivo 9',
  dependencia:
    'Agencia Metropolitana de Control - Dirección Metropolitana de Inspección',
  // 13:05 UTC = 08:05 en Quito.
  firmadoEn: new Date('2026-11-18T13:05:00.000Z'),
};

/** Las celdas de la vista de una sección, como texto, para compararlas. */
const textos = (vista: ReturnType<typeof vistaMatrizPdf>, numero: number) =>
  vista.secciones
    .find((s) => s.numero === numero)!
    .filas.map((f) => f.celdas.map((c) => c.texto));

describe('vistaMatrizPdf · los datos del 18/11/2026', () => {
  const vista = vistaMatrizPdf(matrizDel18(), null);

  it('encabezado: cuadro, fecha con mayúscula, semana e insignia de borrador', () => {
    expect(vista).toMatchObject({
      cuadro: 'AMC-2026-11-18',
      fecha: 'Miércoles 18 de noviembre de 2026',
      semana: '47 de 2026',
      insignia: { clase: 'bdr', texto: 'BORRADOR · SIN FIRMA' },
      pie: 'SIGOC · Matriz Consolidada AMC-2026-11-18 · Borrador sin firma',
      firma: null,
    });
  });

  it('seis indicadores con la cuenta del Resumen del Excel', () => {
    expect(vista.indicadores.map((k) => [k.valor, k.rotulo])).toEqual([
      [2, 'operativos'],
      [3, 'personas'],
      [1, 'con alerta logística'],
      [2, 'sin teléfono'],
      // OCF-001 va por propios medios: no espera nada de la DAF (2026-11-18).
      [1, 'pendientes de validar'],
      [8, 'formularios sin información'],
    ]);
  });

  it('la franja de aprobación de los tres departamentos', () => {
    expect(vista.aprobaciones.map((a) => [a.departamento, a.texto])).toEqual([
      [DMIP_OPS, 'Borrador · aún no enviada a aprobación'],
      [DMIP_INS, 'Sin información registrada'],
      [DMIT, 'Sin información registrada'],
    ]);
  });

  it('aprobado dice quién y a qué hora; con operativos y sin Aprobador, pendiente', () => {
    const aprobada = vistaMatrizPdf(
      matrizDel18({
        aprobaciones: [
          {
            departamento: 'DMIP_OPERATIVOS',
            departamentoNombre: DMIP_OPS,
            estado: 'APROBADO',
            aprobadoPor: 'Navarrete Jungal Franklin Fernando',
            // 21:13 UTC = 16:13 en Quito.
            aprobadoEn: '2026-11-17T21:13:00.000Z',
            texto: '',
          },
        ],
      } as unknown as Partial<MatrizCompuesta>),
      null,
    );
    expect(aprobada.aprobaciones[0].texto).toBe(
      '✓ Aprobado por Navarrete Jungal Franklin Fernando · 16:13',
    );
    const sinAprobador = vistaMatrizPdf(
      matrizDel18({ aprobaciones: [] }),
      null,
    );
    expect(sinAprobador.aprobaciones[0].texto).toBe(
      'Pendiente de aprobación · sin Aprobador asignado',
    );
  });

  it('solo los formularios con operativos van a la tabla, con su franja y su conteo', () => {
    expect(
      vista.secciones.map((s) => [s.numero, s.nombre, s.responsable, s.conteo]),
    ).toEqual([
      [1, 'OPERATIVOS DE CONTROL FIJOS', DMIP_OPS, '1 operativo'],
      [4, 'PATRULLA ECU DIURNA', `${DMIP_OPS} + ${DMIT}`, '1 operativo'],
    ]);
  });

  it('el bloque de dos personas combina lo común con rowspan y deja una fila por persona', () => {
    const ecu = vista.secciones.find((s) => s.numero === 4)!;
    expect(ecu.filas.map((f) => f.clase)).toEqual(['op first', 'op last']);
    expect(ecu.filas[0].celdas).toHaveLength(12);
    expect(ecu.filas[1].celdas.map((c) => c.texto)).toEqual([
      'TAIPE REINOSO JHON DANIEL',
      'Sin teléfono',
    ]);
    expect(ecu.filas[0].celdas[0]).toMatchObject({
      texto: 'OCECU-001-18-NOV-2026',
      clase: 'mono',
      rowspan: 2,
    });
  });

  it('«Sin asignar» con la clase amarilla; «Sin teléfono» en cursiva naranja; «Pendiente» como estado', () => {
    const celdas = vista.secciones.find((s) => s.numero === 4)!.filas[0].celdas;
    expect(celdas[8]).toMatchObject({ texto: 'Sin asignar', clase: 'al' });
    expect(celdas[9]).toMatchObject({ texto: 'Sin asignar', clase: 'al' });
    expect(celdas[3]).toMatchObject({ texto: 'Sin teléfono', marca: 'sint' });
    expect(celdas[10]).toMatchObject({ texto: 'Pendiente', marca: 'est' });
  });

  it('sin vehículo de la DAF el estado no es «Pendiente»: dice «Propios medios» (OCF-001, 2026-11-18)', () => {
    const celdas = vista.secciones.find((s) => s.numero === 1)!.filas[0].celdas;
    expect(celdas[10]).toEqual({ texto: 'Propios medios' });
  });

  it('conductor y placa dicen lo mismo que el Excel, y nunca «Pendiente»', async () => {
    const libro = new ExcelJS.Workbook();
    await libro.xlsx.load(
      (await exportarMatrizXlsx(matrizDel18(), {
        nombre: 'Prueba',
        rol: '',
      })) as unknown as ArrayBuffer,
    );
    const datos = libro.getWorksheet('Datos')!;
    const encabezado = (datos.getRow(1).values as string[]).slice(1);
    const columna = (nombre: string) => encabezado.indexOf(nombre) + 1;
    const excel: string[][] = [];
    datos.eachRow((row, numero) => {
      if (numero === 1) return;
      excel.push([
        row.getCell(columna('Conductor')).text,
        row.getCell(columna('Placa')).text,
      ]);
    });

    const pdf = [1, 4].flatMap((numero) =>
      textos(vista, numero)
        .filter((celdas) => celdas.length === 12)
        .map((celdas) => [celdas[8], celdas[9]]),
    );
    // El Excel repite conductor y placa en cada persona; el PDF los combina en la primera fila.
    expect([...new Set(excel.map((par) => par.join('|')))]).toEqual(
      pdf.map((par) => par.join('|')),
    );
    expect(pdf.flat()).not.toContain('Pendiente');
    expect(pdf).toEqual([
      ['Propios medios', 'No se activa'],
      ['Sin asignar', 'Sin asignar'],
    ]);
  });

  it('los formularios sin información, con su ventana', () => {
    expect(vista.sinInformacion).toHaveLength(8);
    expect(vista.sinInformacion[0]).toEqual({
      numero: 2,
      nombre: 'CONTROL DE PUNTO DE MANDO OPERATIVO (PMO)',
      color: '#fde3c7',
      detalle: `${DMIP_OPS} · ventana abierta hasta 19H44`,
    });
  });

  it('con la ventana cerrada dice la hora de cierre', () => {
    const cerrada = matrizDel18();
    cerrada.secciones[1].ventana = {
      activa: true,
      abierta: false,
      horaCierre: '16:44',
    };
    expect(vistaMatrizPdf(cerrada, null).sinInformacion[0].detalle).toBe(
      `${DMIP_OPS} · cierre 16H44`,
    );
  });

  it('firmado: insignia verde, bloque de firma y pie con la fecha', () => {
    const firmada = vistaMatrizPdf(matrizDel18(), FIRMA);
    expect(firmada.insignia).toEqual({
      clase: 'b-ok',
      texto: '✓ APROBADO Y FIRMADO',
    });
    expect(firmada.firma).toMatchObject({
      nombre: FIRMA.nombre,
      cargo: 'Funcionario Directivo 9',
      dependencia:
        'AGENCIA METROPOLITANA DE CONTROL - DIRECCIÓN METROPOLITANA DE INSPECCIÓN',
      fecha: '18/11/2026 08:05',
    });
    expect(firmada.pie).toBe(
      'SIGOC · Matriz Consolidada AMC-2026-11-18 · Firmado electrónicamente el 18/11/2026 08:05',
    );
  });
});

describe('htmlDeMatriz · lo que pinta la plantilla', () => {
  const { html } = htmlDeMatriz(matrizDel18(), null);

  it('el membrete de la AMC, sin textos heredados', () => {
    expect(html).toContain(
      'AGENCIA METROPOLITANA DE CONTROL · DIRECCIÓN METROPOLITANA DE INSPECCIÓN',
    );
    expect(html).not.toMatch(/Dirección Nacional de Planificación/i);
    expect(html).not.toMatch(/flota sin declarar/i);
    expect(html).toMatch(/<img src="data:image\/png;base64,/);
  });

  it('un solo encabezado de columnas, con Estado', () => {
    expect(html.match(/<thead>/g)).toHaveLength(1);
    expect(html).toContain('<th>Estado</th>');
  });

  it('el borrador lleva la marca de agua y no el bloque de firma', () => {
    expect(html).toContain('<div class="wm">BORRADOR · SIN FIRMA</div>');
    expect(html).not.toContain('class="firma"');
  });

  it('el firmado lleva el bloque de firma con el hueco del sello y no la marca', () => {
    const firmado = htmlDeMatriz(matrizDel18(), FIRMA).html;
    expect(firmado).toContain('class="firma"');
    expect(firmado).toContain(
      '<a class="sello" href="https://sello.sigoc.invalid/matriz">',
    );
    expect(firmado).not.toContain('class="wm"');
  });

  it('escapa lo que llega de la base', () => {
    const matriz = matrizDel18();
    // Una copia: los datos del 18 los comparten todas las pruebas.
    const filaPropia = structuredClone(matriz.secciones[0].bloques[0].filas[0]);
    filaPropia.personal[0].nombre = '<b>X</b>';
    matriz.secciones[0] = {
      ...matriz.secciones[0],
      bloques: [{ ...matriz.secciones[0].bloques[0], filas: [filaPropia] }],
    };
    expect(htmlDeMatriz(matriz, null).html).toContain('&lt;b&gt;X&lt;/b&gt;');
  });

  it('la franja del formulario no deja salir el conteo: flex y sin partir', () => {
    expect(html).toContain(
      '<div class="bf"><span class="bn">1. OPERATIVOS DE CONTROL FIJOS</span>',
    );
    expect(html).toMatch(
      /\.bf \.bm\{float:none;white-space:nowrap;flex-shrink:0\}/,
    );
  });
});

/*
  CON CHROMIUM. En la imagen y en las máquinas con Chrome o Edge corre; sin navegador, se salta (la
  vista y el HTML ya quedaron fijados arriba).
*/
const conChromium = rutaDeChromium() ? describe : describe.skip;

/**
 * El texto del PDF con `pdftotext`, en una sola línea (las celdas angostas parten las palabras en
 * renglones), si está instalado; si no, `null`. Con `MATRIZ_PDF_SALIDA` guarda además el PDF en esa
 * carpeta, para revisarlo a la vista.
 */
function textoDelPdf(pdf: Buffer, nombre: string): string | null {
  if (process.env.MATRIZ_PDF_SALIDA) {
    writeFileSync(path.join(process.env.MATRIZ_PDF_SALIDA, nombre), pdf);
  }
  const carpeta = mkdtempSync(path.join(tmpdir(), 'matriz-'));
  const archivo = path.join(carpeta, 'matriz.pdf');
  writeFileSync(archivo, pdf);
  try {
    return execFileSync('pdftotext', ['-enc', 'UTF-8', archivo, '-'], {
      encoding: 'utf8',
    }).replace(/\s+/g, ' ');
  } catch {
    return null;
  } finally {
    rmSync(carpeta, { recursive: true, force: true });
  }
}

conChromium('exportarMatriz · el PDF de verdad', () => {
  jest.setTimeout(60_000);

  it('el 18/11/2026 cabe en una página, A4 horizontal, sin «Pendiente» en conductor ni placa', async () => {
    const pdf = await exportarMatriz(matrizDel18());
    const documento = await PDFDocument.load(pdf);
    expect(documento.getPageCount()).toBe(1);
    const { width, height } = documento.getPage(0).getSize();
    expect(Math.round(width)).toBe(842);
    expect(height).toBeGreaterThan(594);
    expect(height).toBeLessThan(597);

    const texto = textoDelPdf(pdf, 'matriz-2026-11-18-borrador.pdf');
    if (texto === null) return;
    expect(texto).toContain('AGENCIA METROPOLITANA DE CONTROL');
    expect(texto).not.toMatch(/Direcci[oó]n Nacional de Planificaci[oó]n/i);
    expect(texto).toContain('BORRADOR · SIN FIRMA');
    expect(texto).toContain('Página 1 de 1');
    // «Pendiente» solo como estado del OCECU-001: ni en conductor ni en placa, ni en el OCF-001,
    // que va por propios medios (2026-11-18).
    expect(texto.match(/Pendiente(?! de)/g)).toHaveLength(1);
    expect(texto).toContain('Propios medios');
    expect(texto).toContain('Sin asignar');
  });

  it('cincuenta operativos ocupan varias páginas y cada una repite el encabezado de columnas', async () => {
    const matriz = matrizDel18();
    const filas = Array.from({ length: 50 }, (_, i) =>
      fila(100 + i, {
        identificador: `OCF-${String(i + 1).padStart(3, '0')}-18-NOV-2026`,
        personal: [persona(100 + i, `PERSONA ${i + 1}`, '0991234567')],
      }),
    );
    matriz.secciones[0] = {
      ...matriz.secciones[0],
      filas,
      bloques: bloquesDeFilas(filas, 1),
    };

    const pdf = await exportarMatriz(matriz);
    const paginas = (await PDFDocument.load(pdf)).getPageCount();
    expect(paginas).toBeGreaterThan(1);

    const texto = textoDelPdf(pdf, 'matriz-50-operativos.pdf');
    if (texto === null) return;
    // «IDENTIFICADOR» solo está en el encabezado de columnas: uno por página.
    expect(texto.match(/IDENTIFICADOR/g)).toHaveLength(paginas);
    expect(texto).toContain(`Página ${paginas} de ${paginas}`);
  });

  it('el firmado devuelve dónde va el sello, dentro de la página, y quita la anotación', async () => {
    const { pdf, ubicacionSello } = await exportarMatrizParaFirmar(
      matrizDel18(),
      FIRMA,
    );
    const documento = await PDFDocument.load(pdf);
    expect(ubicacionSello.pagina).toBe(1);
    expect(ubicacionSello.x + 210).toBeLessThanOrEqual(842);
    expect(ubicacionSello.y + 62).toBeLessThanOrEqual(595);
    expect(ubicacionSello.x).toBeGreaterThan(842 / 2);
    expect(documento.getPage(0).node.Annots()?.size() ?? 0).toBe(0);

    const texto = textoDelPdf(pdf, 'matriz-2026-11-18-firmada.pdf');
    if (texto === null) return;
    expect(texto).toContain('APROBADO Y FIRMADO');
    expect(texto).toContain('Validar únicamente con FirmaEC');
    expect(texto).not.toContain('BORRADOR · SIN FIRMA');
  });
});

describe('Matriz · operativo compartido con aprobación parcial (2026-11-19)', () => {
  /** OCECU-001-20-NOV-2026: Bolaños aprobado por Operativos; Camila, pendiente de Instrucción. */
  const conOcecu = (): MatrizCompuesta => {
    const base = matrizDel18();
    const destino = base.secciones.find((s) => s.filas.length > 0)!;
    const ocecu = fila(900, {
      identificador: 'OCECU-001-20-NOV-2026',
      personal: [
        {
          ...persona(154, 'AYALA GALÁRRAGA CAMILA NICOLLE', '0991111111'),
          departamento: 'DMIT_INSTRUCTOR',
          departamentoNombre: 'DMIT · Instrucción',
        },
        {
          ...persona(162, 'BOLANOS YUNDA JHON JAIRO', '0992222222'),
          departamento: 'DMIP_OPERATIVOS',
          departamentoNombre: DMIP_OPS,
        },
      ] as unknown as FilaMatriz['personal'],
      aprobacionCompartida: {
        compartido: true,
        aprobados: 1,
        total: 2,
        estado: 'PARCIAL',
        texto: 'Aprobación parcial · 1 de 2',
        detalle: [
          {
            departamento: 'DMIT_INSTRUCTOR',
            nombre: 'DMIT · Instrucción',
            estado: 'FALTA',
            aprobadoEn: null,
          },
          {
            departamento: 'DMIP_OPERATIVOS',
            nombre: DMIP_OPS,
            estado: 'APROBO',
            aprobadoEn: '2026-11-19T14:21:00.000Z',
          },
        ],
        faltan: ['DMIT · Instrucción'],
        noRequieren: [],
      },
    });
    destino.filas = [ocecu];
    destino.operativos = [
      { id: 900, creadoPorRol: 'DMIP_OPERATIVOS' },
    ] as unknown as SeccionMatriz['operativos'];
    destino.bloques = bloquesDeFilas([ocecu], destino.formulario.numero);
    return base;
  };

  it('el PDF dice el departamento de cada persona y el estado parcial con su detalle', () => {
    const { html } = htmlDeMatriz(conOcecu(), null);
    expect(html).toContain(
      'AYALA GALÁRRAGA CAMILA NICOLLE · DMIT · Instrucción',
    );
    expect(html).toContain(`BOLANOS YUNDA JHON JAIRO · ${DMIP_OPS}`);
    expect(html).toContain('Aprobación parcial · 1 de 2');
    // 14:21 UTC = 09:21 en Quito.
    expect(html).toContain(`${DMIP_OPS}: aprobó 09:21`);
  });

  it('el Excel lleva el departamento y la aprobación en Datos', async () => {
    const libro = new ExcelJS.Workbook();
    await libro.xlsx.load(
      (await exportarMatrizXlsx(conOcecu(), {
        nombre: 'Prueba',
        rol: '',
      })) as unknown as ArrayBuffer,
    );
    const datos = libro.getWorksheet('Datos')!;
    const encabezado = (datos.getRow(1).values as string[]).slice(1);
    const columna = (nombre: string) => encabezado.indexOf(nombre) + 1;
    const filas: string[][] = [];
    datos.eachRow((row, numero) => {
      if (numero === 1) return;
      filas.push([
        row.getCell(columna('Identificador')).text,
        row.getCell(columna('Departamento de la persona')).text,
        row.getCell(columna('Aprobación')).text,
      ]);
    });
    expect(filas).toEqual(
      expect.arrayContaining([
        [
          'OCECU-001-20-NOV-2026',
          'DMIT · Instrucción',
          'Aprobación parcial · 1 de 2',
        ],
        ['OCECU-001-20-NOV-2026', DMIP_OPS, 'Aprobación parcial · 1 de 2'],
      ]),
    );
  });
});

// ─────────────── Columnas corregidas (2026-11-24, docs/PLAN-matriz-pdf-columnas.md) ───────────────

/** Una palabra del PDF con su caja, de `pdftotext -bbox-layout`. */
interface PalabraPdf {
  pagina: number;
  texto: string;
  xMin: number;
  xMax: number;
  yMin: number;
}

/** Las palabras de cada página con su posición; `null` si no hay `pdftotext`. */
function palabrasDelPdf(pdf: Buffer, nombre: string): PalabraPdf[] | null {
  if (process.env.MATRIZ_PDF_SALIDA) {
    writeFileSync(path.join(process.env.MATRIZ_PDF_SALIDA, nombre), pdf);
  }
  const carpeta = mkdtempSync(path.join(tmpdir(), 'matriz-'));
  const archivo = path.join(carpeta, 'matriz.pdf');
  writeFileSync(archivo, pdf);
  try {
    const html = execFileSync(
      'pdftotext',
      ['-bbox-layout', '-enc', 'UTF-8', archivo, '-'],
      { encoding: 'utf8' },
    );
    const palabras: PalabraPdf[] = [];
    html
      .split('<page ')
      .slice(1)
      .forEach((pagina, indice) => {
        for (const coincidencia of pagina.matchAll(
          /<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="[\d.]+">([^<]*)<\/word>/g,
        )) {
          palabras.push({
            pagina: indice + 1,
            xMin: Number(coincidencia[1]),
            yMin: Number(coincidencia[2]),
            xMax: Number(coincidencia[3]),
            texto: coincidencia[4],
          });
        }
      });
    return palabras;
  } catch {
    return null;
  } finally {
    rmSync(carpeta, { recursive: true, force: true });
  }
}

/** Pone las filas en la sección de ese número, cada persona del departamento dueño. */
function conFilas(
  matriz: MatrizCompuesta,
  numero: number,
  filas: FilaMatriz[],
): void {
  const indice = matriz.secciones.findIndex(
    (s) => s.formulario.numero === numero,
  );
  const dueno = matriz.secciones[indice].formulario.rolDueno;
  const propias = filas.map((f) => ({
    ...f,
    personal: f.personal.map((p) => ({ departamento: dueno, ...p })),
  }));
  matriz.secciones[indice] = {
    ...matriz.secciones[indice],
    filas: propias,
    operativos: propias.map((f) => ({ id: f.id, creadoPorRol: dueno })),
    bloques: bloquesDeFilas(propias, numero),
    ventana: null,
  } as unknown as (typeof matriz.secciones)[number];
}

/** El cuadro del 25/11 con los textos largos del caso. */
const matrizDel25 = (): MatrizCompuesta => {
  const matriz = matrizDel18();
  conFilas(matriz, 2, [
    fila(201, {
      identificador: 'OCPMO-001-25-NOV-2026',
      personal: [persona(201, 'VELASQUEZ ARIAS CHRISTIAN GUSTAVO', null)],
      puntoEncuentro: 'PMO Centro Histórico',
      tipoControl: 'CONTROL CONFORME A LAS COMPETENCIAS DE AMC',
      conductor: 'Jose Luis Sosa',
      placa: 'PMA-3370',
      estadoTransporte: 'ASIGNADO',
      estadoVisible: 'ASIGNADO',
    }),
  ]);
  conFilas(matriz, 7, [
    fila(701, {
      identificador: 'OC-002-25-NOV-2026',
      personal: [persona(701, 'CAIZA CHASIPANTA JUAN CARLOS', null)],
      puntoEncuentro: 'AZ Calderón',
      tipoControl: 'ACCIONES OPERATIVAS Y DE CONTROL EN EL DMQ',
      instituciones: ['Administración Seguridad'],
      alertas: ALERTAS_DAF,
    }),
    fila(702, {
      identificador: 'OC-003-25-NOV-2026',
      personal: [
        persona(702, 'MARTINEZ CORDERO BRYAN ALEXANDER', '0989801469'),
      ],
      puntoEncuentro: 'Ingreso de la Estación El Recreo',
      tipoControl: 'CONTROL ESPACIO PÚBLICO (TODAS LAS FACULTADES)',
      instituciones: ['SecretaríaMetropolitanaDeSeguridadYGobernabilidad'],
      alertas: ALERTAS_DAF,
    }),
  ]);
  return matriz;
};

describe('htmlDeMatriz · columnas corregidas (2026-11-24)', () => {
  const html = htmlDeMatriz(matrizDel25(), null).html;

  it('los anchos de la referencia suman 100 % y el encabezado dice «Institución»', () => {
    const anchos = [...html.matchAll(/<col style="width:([\d.]+)%">/g)].map(
      (c) => Number(c[1]),
    );
    expect(anchos).toEqual([12, 5.5, 13, 6.5, 6.5, 8.5, 11, 9, 7, 6, 6, 9]);
    expect(anchos.reduce((suma, ancho) => suma + ancho, 0)).toBeCloseTo(100);
    expect(html).toContain('<th>Institución</th>');
    expect(html).not.toContain('<th>Inst.</th>');
  });

  it('cada formulario va en su propio tbody: franja y filas juntas', () => {
    // 1 (OCF-001), 2 (OCPMO), 4 (OCECU) y 7 (OC-002 y OC-003).
    expect(html.match(/<tbody class="fg"><tr class="band">/g)).toHaveLength(4);
  });

  it('un formulario que no cabe en una página no se agrupa: si no, dejaría la anterior en blanco', () => {
    const matriz = matrizDel25();
    conFilas(
      matriz,
      1,
      Array.from({ length: 30 }, (_, i) =>
        fila(400 + i, {
          identificador: `OCF-${String(i + 1).padStart(3, '0')}-25-NOV-2026`,
          personal: [persona(400 + i, `PERSONA ${i + 1}`, '0991234567')],
        }),
      ),
    );
    const conLargo = htmlDeMatriz(matriz, null).html;

    expect(conLargo).toContain(
      '<tbody><tr class="band"><td colspan="12" style="--c:#a7cbcb">',
    );
    expect(conLargo.match(/<tbody class="fg">/g)).toHaveLength(3);
  });

  it('«Asignado» en verde y «Pendiente» en naranja; «Propios medios» sin distintivo (D1 = A)', () => {
    expect(html).toContain('<span class="est ok">Asignado</span>');
    expect(html).toContain('<span class="est">Pendiente</span>');
    expect(html).not.toContain('<span class="est">Propios medios</span>');
  });
});

conChromium(
  'exportarMatriz · columnas corregidas en el PDF (2026-11-24)',
  () => {
    jest.setTimeout(120_000);

    /** El borde izquierdo de cada columna: el inicio de su encabezado en la página. */
    const bordes = (palabras: PalabraPdf[], pagina: number) => {
      const del = (titulo: string) =>
        palabras.find((p) => p.pagina === pagina && p.texto === titulo)?.xMin ??
        NaN;
      return {
        horario: del('HORARIO'),
        tipo: del('TIPO'),
        institucion: del('INSTITUCIÓN'),
        conductor: del('CONDUCTOR'),
      };
    };
    /** Las palabras del PDF que son pedazos (3+ letras) de un texto, partido o no. */
    const pedazosDe = (palabras: PalabraPdf[], texto: string) =>
      palabras.filter((p) => {
        const limpio = p.texto.replace(/[-‐]$/, '');
        return limpio.length >= 3 && texto.includes(limpio);
      });

    it('los textos largos y la institución sin espacios quedan dentro de su columna', async () => {
      const palabras = palabrasDelPdf(
        await exportarMatriz(matrizDel25()),
        'matriz-2026-11-25.pdf',
      );
      if (palabras === null) return;
      const col = bordes(palabras, 1);
      expect(col.institucion).toBeGreaterThan(col.tipo);
      expect(col.conductor).toBeGreaterThan(col.institucion);

      for (const institucion of [
        'Administración Seguridad',
        'SecretaríaMetropolitanaDeSeguridadYGobernabilidad',
      ]) {
        const pedazos = pedazosDe(palabras, institucion);
        expect(pedazos.length).toBeGreaterThan(0);
        for (const pedazo of pedazos) {
          expect(pedazo.xMin).toBeGreaterThanOrEqual(col.institucion - 1);
          expect(pedazo.xMax).toBeLessThan(col.conductor);
        }
      }
      for (const tipo of [
        'ACCIONES OPERATIVAS Y DE CONTROL EN EL DMQ',
        'CONTROL ESPACIO PÚBLICO (TODAS LAS FACULTADES)',
      ]) {
        const pedazos = pedazosDe(palabras, tipo).filter(
          (p) => p.xMin >= col.tipo - 1 && p.xMin < col.conductor,
        );
        expect(pedazos.length).toBeGreaterThan(0);
        for (const pedazo of pedazos) {
          expect(pedazo.xMax).toBeLessThan(col.institucion);
        }
      }
    });

    it('«OCPMO-001-25-NOV-2026» no invade Horario', async () => {
      const palabras = palabrasDelPdf(
        await exportarMatriz(matrizDel25()),
        'matriz-2026-11-25-id.pdf',
      );
      if (palabras === null) return;
      const id = palabras.find((p) => p.texto === 'OCPMO-001-25-NOV-2026');
      expect(id).toBeDefined();
      expect(id?.xMax ?? Infinity).toBeLessThan(
        bordes(palabras, id?.pagina ?? 1).horario,
      );
    });

    it.each([16, 19, 22])(
      'con %i operativos antes, la franja del siguiente formulario nunca queda sola al pie',
      async (cuantos) => {
        const matriz = matrizDel25();
        conFilas(
          matriz,
          1,
          Array.from({ length: cuantos }, (_, i) =>
            fila(300 + i, {
              identificador: `OCF-${String(i + 1).padStart(3, '0')}-25-NOV-2026`,
              personal: [persona(300 + i, `PERSONA ${i + 1}`, '0991234567')],
            }),
          ),
        );

        const palabras = palabrasDelPdf(
          await exportarMatriz(matriz),
          `matriz-franjas-${cuantos}.pdf`,
        );
        if (palabras === null) return;
        // La franja del 2 y la del 7: en su página, debajo, al menos un identificador de sus filas.
        for (const [inicio, prefijo] of [
          ['PUNTO', 'OCPMO-'],
          ['INTERVENCIONES', 'OC-'],
        ] as const) {
          const franja = palabras.find((p) => p.texto === inicio);
          expect(franja).toBeDefined();
          if (!franja) continue;
          const debajo = palabras.some(
            (p) =>
              p.pagina === franja.pagina &&
              p.yMin > franja.yMin &&
              p.texto.startsWith(prefijo),
          );
          expect(debajo).toBe(true);
        }
      },
    );
  },
);
