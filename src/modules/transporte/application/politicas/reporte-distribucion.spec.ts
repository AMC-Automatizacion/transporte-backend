/**
 * App: Transporte
 * Módulo: Transporte (DAF)
 * Feature: Planificar el día · Reporte de distribución
 * Archivo: reporte-distribucion.spec.ts
 * Responsabilidad: Fijar el modelo del reporte de distribución y el Excel que se dibuja con él:
 *   título, grupos, colores, filas de día y noche, cambio de custodio, taller en amarillo y una hoja
 *   por día en el Excel del mes.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-12-02
 */

import * as ExcelJS from 'exceljs';

import {
  htmlDistribucion,
  libroDistribucion,
} from '../exportador-distribucion';
import {
  armarDistribucion,
  tituloDistribucion,
  type EntradaDistribucion,
} from './reporte-distribucion';

/**
 * La jornada de prueba del 03/12/2026: Vinueza (día) y Domínguez (noche) en la misma PMA-7893;
 * Castro (día) en la PMA-7056 que deja en Calderón; Ruiz (noche) en la PMA-7898; la PMA-7901 en
 * taller; la PMA-9211 del supervisor; la PMA-3370 durmió en Matriz.
 */
const jornada = (
  cambios: Partial<EntradaDistribucion> = {},
): EntradaDistribucion => ({
  fecha: '2026-12-03',
  conductores: [
    { id: 1, nombre: 'VINUEZA CHRISTIAN', sector: 'SUR', turno: 'DIA' },
    {
      id: 2,
      nombre: 'DOMINGUEZ TAPIA JOSE STALIN',
      sector: 'SUR',
      turno: 'NOCHE',
    },
    {
      id: 3,
      nombre: 'CASTRO CEDEÑO MARCOS XAVIER',
      sector: 'NORTE',
      turno: 'DIA',
    },
    {
      id: 4,
      nombre: 'RUIZ ZAMBRANO ESTEBAN ANDRES',
      sector: 'SUR',
      turno: 'ECU_NOCHE',
    },
    { id: 5, nombre: 'SIN ASIGNAR HOY', sector: 'CENTRO', turno: 'DIA' },
  ],
  operativos: [
    {
      identificador: 'OCF-001',
      zonal: 'Eloy Alfaro',
      horaInicio: '09:00',
      horaFin: '13:00',
      cubierto: true,
      tramos: [{ conductorId: 1, vehiculoId: 13 }],
    },
    {
      identificador: 'OCF-002',
      zonal: 'Eloy Alfaro',
      horaInicio: '14:00',
      horaFin: '16:30',
      cubierto: true,
      tramos: [{ conductorId: 1, vehiculoId: 13 }],
    },
    {
      identificador: 'OCECU-001',
      zonal: 'ECU noche',
      horaInicio: '18:00',
      horaFin: '01:00',
      cubierto: true,
      tramos: [{ conductorId: 2, vehiculoId: 13 }],
    },
    {
      identificador: 'OCPMO-001',
      zonal: 'Zonal Choco Andino',
      horaInicio: '08:00',
      horaFin: '12:00',
      cubierto: true,
      tramos: [{ conductorId: 3, vehiculoId: 14 }],
    },
    {
      identificador: 'OCPMO-002',
      zonal: 'PMO Plaza Cumbaya',
      horaInicio: '21:00',
      horaFin: '02:00',
      cubierto: true,
      tramos: [{ conductorId: 4, vehiculoId: 15 }],
    },
    {
      identificador: 'OCL-001',
      zonal: 'La Mariscal',
      horaInicio: '10:00',
      horaFin: '12:00',
      cubierto: false,
      tramos: [{ conductorId: null, vehiculoId: null }],
    },
  ],
  vehiculos: [
    { id: 13, placa: 'PMA-7893', enTaller: false, conductorDelDiaId: 1 },
    { id: 14, placa: 'PMA-7056', enTaller: false, conductorDelDiaId: 3 },
    { id: 15, placa: 'PMA-7898', enTaller: false, conductorDelDiaId: 4 },
    { id: 16, placa: 'PMA-7901', enTaller: true, conductorDelDiaId: null },
    { id: 17, placa: 'PMA-9211', enTaller: false, conductorDelDiaId: null },
    { id: 18, placa: 'PMA-3370', enTaller: false, conductorDelDiaId: null },
  ],
  guardas: [
    { vehiculoId: 14, tipo: 'GARAJE', ubicacion: 'Calderón' },
    { vehiculoId: 15, tipo: 'DOMICILIO', ubicacion: null },
  ],
  amaneceEn: new Map([[18, 'Matriz']]),
  notas: [
    {
      id: 1,
      tipo: 'CITA',
      conductor: 'DOMINGUEZ TAPIA JOSE STALIN',
      placa: 'PMA-7550',
      detalle: 'Cita Ambacar 08:00',
    },
    {
      id: 2,
      tipo: 'NOTA',
      conductor: null,
      placa: null,
      detalle: 'Cumplir con el checklist.',
    },
  ],
  supervisor: { nombre: 'Pablo Osorio / Gabriel Ruiz', placa: 'PMA-9211' },
  horarios: { dia: '08H00 - 16H30', noche: '17H30 A 02H00' },
  ...cambios,
});

describe('armarDistribucion', () => {
  it('el título dice el día, la fecha y el mes en mayúsculas', () => {
    expect(tituloDistribucion('2026-12-03')).toBe(
      'DISTRIBUCIÓN PERSONAL - VEHICULAR JUEVES 03 DE DICIEMBRE 2026',
    );
  });

  it('una placa de día y de noche va en la misma fila con el cambio de custodio', () => {
    const modelo = armarDistribucion(jornada());
    const relevo = modelo.filas.find((f) => f.cambioCustodio !== null);
    expect(relevo?.dia?.conductor).toBe('Vinueza Christian');
    expect(relevo?.noche?.conductor).toBe('Dominguez Tapia Jose Stalin');
    expect(relevo?.coordinacion).toEqual({
      texto: 'COORDINAR RECEPCIÓN CONFORME ASIGNACIÓN',
      custodio: true,
    });
    expect(relevo?.cambioCustodio).toBe(
      'ENTREGA A DOMINGUEZ TAPIA JOSE STALIN',
    );
    // La actividad: la zonal y debajo sus horarios, uno por línea.
    expect(relevo?.dia?.actividad).toEqual([
      'ELOY ALFARO',
      '09H00 A 13H00',
      '14H00 A 16H30',
    ]);
  });

  it('la actividad nombra la zonal sin «Zonal»', () => {
    const castro = armarDistribucion(jornada()).filas.find(
      (f) => f.dia?.placa === 'PMA-7056',
    );
    expect(castro?.dia?.actividad).toEqual(['CHOCO ANDINO', '08H00 A 12H00']);
  });

  it('la coordinación dice el garaje del paso 3; fuera de garaje, «/ PARQUEADERO SEGURO»', () => {
    const modelo = armarDistribucion(jornada());
    const castro = modelo.filas.find(
      (f) => f.dia?.conductor === 'Castro Cedeño Marcos Xavier',
    );
    expect(castro?.coordinacion).toEqual({
      texto: 'DEJAR VEHÍCULO EN CALDERÓN',
      custodio: false,
    });
    // Ruiz (noche) ocupa la columna de la noche de la fila de Castro, que no tenía relevo.
    expect(castro?.noche?.conductor).toBe('Ruiz Zambrano Esteban Andres');
    // El de Ruiz queda fuera de garaje, pero la coordinación de esa fila es la del día.
    const soloNoche = armarDistribucion(
      jornada({ conductores: jornada().conductores.filter((c) => c.id === 4) }),
    ).filas[0];
    expect(soloNoche.coordinacion?.texto).toBe(
      'DEJAR VEHÍCULO EN DOMICILIO / PARQUEADERO SEGURO',
    );
  });

  it('sin asignar: taller, supervisor y donde durmió; total de vehículos activos', () => {
    const modelo = armarDistribucion(jornada());
    expect(modelo.sinAsignar).toEqual([
      { placa: 'PMA-3370', ubicacion: 'MATRIZ', taller: false },
      { placa: 'PMA-9211', ubicacion: 'SUPERVISOR', taller: false },
      { placa: 'PMA-7901', ubicacion: 'TALLER', taller: true },
    ]);
    expect(modelo.totalVehiculos).toBe(6);
    expect(modelo.supervisor).toEqual({
      nombre: 'PABLO OSORIO / GABRIEL RUIZ',
      placa: 'PMA-9211',
    });
  });

  it('citas, notas y operativos sin cubrir; quien no sale no aparece', () => {
    const modelo = armarDistribucion(jornada());
    expect(modelo.citas).toEqual([
      {
        conductor: 'Dominguez Tapia Jose Stalin',
        detalle: 'PMA-7550 - Cita Ambacar 08:00',
      },
    ]);
    expect(modelo.notas).toEqual(['Cumplir con el checklist.']);
    expect(modelo.sinCubrir).toEqual(['OCL-001 · LA MARISCAL · 10H00 A 12H00']);
    expect(JSON.stringify(modelo.filas)).not.toContain('Sin Asignar Hoy');
  });

  it('el supervisor SIN_CONFIGURAR se imprime como «—»', () => {
    const modelo = armarDistribucion(
      jornada({
        supervisor: { nombre: 'SIN_CONFIGURAR', placa: 'SIN_CONFIGURAR' },
      }),
    );
    expect(modelo.supervisor).toEqual({ nombre: '—', placa: '—' });
  });
});

describe('Excel de la distribución', () => {
  const leer = async (contenido: Buffer) => {
    const libro = new ExcelJS.Workbook();
    await libro.xlsx.load(contenido);
    return libro;
  };
  const relleno = (hoja: ExcelJS.Worksheet, dir: string) =>
    (hoja.getCell(dir).fill as ExcelJS.FillPattern | undefined)?.fgColor?.argb;

  it('título combinado, grupos con sus colores, encabezados y filas esperadas', async () => {
    const libro = await leer(
      await libroDistribucion([armarDistribucion(jornada())]),
    );
    const hoja = libro.getWorksheet('3 DICIEMBRE') as ExcelJS.Worksheet;
    expect(hoja).toBeDefined();
    expect(hoja.getCell('B2').value).toBe(
      'DISTRIBUCIÓN PERSONAL - VEHICULAR JUEVES 03 DE DICIEMBRE 2026',
    );
    expect(hoja.getCell('B2').isMerged).toBe(true);
    expect(hoja.getCell('K2').master.address).toBe('B2');
    expect(hoja.getCell('B3').value).toBe('TURNO DÍA');
    expect(relleno(hoja, 'B3')).toBe('009BC2E6');
    expect(hoja.getCell('F3').value).toBe('INFORMACIÓN A CONSIDERAR');
    expect(hoja.getCell('H3').value).toBe('TURNO NOCHE');
    expect(relleno(hoja, 'H3')).toBe('00D0CECE');
    expect(
      ['B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K'].map(
        (c) => hoja.getCell(`${c}4`).value,
      ),
    ).toEqual([
      'CONDUCTOR',
      'DOMICILIO',
      'PLACA VEHÍCULO',
      'ACTIVIDAD',
      'COORDINACIÓN',
      'CAMBIO DE CUSTODIO',
      'CONDUCTOR',
      'DOMICILIO',
      'PLACA VEHÍCULO',
      'ACTIVIDAD',
    ]);
    expect(hoja.getColumn(2).width).toBe(26);
    expect(hoja.getColumn(11).width).toBe(30);
    expect(hoja.getCell('B5').font?.name).toBe('Calibri');
    expect(relleno(hoja, 'B5')).toBe('00DDEBF7');
    expect(relleno(hoja, 'H5')).toBe('00D0CECE');
  });

  it('la placa de día y noche genera el cambio de custodio en naranja y la guarda en verde', async () => {
    const libro = await leer(
      await libroDistribucion([armarDistribucion(jornada())]),
    );
    const hoja = libro.getWorksheet('3 DICIEMBRE') as ExcelJS.Worksheet;
    const filas = [5, 6];
    const custodio = filas.find(
      (f) =>
        hoja.getCell(`G${f}`).value === 'ENTREGA A DOMINGUEZ TAPIA JOSE STALIN',
    );
    expect(custodio).toBeDefined();
    expect(hoja.getCell(`F${custodio}`).value).toBe(
      'COORDINAR RECEPCIÓN CONFORME ASIGNACIÓN',
    );
    expect(relleno(hoja, `F${custodio}`)).toBe('00FFC000');
    expect(hoja.getCell(`G${custodio}`).font?.bold).toBe(true);
    const guarda = filas.find(
      (f) => hoja.getCell(`F${f}`).value === 'DEJAR VEHÍCULO EN CALDERÓN',
    );
    expect(relleno(hoja, `F${guarda}`)).toBe('00A9D08E');
  });

  it('los vehículos en taller salen en amarillo y el total al final', async () => {
    const libro = await leer(
      await libroDistribucion([armarDistribucion(jornada())]),
    );
    const hoja = libro.getWorksheet('3 DICIEMBRE') as ExcelJS.Worksheet;
    let taller = 0;
    let total = 0;
    hoja.eachRow((fila, n) => {
      if (fila.getCell(9).value === 'TALLER') taller = n;
      if (fila.getCell(8).value === 'TOTAL') total = n;
    });
    expect(taller).toBeGreaterThan(0);
    expect(relleno(hoja, `I${taller}`)).toBe('00FFFF00');
    expect(hoja.getCell(`I${total}`).value).toBe('6 VEHÍCULOS');
  });

  it('el Excel del mes tiene una hoja por día', async () => {
    const libro = await leer(
      await libroDistribucion([
        armarDistribucion(jornada({ fecha: '2026-12-03' })),
        armarDistribucion(jornada({ fecha: '2026-12-04' })),
      ]),
    );
    expect(libro.worksheets.map((h) => h.name)).toEqual([
      '3 DICIEMBRE',
      '4 DICIEMBRE',
    ]);
  });

  it('el HTML del PDF lleva el mismo título y escapa el texto', () => {
    const html = htmlDistribucion(
      armarDistribucion(
        jornada({
          notas: [
            {
              id: 9,
              tipo: 'NOTA',
              conductor: null,
              placa: null,
              detalle: '<b>ojo</b>',
            },
          ],
        }),
      ),
    );
    expect(html).toContain(
      'DISTRIBUCIÓN PERSONAL - VEHICULAR JUEVES 03 DE DICIEMBRE 2026',
    );
    expect(html).toContain('&lt;b&gt;ojo&lt;/b&gt;');
    expect(html).toContain('SIN CUBRIR');
  });
});
