/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Jornada del día (P-13)
 * Archivo: exportador-jornada-xlsx.spec.ts
 * Responsabilidad: Fijar lo propio del libro de la jornada sobre el generador común de la Matriz.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-12
 *
 * Lo común (fórmulas, combinaciones, alertas) lo fija `exportador-matriz-xlsx.spec.ts`. Aquí, lo
 * que solo tiene la jornada: Perfil, ventana y Alcance en el encabezado, la marca de la franja, el
 * cargo bajo el nombre, el aviso de composición y las columnas Cargo y Editable de Datos.
 */

import * as ExcelJS from 'exceljs';

import {
  exportarJornadaXlsx,
  notaDeComposicion,
} from './exportador-jornada-xlsx';
import type { FilaJornada } from './filas-jornada';
import type { JornadaCompuesta, SeccionJornada } from './jornada.service';

const persona = (
  funcionarioId: number,
  nombre: string,
  cargo: string | null,
  telefono: string | null = null,
) => ({
  funcionarioId,
  nombre,
  telefono,
  cargo,
  esResponsable: false,
  horaInicio: '08:00',
  horaFin: '16:00',
});

const fila = (id: number, parcial: Partial<FilaJornada> = {}): FilaJornada =>
  ({
    id,
    identificador: `IGECU-00${id}-13-NOV-2026`,
    grupoRegistro: 'patrulla-1',
    esLote: true,
    esZonaPrincipal: null,
    esAdicional: false,
    origen: null,
    horario: '08H00 A 16H00',
    personal: [persona(id, `INSPECTOR ${id}`, null)],
    zonales: ['DMQ'],
    puntoEncuentro: 'AMC Matriz',
    tipoControl: 'ALERTAS ECU 911',
    instituciones: ['AMC'],
    conductor: null,
    placa: null,
    observaciones: [],
    notas: [],
    estadoTransporte: 'PENDIENTE',
    estadoVisible: 'PENDIENTE',
    tipoTransporte: 'COMPLETO',
    esNocturno: false,
    areasPendientesDelRol: [],
    composicionPorInformar: [],
    alertas: [],
    ...parcial,
  }) as FilaJornada;

const seccion = (
  numero: number,
  puedeEditarPersonal: boolean,
): SeccionJornada =>
  ({
    formulario: {
      numero,
      codigo: `F${numero}`,
      nombre: `FORMULARIO ${numero}`,
      colorFondo: '#F7CACA',
      colorNombre: 'rosado',
    },
    responsable: 'DMIP · Inspecciones Técnicas y Generales',
    acceso: 'ESCRITURA',
    areasDelRol: [],
    puedeEditarPersonal,
    operativos: [],
    evidencia: null,
  }) as unknown as SeccionJornada;

const JORNADA = {
  cuadro: {
    ordenTrabajo: 'AMC-2026-11-13',
    nroSemana: 46,
    anioSemana: 2026,
    estado: 'BORRADOR',
  },
  fechaNatural: 'viernes 13 de noviembre de 2026',
  secciones: [],
  totales: { operativos: 0, alertas: 0, formulariosSinCarga: 0 },
} as unknown as JornadaCompuesta;

const CONTEXTO = {
  perfil: 'DMIP · Unidad de Operativos',
  ventana: 'ventana activa hasta 14H21',
  editables: 2,
  visibles: 3,
  nombre: 'De La Guerra Portugal Lider Franklin',
  // 15:34 UTC = 10:34 en Quito.
  exportadoEn: new Date('2026-11-13T15:34:00.000Z'),
};

const leer = async (
  secciones: { seccion: SeccionJornada; filas: FilaJornada[] }[],
): Promise<ExcelJS.Workbook> => {
  const libro = new ExcelJS.Workbook();
  const buffer = await exportarJornadaXlsx(JORNADA, secciones, CONTEXTO);
  await libro.xlsx.load(buffer as unknown as ArrayBuffer);
  return libro;
};

const hoja = (libro: ExcelJS.Workbook, nombre: string): ExcelJS.Worksheet => {
  const encontrada = libro.getWorksheet(nombre);
  if (!encontrada) throw new Error(`Falta la hoja ${nombre}`);
  return encontrada;
};

const patrulla = () => [
  fila(1, {
    personal: [
      persona(1, 'MARTINEZ CORDERO BRYAN ALEXANDER', 'Inspector Notificador'),
    ],
    composicionPorInformar: ['TECNICO'],
    notas: [
      {
        id: 'n1',
        tipo: 'NOTA',
        texto: 'Pruebas',
        autor: 'De La Guerra Portugal Lider Franklin',
        fecha: '2026-11-12T14:45:00.000Z',
        operativoRelacionadoId: null,
      },
    ],
  }),
  fila(2, { composicionPorInformar: ['TECNICO'] }),
];

describe('notaDeComposicion', () => {
  it('dice las áreas que faltan como la pantalla, en singular o plural', () => {
    expect(notaDeComposicion(['TECNICO'])).toBe(
      'Sin Inspector Técnico - DMIP. Puede agregarlo si corresponde.',
    );
    expect(notaDeComposicion(['GENERAL', 'TECNICO'])).toBe(
      'Sin Inspector General - DMIP, Inspector Técnico - DMIP. Puede agregarlos si corresponde.',
    );
    expect(notaDeComposicion([])).toBeNull();
  });
});

describe('exportarJornadaXlsx', () => {
  it('el horario sale «20H00 a 04H00», sin AM/PM ni «+1 día» (2026-12-04)', async () => {
    const libro = await leer([
      {
        seccion: seccion(5, true),
        filas: [
          fila(1, {
            horario: '20H00 A 04H00',
            personal: [
              {
                ...persona(1, 'INSPECTOR 1', null),
                horaInicio: '20:00',
                horaFin: '04:00',
              },
            ],
          }),
          // Sin personal, la fila usa el horario del operativo.
          fila(2, { horario: '20H00 A 04H00', personal: [] }),
        ],
      },
    ]);
    const textos: string[] = [];
    hoja(libro, 'Jornada').eachRow((filaHoja) =>
      filaHoja.eachCell((celda) => textos.push(celda.text)),
    );

    expect(textos).toContain('20H00 a 04H00');
    expect(textos.some((texto) => /\+1 d[ií]a|\bAM\b|\bPM\b/.test(texto))).toBe(
      false,
    );
  });

  it('hojas Resumen, Jornada y Datos; título con el perfil', async () => {
    const libro = await leer([
      { seccion: seccion(5, true), filas: patrulla() },
    ]);

    expect(libro.worksheets.map((h) => h.name)).toEqual([
      'Resumen',
      'Jornada',
      'Datos',
    ]);
    expect(hoja(libro, 'Resumen').getCell('A1').text).toBe(
      'RESUMEN · JORNADA DEL DÍA AMC-2026-11-13 · DMIP UNIDAD DE OPERATIVOS',
    );
    expect(hoja(libro, 'Jornada').getCell('A2').text).toBe('JORNADA DEL DÍA');
  });

  it('encabezado con Perfil, estado y ventana, Alcance y quién exportó; tabla en la fila 8', async () => {
    const jornada = hoja(
      await leer([{ seccion: seccion(5, true), filas: patrulla() }]),
      'Jornada',
    );

    expect(jornada.getCell('A4').text).toBe('Perfil');
    expect(jornada.getCell('B4').text).toBe('DMIP · Unidad de Operativos');
    expect(jornada.getCell('E4').text).toBe('Estado del cuadro');
    expect(jornada.getCell('F4').text).toBe(
      'Borrador · ventana activa hasta 14H21',
    );
    expect(jornada.getCell('I4').text).toBe('Alcance');
    expect(jornada.getCell('J4').text).toBe('2 de 3 formularios editables');
    expect(jornada.getCell('B5').text).toBe(
      'De La Guerra Portugal Lider Franklin',
    );
    expect(jornada.getCell('F5').text).toBe('13/11/2026 10:34');
    expect(jornada.getCell('A6').text).toBe('Resumen');
    expect(jornada.getCell('A8').text).toBe('IDENTIFICADOR');
    expect(jornada.views[0]).toMatchObject({ xSplit: 1, ySplit: 8 });
    expect(jornada.pageSetup.printTitlesRow).toBe('8:8');
    expect(jornada.headerFooter.oddFooter).toBe(
      '&L&8SIGOC · Jornada del Día AMC-2026-11-13 · DMIP Unidad de Operativos&R&8Página &P de &N',
    );
  });

  it('la franja dice si el personal es editable o solo lectura', async () => {
    const jornada = hoja(
      await leer([
        { seccion: seccion(5, true), filas: patrulla() },
        { seccion: seccion(6, false), filas: [] },
      ]),
      'Jornada',
    );

    expect(jornada.getCell('H9').text).toBe(
      'DMIP · Inspecciones Técnicas y Generales · 1 operativo · Rosado · personal editable',
    );
    expect(jornada.getCell('H12').text).toBe(
      'DMIP · Inspecciones Técnicas y Generales · 0 operativos · Rosado · solo lectura',
    );
  });

  it('el cargo va bajo el nombre en 8 pt gris; sin cargo, solo el nombre', async () => {
    const jornada = hoja(
      await leer([{ seccion: seccion(5, true), filas: patrulla() }]),
      'Jornada',
    );
    const conCargo = jornada.getCell('C10').value as ExcelJS.CellRichTextValue;

    expect(conCargo.richText.map((t) => t.text)).toEqual([
      'MARTINEZ CORDERO BRYAN ALEXANDER\n',
      'Inspector Notificador',
    ]);
    expect(conCargo.richText[1].font).toMatchObject({ size: 8, name: 'Arial' });
    expect(conCargo.richText[1].font?.color?.argb).toBe('FF5A6D99');
    expect(jornada.getCell('C11').value).toBe('INSPECTOR 2');
  });

  it('Observaciones abre con el aviso de composición y sigue con las notas', async () => {
    const libro = await leer([
      { seccion: seccion(5, true), filas: patrulla() },
    ]);

    expect(hoja(libro, 'Jornada').getCell('L10').text).toBe(
      'ⓘ Sin Inspector Técnico - DMIP. Puede agregarlo si corresponde.\nPruebas · De La Guerra Portugal Lider Franklin · 12/11 09h45',
    );
    expect(hoja(libro, 'Datos').getCell('S2').text).toBe(
      'ⓘ Sin Inspector Técnico - DMIP. Puede agregarlo si corresponde. · Pruebas · De La Guerra Portugal Lider Franklin · 12/11 09h45',
    );
  });

  it('Datos suma Cargo y Editable, y el Resumen cuenta con las columnas corridas', async () => {
    const libro = await leer([
      { seccion: seccion(5, true), filas: patrulla() },
      {
        seccion: seccion(6, false),
        filas: [
          fila(9, {
            grupoRegistro: 'otra',
            personal: [persona(9, 'X', null, '099')],
          }),
        ],
      },
    ]);
    const datos = hoja(libro, 'Datos');

    expect(datos.getCell('I1').text).toBe('Cargo');
    expect(datos.getCell('J1').text).toBe('Teléfono');
    expect(datos.getCell('T1').text).toBe('Editable');
    expect(datos.getCell('I2').text).toBe('Inspector Notificador');
    expect(datos.getCell('T2').text).toBe('Sí');
    expect(datos.getCell('T4').text).toBe('No');

    const resumen = hoja(libro, 'Resumen');
    const sinTelefono = resumen.getCell('D4').value as ExcelJS.CellFormulaValue;
    expect(sinTelefono.formula).toBe(
      'COUNTIFS(Datos!$A$2:$A$4,5,Datos!$J$2:$J$4,"Sin teléfono")',
    );
    expect(sinTelefono.result).toBe(2);
    const alerta = resumen.getCell('E4').value as ExcelJS.CellFormulaValue;
    expect(alerta.formula).toContain('Datos!$R$2:$R$4="Sí"');
    const pendientes = resumen.getCell('F4').value as ExcelJS.CellFormulaValue;
    expect(pendientes.formula).toContain('Datos!$Q$2:$Q$4="Pendiente"');
    expect(pendientes.result).toBe(1);
  });

  it('la leyenda dice que solo aparecen los formularios del departamento', async () => {
    const jornada = hoja(
      await leer([{ seccion: seccion(5, true), filas: patrulla() }]),
      'Jornada',
    );

    // 8 encabezado, 9 franja, 10-11 la patrulla, 12 en blanco, 13 la leyenda.
    expect(jornada.getCell('A13').text).toContain(
      'Solo aparecen los formularios en los que su departamento participa.',
    );
  });
});
