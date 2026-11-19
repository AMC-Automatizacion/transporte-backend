/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Matriz consolidada
 * Archivo: exportador-matriz-xlsx.spec.ts
 * Responsabilidad: Fijar el libro de la matriz: Resumen con fórmulas, Matriz combinada y Datos plana.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-11
 *
 * Se relee el libro generado con el mismo `exceljs`: probar contra `filasDelBloque` solamente
 * pasaría aunque las filas nunca llegaran a la hoja.
 */

import * as ExcelJS from 'exceljs';

import { bloquesDeFilas } from './agrupacion-matriz';
import { exportarMatrizXlsx } from './exportador-matriz-xlsx';
import { COLUMNAS_CUADRO, columnasDeDatos } from './libro-cuadro-xlsx';

const COLUMNAS_MATRIZ = COLUMNAS_CUADRO;
const COLUMNAS_DATOS = columnasDeDatos(false);
import type { FilaMatriz } from './filas-matriz';
import type {
  MatrizCompuesta,
  SeccionMatriz,
} from './matriz-consolidada.service';

type Persona = FilaMatriz['personal'][number];

const persona = (
  funcionarioId: number,
  nombre: string,
  telefono: string | null = '0991234567',
  horaInicio = '08:00',
  horaFin = '16:00',
): Persona => ({
  funcionarioId,
  nombre,
  telefono,
  cargo: null,
  esResponsable: false,
  horaInicio,
  horaFin,
});

const fila = (id: number, parcial: Partial<FilaMatriz> = {}): FilaMatriz =>
  ({
    id,
    identificador: `OCPMO-00${id}-13-NOV-2026`,
    grupoRegistro: `registro-${id}`,
    esLote: false,
    esZonaPrincipal: null,
    esAdicional: false,
    origen: null,
    horario: '08H00 A 16H00',
    personal: [persona(id, `PERSONA ${id}`)],
    zonales: ['Zonal Calderón'],
    puntoEncuentro: 'PMO Centro Histórico',
    tipoControl: 'CONTROL CONFORME A LAS COMPETENCIAS DE AMC',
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

const seccion = (
  numero: number,
  filas: FilaMatriz[],
  evidencia: SeccionMatriz['evidencia'] = null,
): SeccionMatriz =>
  ({
    formulario: {
      numero,
      codigo: `F${numero}`,
      nombre: `FORMULARIO ${numero}`,
      colorFondo: '#A7CBCB',
      colorAcento: '#000000',
      colorNombre: 'verde azulado',
    },
    responsable: 'DMIP · Unidad de Operativos',
    operativos: [],
    filas,
    bloques: bloquesDeFilas(filas, numero),
    evidencia,
  }) as unknown as SeccionMatriz;

const matrizCon = (secciones: SeccionMatriz[]): MatrizCompuesta =>
  ({
    cuadro: {
      ordenTrabajo: 'AMC-2026-11-13',
      fecha: new Date(Date.UTC(2026, 10, 13)),
      nroSemana: 46,
      anioSemana: 2026,
      estado: 'BORRADOR',
    },
    fechaNatural: 'viernes 13 de noviembre de 2026',
    secciones,
    totales: { operativos: 0, alertas: 0, formulariosSinCarga: 0 },
    flota: null,
    aprobaciones: [],
  }) as unknown as MatrizCompuesta;

const QUIEN = {
  nombre: 'De La Guerra Portugal Lider Franklin',
  rol: 'Dirección',
};
// 15:15 UTC = 10:15 en Quito.
const EXPORTADO = new Date('2026-11-12T15:15:00.000Z');

const leer = async (matriz: MatrizCompuesta): Promise<ExcelJS.Workbook> => {
  const libro = new ExcelJS.Workbook();
  const buffer = await exportarMatrizXlsx(matriz, QUIEN, EXPORTADO);
  await libro.xlsx.load(buffer as unknown as ArrayBuffer);
  return libro;
};

const hoja = (libro: ExcelJS.Workbook, nombre: string): ExcelJS.Worksheet => {
  const encontrada = libro.getWorksheet(nombre);
  if (!encontrada) throw new Error(`Falta la hoja ${nombre}`);
  return encontrada;
};

/** Una patrulla de tres personas del mismo registro, sin conductor ni placa. */
const patrulla = (): FilaMatriz[] =>
  [1, 2, 3].map((n) =>
    fila(10 + n, {
      identificador: `IGECU-00${n}-13-NOV-2026`,
      grupoRegistro: 'patrulla-1',
      esLote: true,
      personal: [persona(100 + n, `INSPECTOR ${n}`, null)],
      zonales: ['DMQ'],
      puntoEncuentro: 'AMC Matriz',
      tipoControl: 'ALERTAS ECU 911',
      alertas: ALERTAS_DAF,
      notas:
        n === 1
          ? [
              {
                id: 'n1',
                tipo: 'NOTA',
                texto: 'Pruebas',
                autor: 'De La Guerra Portugal Lider Franklin',
                fecha: '2026-11-12T14:45:00.000Z',
                operativoRelacionadoId: null,
              },
            ]
          : [],
    }),
  );

describe('exportarMatrizXlsx · el libro', () => {
  it('tres hojas en orden, Arial, y con todos los formularios una fila de Resumen por cada uno', async () => {
    const libro = await leer(
      matrizCon([
        seccion(1, []),
        seccion(2, [fila(1)]),
        seccion(5, patrulla()),
      ]),
    );

    expect(libro.worksheets.map((h) => h.name)).toEqual([
      'Resumen',
      'Matriz',
      'Datos',
    ]);
    const resumen = hoja(libro, 'Resumen');
    expect(resumen.getCell('A1').text).toBe(
      'RESUMEN · MATRIZ CONSOLIDADA AMC-2026-11-13',
    );
    expect(resumen.getCell('A3').text).toBe('TOTAL');
    expect(resumen.getCell('A4').text).toBe('1. FORMULARIO 1');
    expect(resumen.getCell('A6').text).toBe('5. FORMULARIO 5');
    expect(resumen.getCell('A4').font.name).toBe('Arial');
    expect(hoja(libro, 'Matriz').getCell('A2').font.name).toBe('Arial');
    expect(hoja(libro, 'Datos').getCell('B2').font.name).toBe('Arial');
  });

  it('Resumen: fórmulas sobre Datos, el agrupado cuenta como uno, y ceros como «–»', async () => {
    const libro = await leer(
      matrizCon([seccion(1, []), seccion(5, patrulla())]),
    );
    const resumen = hoja(libro, 'Resumen');

    const operativos = resumen.getCell('B5').value as ExcelJS.CellFormulaValue;
    expect(operativos.formula).toBe(
      'SUMPRODUCT((Datos!$A$2:$A$4=5)/COUNTIFS(Datos!$A$2:$A$4,Datos!$A$2:$A$4,Datos!$E$2:$E$4,Datos!$E$2:$E$4))',
    );
    expect(operativos.result).toBe(1);
    expect(
      (resumen.getCell('C5').value as ExcelJS.CellFormulaValue).result,
    ).toBe(3);
    expect(
      (resumen.getCell('D5').value as ExcelJS.CellFormulaValue).result,
    ).toBe(3);
    expect(
      (resumen.getCell('E5').value as ExcelJS.CellFormulaValue).result,
    ).toBe(1);
    expect(
      (resumen.getCell('F5').value as ExcelJS.CellFormulaValue).result,
    ).toBe(1);
    expect(resumen.getCell('B4').numFmt).toBe('0;-0;–');

    const total = resumen.getCell('B3').value as ExcelJS.CellFormulaValue;
    expect(total.formula).toBe('SUM(B4:B5)');
    expect(total.result).toBe(1);
    expect(resumen.getCell('A7').text).toContain('cuentan como uno');
  });

  it('Matriz: encabezado con cuadro, fecha, estado, quién y cuándo exportó, y resumen por fórmula', async () => {
    const libro = await leer(matrizCon([seccion(2, [fila(1)])]));
    const matriz = hoja(libro, 'Matriz');

    expect(matriz.getCell('A1').text).toBe(
      'AGENCIA METROPOLITANA DE CONTROL · DIRECCIÓN METROPOLITANA DE INSPECCIÓN',
    );
    expect(matriz.getCell('A2').text).toBe('MATRIZ CONSOLIDADA DEL DÍA');
    expect(matriz.getCell('B3').text).toBe('AMC-2026-11-13');
    expect(matriz.getCell('F3').text).toBe('Viernes 13 de noviembre de 2026');
    expect(matriz.getCell('J3').text).toBe('46 de 2026');
    expect(matriz.getCell('B4').text).toBe('Borrador');
    expect(matriz.getCell('F4').text).toBe(
      'De La Guerra Portugal Lider Franklin · Dirección',
    );
    expect(matriz.getCell('J4').text).toBe('12/11/2026 10:15');
    const resumen = matriz.getCell('B5').value as ExcelJS.CellFormulaValue;
    expect(resumen.formula).toContain('Resumen!B3');
    expect(resumen.result).toBe(
      '1 operativos · 1 personas · 0 con alerta logística · 1 pendientes de validar',
    );

    const encabezado = matriz.getRow(7);
    expect(
      COLUMNAS_MATRIZ.map((_, i) => encabezado.getCell(i + 1).text),
    ).toEqual([...COLUMNAS_MATRIZ]);
    expect(
      (encabezado.getCell(1).fill as ExcelJS.FillPattern).fgColor?.argb,
    ).toBe('FF20347D');
    expect(encabezado.getCell(1).font.color?.argb).toBe('FFFFFFFF');
  });

  it('Matriz: paneles fijos, A4 horizontal a una página de ancho, encabezado repetido y pie', async () => {
    const matriz = hoja(
      await leer(matrizCon([seccion(2, [fila(1)])])),
      'Matriz',
    );

    expect(matriz.views[0]).toMatchObject({
      state: 'frozen',
      xSplit: 1,
      ySplit: 7,
    });
    expect(matriz.pageSetup).toMatchObject({
      orientation: 'landscape',
      paperSize: 9,
      fitToWidth: 1,
      fitToHeight: 0,
      printTitlesRow: '7:7',
    });
    expect(matriz.headerFooter.oddFooter).toBe(
      '&L&8SIGOC · Matriz Consolidada AMC-2026-11-13&R&8Página &P de &N',
    );
  });

  it('un formulario sin operativos tiene su franja con «0 operativos»', async () => {
    const matriz = hoja(
      await leer(matrizCon([seccion(1, []), seccion(2, [fila(1)])])),
      'Matriz',
    );

    expect(matriz.getCell('A8').text).toBe('1. FORMULARIO 1');
    expect(matriz.getCell('H8').text).toBe(
      'DMIP · Unidad de Operativos · 0 operativos · Verde azulado',
    );
    expect(
      (matriz.getCell('A8').fill as ExcelJS.FillPattern).fgColor?.argb,
    ).toBe('FFA7CBCB');
    expect(matriz.getCell('A9').text).toBe('2. FORMULARIO 2');
    expect(matriz.getCell('H9').text).toContain('1 operativo ·');
    expect(matriz.getCell('A10').text).toBe('OCPMO-001-13-NOV-2026');
  });

  it('operativo agrupado: una fila por persona, identificador por fila y el resto combinado', async () => {
    const matriz = hoja(
      await leer(matrizCon([seccion(5, patrulla())])),
      'Matriz',
    );
    const combinadas = matriz.model.merges ?? [];

    // Franja en la 8; la patrulla en 9 a 11.
    expect(matriz.getCell('A9').text).toBe('IGECU-001-13-NOV-2026');
    expect(matriz.getCell('A10').text).toBe('IGECU-002-13-NOV-2026');
    expect(matriz.getCell('C11').text).toBe('INSPECTOR 3');
    for (const columna of ['B', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L']) {
      expect(combinadas).toContain(`${columna}9:${columna}11`);
    }
    for (const columna of ['A', 'C', 'D']) {
      expect(combinadas).not.toContain(`${columna}9:${columna}11`);
    }
    // Observaciones: las notas de la primera fila, con autor y fecha corta de Quito.
    expect(matriz.getCell('L9').text).toBe(
      'Pruebas · De La Guerra Portugal Lider Franklin · 12/11 09h45',
    );
    expect(
      (matriz.getCell('L9').fill as ExcelJS.FillPattern).fgColor?.argb,
    ).toBe('FFFFFBE6');
  });

  it('con horarios distintos en la patrulla, el horario va por persona (RN-66)', async () => {
    const filas = patrulla();
    filas[2] = {
      ...filas[2],
      personal: [persona(103, 'INSPECTOR 3', null, '09:00', '15:00')],
    };
    const matriz = hoja(await leer(matrizCon([seccion(5, filas)])), 'Matriz');

    expect(matriz.model.merges ?? []).not.toContain('B9:B11');
    expect(matriz.getCell('B11').text).toBe('09H00 a 15H00');
  });

  it('«Sin asignar» en conductor y placa: amarillo, borde ámbar y el motivo como comentario', async () => {
    const matriz = hoja(
      await leer(matrizCon([seccion(5, patrulla())])),
      'Matriz',
    );
    const conductor = matriz.getCell('I9');
    const placa = matriz.getCell('J9');

    expect(conductor.text).toBe('Sin asignar');
    expect((conductor.fill as ExcelJS.FillPattern).fgColor?.argb).toBe(
      'FFFFF2B3',
    );
    expect(conductor.border.left?.style).toBe('medium');
    expect(conductor.border.left?.color?.argb).toBe('FFE0A100');
    const nota = (celda: ExcelJS.Cell) =>
      typeof celda.note === 'string'
        ? celda.note
        : celda.note.texts?.map((t) => t.text).join('');
    expect(nota(conductor)).toBe(
      'La DAF todavía no ha asignado conductor a este operativo.',
    );
    expect(nota(placa)).toBe(
      'La placa del vehículo se completa junto con el conductor.',
    );
  });

  it('«Sin teléfono» en naranja cursiva y el estado Pendiente con su relleno', async () => {
    const matriz = hoja(
      await leer(matrizCon([seccion(5, patrulla())])),
      'Matriz',
    );

    expect(matriz.getCell('D9').text).toBe('Sin teléfono');
    expect(matriz.getCell('D9').font.italic).toBe(true);
    expect(matriz.getCell('D9').font.color?.argb).toBe('FFB5560F');
    expect(matriz.getCell('K9').text).toBe('Pendiente');
    expect(
      (matriz.getCell('K9').fill as ExcelJS.FillPattern).fgColor?.argb,
    ).toBe('FFFFF4EA');
  });

  it('la leyenda va al final, tras una fila en blanco', async () => {
    const matriz = hoja(
      await leer(matrizCon([seccion(2, [fila(1)])])),
      'Matriz',
    );

    // 7 encabezado, 8 franja, 9 la fila, 10 en blanco, 11 la leyenda.
    expect(matriz.getCell('A10').text).toBe('');
    expect(matriz.getCell('A11').text).toContain(
      'Celdas en amarillo con borde',
    );
  });

  it('Datos: tabla de Excel plana, con el id de grupo y la alerta logística', async () => {
    const libro = await leer(
      matrizCon([seccion(2, [fila(1)]), seccion(5, patrulla())]),
    );
    const datos = hoja(libro, 'Datos');

    expect(
      COLUMNAS_DATOS.map((_, i) => datos.getRow(1).getCell(i + 1).text),
    ).toEqual([...COLUMNAS_DATOS]);
    expect(datos.getTable('DatosMatriz')).toBeDefined();
    expect((datos.model.merges as string[] | undefined) ?? []).toHaveLength(0);
    expect(datos.rowCount).toBe(5);
    expect(datos.getCell('E2').text).toBe('OCPMO-001');
    expect(datos.getCell('E3').text).toBe('IGECU-001 a IGECU-003');
    expect(datos.getCell('E5').text).toBe('IGECU-001 a IGECU-003');
    expect(datos.getCell('Q2').text).toBe('No');
    expect(datos.getCell('Q3').text).toBe('Sí');
    expect(datos.getCell('D3').text).toBe('Verde azulado');
    expect(datos.getCell('A3').value).toBe(5);
  });

  it('sin operativos, Resumen escribe ceros sin fórmulas y Datos queda con su encabezado', async () => {
    const libro = await leer(matrizCon([seccion(1, [])]));

    expect(hoja(libro, 'Resumen').getCell('B4').value).toBe(0);
    expect(hoja(libro, 'Datos').getCell('A1').text).toBe('N.º formulario');
    expect(hoja(libro, 'Datos').rowCount).toBe(1);
  });
});
