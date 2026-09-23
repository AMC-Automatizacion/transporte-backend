/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Órdenes de servicio
 * Archivo: exportador-orden-memorando.ts
 * Responsabilidad: Imprimir la Orden de Servicio en formato memorando, dirigido por plantilla.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-09-15
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 * DIRIGIDO POR PLANTILLA. Los apartados NO están cableados aquí.
 *
 * La Dirección edita una plantilla única (añadir, quitar, reordenar apartados y cambiar sus
 * textos). Este exportador solo RENDERIZA la lista de apartados que recibe, ya con sus
 * tokens `{{...}}` sustituidos por el servicio. El membrete, el encabezado (memorando, PARA)
 * y el cierre (firma, NUT) son la tramoya institucional; el cuerpo editable son los
 * apartados.
 *
 * Sigue siendo por persona (RN-51): el apartado de tipo `operativos` enumera los operativos
 * de ESA persona, que llegan en `datos.operativos`.
 * ═══════════════════════════════════════════════════════════════════════════════
 */

import type {
  Content,
  ContentTable,
  TableCell,
  TDocumentDefinitions,
} from 'pdfmake/interfaces';

import {
  generarDocumento,
  HAY_LOGOTIPO,
  RUTA_LOGOTIPO,
} from './motor-documento';
import { TINTA } from './identidad-institucional';

/** Marcador de un dato que el sistema no conoce todavía. Se completa en el editor o a mano. */
export const HUECO = 'XXXX';

/** Cómo se pinta el contenido de un apartado. */
export type TipoApartado = 'texto' | 'lista' | 'campos' | 'operativos';

/**
 * Un apartado de la plantilla. `contenido` admite tokens `{{...}}` (para `texto`, `lista` y
 * `campos`). El tipo `operativos` ignora el contenido: pinta la tabla de operativos.
 * En `campos`, cada línea es `Etiqueta: valor`. En `lista`, cada línea es una viñeta.
 */
export interface Apartado {
  id: string;
  titulo: string;
  tipo: TipoApartado;
  contenido: string;
}

/** Un operativo de la persona, tal como se lista en el apartado de operativos. */
export interface OperativoDeOrden {
  identificador: string;
  horario: string;
  zonal: string;
}

/** Todo lo que el memorando necesita. Los huecos llegan como `HUECO`. */
export interface DatosOrdenMemorando {
  numeroMemorando: string;
  ciudadFecha: string;
  para: { nombre: string; cargo: string; dependencia: string };
  numeroOrden: string;
  fechaEmision: string;
  direccionResponsable: string;
  operativos: OperativoDeOrden[];
  firmante: { nombre: string; cargo: string; dependencia: string };
  nut: string;
  elaboradoPor: string;
  siglasUnidad: string;
  /** El cuerpo editable: apartados YA resueltos (tokens sustituidos por el servicio). */
  apartados: Apartado[];
}

// ─────────────────────── Plantilla por omisión ───────────────────────
// Es la que se siembra la primera vez. Transcrita del modelo institucional; las referencias
// variables van como tokens `{{...}}` (datos del sistema) o como huecos `XXXX`.

export const APARTADOS_POR_DEFECTO: Apartado[] = [
  {
    id: 'primero',
    titulo: 'APARTADO PRIMERO',
    tipo: 'campos',
    contenido:
      'Fecha de emisión: {{fechaEmision}}\n' +
      'Dirección/Unidad responsable de la ejecución: {{direccionResponsable}}\n' +
      'Funcionarios responsables: Verificar apartado 4.',
  },
  {
    id: 'segundo',
    titulo: 'APARTADO SEGUNDO · Fundamento legal y competencia',
    tipo: 'texto',
    contenido:
      'La Dirección Metropolitana de Inspección de la AMC es responsable de programar y ' +
      'disponer las inspecciones generales y técnicas, así como de elaborar y ejecutar el ' +
      'cuadro de operativos de control con la participación de los funcionarios ' +
      'instructores. Mediante Memorando Nro. {{numeroMemorando}}, la Dirección asignó la ' +
      'validación del cuadro de programación operativa institucional y la emisión de la ' +
      'respectiva orden de servicio.',
  },
  {
    id: 'tercero',
    titulo: 'APARTADO TERCERO · Objeto de la orden de servicio',
    tipo: 'texto',
    contenido:
      'Garantizar el cumplimiento de la normativa metropolitana en materia de control ' +
      'urbano, licenciamiento y espacio público, mediante la ejecución de inspecciones y ' +
      'operativos en el Distrito Metropolitano de Quito, orientados a la detección y ' +
      'prevención de irregularidades.',
  },
  {
    id: 'cuarto',
    titulo: 'APARTADO CUARTO',
    tipo: 'operativos',
    contenido: '',
  },
  {
    id: 'quinto',
    titulo: 'APARTADO QUINTO · Disposiciones generales',
    tipo: 'lista',
    contenido:
      'La Dirección Metropolitana de Inspección, mediante la Resolución A002, tiene las ' +
      'facultades de programar y disponer la realización de las inspecciones generales y ' +
      'técnicas en el Distrito Metropolitano de Quito.\n' +
      'El equipo designado deberá ejecutar la acción de control conforme a la normativa y ' +
      'emitir el informe de verificación respectivo.\n' +
      'De ser necesario, se podrán adoptar medidas provisionales o cautelares (suspensión, ' +
      'clausura, retiro, etc.), de acuerdo con las competencias de la AMC.\n' +
      'El incumplimiento de esta orden será considerado falta administrativa.\n' +
      'El tratamiento de la información se rige por el artículo 6 de la Ley Orgánica de ' +
      'Transparencia y Acceso a la Información Pública.\n' +
      'Los funcionarios asignados no podrán ser modificados sin previa autorización.',
  },
];

// ─────────────────────── Estilos y bordes ───────────────────────

/** Borde completo en el azul de filete de la paleta. */
const BORDE_TABLA = {
  hLineWidth: () => 0.6,
  vLineWidth: () => 0.6,
  hLineColor: () => TINTA.filete,
  vLineColor: () => TINTA.filete,
  paddingLeft: () => 6,
  paddingRight: () => 6,
  paddingTop: () => 4,
  paddingBottom: () => 4,
};

/** Fila de título de apartado: ancho completo, centrada, sobre tinte institucional. */
function filaApartado(titulo: string): TableCell[] {
  return [
    {
      text: titulo,
      colSpan: 2,
      bold: true,
      alignment: 'center',
      fillColor: TINTA.reposo,
      color: TINTA.institucional,
      margin: [0, 1, 0, 1],
    },
    {},
  ];
}

/** Fila etiqueta (izquierda, negrita) → valor. */
function filaEtiquetaValor(etiqueta: string, valor: string): TableCell[] {
  return [
    { text: etiqueta, bold: true, alignment: 'left' },
    { text: valor, alignment: 'left' },
  ];
}

/** Fila con contenido a ancho completo (para textos largos y tablas anidadas). */
function filaAncho(contenido: Content): TableCell[] {
  return [{ stack: [contenido], colSpan: 2 } as TableCell, {} as TableCell];
}

/** El apartado de operativos: los de la persona en una tabla IDS · MEMORANDO · MOTIVO. */
function tablaOperativos(datos: DatosOrdenMemorando): Content {
  const encabezado = (texto: string): TableCell => ({
    text: texto,
    bold: true,
    alignment: 'center',
    fillColor: TINTA.reposo,
    color: TINTA.institucional,
  });

  const filas: TableCell[][] = datos.operativos.map((operativo) => [
    { text: operativo.identificador, alignment: 'left' },
    // MEMORANDO U OFICIO y MOTIVO EN BLANCO (decisión del negocio, 2026-09-15).
    { text: '' },
    { text: '' },
  ]);

  if (filas.length === 0) {
    filas.push([
      {
        text: 'Sin operativos asignados en la jornada.',
        colSpan: 3,
        alignment: 'center',
        italics: true,
      },
      {},
      {},
    ]);
  }

  const tabla: ContentTable = {
    table: {
      headerRows: 1,
      widths: ['*', '*', '*'],
      body: [
        [
          encabezado('IDS'),
          encabezado('MEMORANDO U OFICIO'),
          encabezado('MOTIVO'),
        ],
        ...filas,
      ],
    },
    layout: BORDE_TABLA,
    margin: [0, 4, 0, 0],
  };

  return { stack: [tabla] };
}

/** Convierte un apartado en las filas de la tabla del documento. */
function filasDeApartado(
  apartado: Apartado,
  datos: DatosOrdenMemorando,
): TableCell[][] {
  const filas: TableCell[][] = [filaApartado(apartado.titulo)];

  if (apartado.tipo === 'operativos') {
    filas.push(filaAncho(tablaOperativos(datos)));
    return filas;
  }

  if (apartado.tipo === 'lista') {
    const puntos = apartado.contenido
      .split('\n')
      .map((linea) => linea.trim())
      .filter((linea) => linea.length > 0);
    filas.push(filaAncho({ ul: puntos, alignment: 'justify' }));
    return filas;
  }

  if (apartado.tipo === 'campos') {
    for (const linea of apartado.contenido.split('\n')) {
      if (!linea.trim()) continue;
      const separador = linea.indexOf(':');
      if (separador === -1) {
        filas.push(filaAncho({ text: linea, alignment: 'left' }));
      } else {
        filas.push(
          filaEtiquetaValor(
            linea.slice(0, separador).trim(),
            linea.slice(separador + 1).trim(),
          ),
        );
      }
    }
    return filas;
  }

  // 'texto'
  filas.push(filaAncho({ text: apartado.contenido, alignment: 'justify' }));
  return filas;
}

// ─────────────────────── Documento ───────────────────────

/**
 * Cabecera de página (membrete): el logotipo institucional —el bloque completo Agencia · escudo ·
 * Quito— repetido en cada hoja, SELLADO con un filete institucional debajo.
 *
 * EL FILETE (2026-09-22) es lo que convierte el logotipo suelto en un membrete de carta oficial,
 * como el documento de resolución: cierra la banda superior en cada página. El logo mide 44.7 pt a
 * 200 de ancho, así que el membrete cabe holgado en el margen superior (92 pt) sin pisar el cuerpo.
 */
function membrete(): Content {
  const marca: Content = HAY_LOGOTIPO()
    ? {
        image: RUTA_LOGOTIPO,
        width: 200,
        alignment: 'center',
        margin: [0, 16, 0, 6],
      }
    : {
        text: 'AGENCIA METROPOLITANA DE CONTROL',
        bold: true,
        alignment: 'center',
        color: TINTA.institucional,
        margin: [0, 22, 0, 6],
      };

  // Filete a lo ancho del cuerpo (56 pt de margen a cada lado, igual que la caja del documento).
  const filete: Content = {
    table: {
      widths: ['*'],
      body: [[{ text: '', border: [false, false, false, true] }]],
    },
    layout: {
      hLineWidth: () => 0.8,
      hLineColor: () => TINTA.filete,
      paddingLeft: () => 0,
      paddingRight: () => 0,
      paddingTop: () => 0,
      paddingBottom: () => 0,
    },
    margin: [56, 0, 56, 0],
  };

  return { stack: [marca, filete] };
}

/** Compone el memorando y lo devuelve completo. */
export async function exportarOrdenMemorando(
  datos: DatosOrdenMemorando,
): Promise<Buffer> {
  const cuerpoTabla: TableCell[][] = [
    [
      {
        text: `ORDEN DE SERVICIO Nro. ${datos.numeroOrden}`,
        colSpan: 2,
        bold: true,
        alignment: 'center',
        fillColor: TINTA.reposo,
        color: TINTA.institucional,
      },
      {},
    ],
    ...datos.apartados.flatMap((apartado) => filasDeApartado(apartado, datos)),
  ];

  const content: Content[] = [
    {
      text: `Memorando Nro. ${datos.numeroMemorando}`,
      bold: true,
      alignment: 'right',
      margin: [0, 4, 0, 6],
    },
    {
      text: datos.ciudadFecha,
      bold: true,
      alignment: 'right',
      margin: [0, 0, 0, 14],
    },
    {
      columns: [
        { width: 70, text: 'PARA:', bold: true },
        {
          width: '*',
          stack: [
            { text: datos.para.nombre, bold: true },
            { text: datos.para.cargo },
            { text: datos.para.dependencia },
          ],
        },
      ],
      margin: [0, 0, 0, 8],
    },
    {
      columns: [
        { width: 70, text: 'ASUNTO:', bold: true },
        { width: '*', text: `Orden de Servicio Nro. ${datos.numeroOrden}` },
      ],
      margin: [0, 0, 0, 14],
    },
    {
      table: { widths: [200, '*'], body: cuerpoTabla },
      layout: BORDE_TABLA,
    },
    { text: 'Atentamente,', margin: [0, 22, 0, 30] },
    { text: '____________________________________', alignment: 'center' },
    { text: datos.firmante.nombre, bold: true, alignment: 'center' },
    { text: datos.firmante.cargo, alignment: 'center' },
    {
      text: datos.firmante.dependencia,
      alignment: 'center',
      margin: [0, 0, 0, 16],
    },
    { text: `NUT: ${datos.nut}`, margin: [0, 0, 0, 12] },
    {
      table: {
        widths: ['*', 120, 90],
        body: [
          [
            {
              text: 'Acción',
              bold: true,
              alignment: 'center',
              fillColor: TINTA.reposo,
              color: TINTA.institucional,
            },
            {
              text: 'Siglas Unidad',
              bold: true,
              alignment: 'center',
              fillColor: TINTA.reposo,
              color: TINTA.institucional,
            },
            {
              text: 'Fecha',
              bold: true,
              alignment: 'center',
              fillColor: TINTA.reposo,
              color: TINTA.institucional,
            },
          ],
          [
            { text: `Elaborado por: ${datos.elaboradoPor}` },
            { text: datos.siglasUnidad, alignment: 'center' },
            { text: datos.fechaEmision, alignment: 'center' },
          ],
        ],
      },
      layout: BORDE_TABLA,
      margin: [0, 4, 0, 0],
    },
  ];

  const definicion: TDocumentDefinitions = {
    pageSize: 'A4',
    pageMargins: [56, 92, 56, 56],
    defaultStyle: { font: 'Roboto', fontSize: 9 },
    info: {
      title: `Orden de servicio ${datos.numeroOrden}`,
      author: 'Agencia Metropolitana de Control',
      subject: 'Orden de servicio (memorando)',
    },
    header: () => membrete(),
    footer: (paginaActual: number, totalPaginas: number) => ({
      columns: [
        {
          width: '*',
          text: 'www.agenciadecontrol.quito.gob.ec  ·  Calles Alpallana E6-113 y Francisco Flor  ·  02395 2300',
          fontSize: 7,
          color: TINTA.apoyo,
          margin: [56, 0, 0, 0],
        },
        {
          width: 60,
          text: `${paginaActual}/${totalPaginas}`,
          fontSize: 7,
          color: TINTA.apoyo,
          alignment: 'right',
          margin: [0, 0, 56, 0],
        },
      ],
    }),
    content,
  };

  return generarDocumento(definicion);
}
