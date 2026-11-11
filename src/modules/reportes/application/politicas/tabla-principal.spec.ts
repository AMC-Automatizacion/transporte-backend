/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Reportes · generador
 * Archivo: tabla-principal.spec.ts
 * Responsabilidad: Fijar el grano y los valores de la tabla de cada reporte, y la proyección en orden.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-10
 */

import { columnasElegidas } from './catalogo-reporte';
import type { RegistroDelReporte } from './reporte-operativos';
import {
  estadoDelTransporte,
  filasOperativos,
  filasPersonal,
  filasTransporte,
  filasZonas,
  proyectar,
  textoDeGuarda,
  type DetalleCodigo,
} from './tabla-principal';

const registro = (
  parcial: Partial<RegistroDelReporte>,
): RegistroDelReporte => ({
  fecha: '2026-11-10',
  formularioId: 5,
  departamento: 'DMIP_INSPECCIONES',
  codigos: 1,
  adicional: false,
  pideVehiculo: true,
  propiosMedios: false,
  tipoTransporte: 'COMPLETO',
  asignado: false,
  personas: new Set([1, 2]),
  operativoIds: [10],
  ...parcial,
});

const detalle = (parcial: Partial<DetalleCodigo>): DetalleCodigo => ({
  id: 10,
  identificador: 'REACD-001',
  horaInicio: '08:00',
  horaFin: '12:00',
  punto: 'Parque El Ejido',
  tipoControl: 'Ventas ambulantes',
  conductor: null,
  placa: null,
  zonas: ['Zonal Centro'],
  ...parcial,
});

const FORMULARIOS = [
  {
    id: 5,
    numero: 5,
    codigo: 'REACD',
    nombre: 'PATRULLA',
    departamento: 'DMIP_INSPECCIONES' as const,
  },
];

describe('tabla de Operativos: una fila por registro', () => {
  it('una patrulla con dos códigos es una sola fila con ambos identificadores', () => {
    const [fila, ...resto] = filasOperativos({
      registros: [registro({ operativoIds: [10, 11], codigos: 2 })],
      detalles: [
        detalle({}),
        detalle({
          id: 11,
          identificador: 'REACD-002',
          zonas: ['Zonal Norte'],
          conductor: 'Pedro Ruiz',
          placa: 'PEA1234',
        }),
      ],
      formularios: FORMULARIOS,
    });
    expect(resto).toEqual([]);
    expect(fila).toMatchObject({
      identificador: 'REACD-001, REACD-002',
      fecha: '10/11/2026',
      formulario: '5 · REACD',
      departamento: 'DMIP Inspecciones',
      horario: '08:00–12:00',
      personal: 2,
      zonal: 'Zonal Centro, Zonal Norte',
      conductor: 'Pedro Ruiz',
      placa: 'PEA1234',
      transporte: 'Completo',
      estado: 'Pendiente',
    });
  });

  it('ordena por fecha y, en el día, por identificador', () => {
    const filas = filasOperativos({
      registros: [
        registro({ fecha: '2026-11-11', operativoIds: [10] }),
        registro({ fecha: '2026-11-10', operativoIds: [11] }),
      ],
      detalles: [detalle({}), detalle({ id: 11, identificador: 'REACD-009' })],
      formularios: FORMULARIOS,
    });
    expect(filas.map((f) => f.identificador)).toEqual([
      'REACD-009',
      'REACD-001',
    ]);
  });

  it('el estado del transporte se dice con palabras', () => {
    expect(
      estadoDelTransporte(registro({ tipoTransporte: 'PROPIOS_MEDIOS' })),
    ).toBe('No pide vehículo');
    expect(estadoDelTransporte(registro({ propiosMedios: true }))).toBe(
      'Propios medios (DAF)',
    );
    expect(estadoDelTransporte(registro({ asignado: true }))).toBe('Asignado');
  });
});

describe('tablas de Personal, Transporte y Zonas', () => {
  it('Personal suma los días de ausencia y nunca trae cédula', () => {
    const [fila] = filasPersonal({
      porPersona: [
        {
          id: 7,
          nombre: 'PÉREZ JUAN',
          cargo: null,
          area: 'GENERAL',
          operativos: 3,
          horas: 12.25,
          promedioSemanal: 0.8,
          nivelCarga: 'BAJA',
        },
      ],
      ausencias: new Map([[7, 2]]),
    });
    expect(fila).toEqual({
      persona: 'PÉREZ JUAN',
      cargo: '—',
      area: 'Inspector General - DMIP',
      operativos: 3,
      horas: 12.3,
      nivelCarga: 'Baja',
      ausencias: 2,
    });
  });

  it('Transporte cuenta los operativos atendidos por registro y la última guarda', () => {
    const [fila] = filasTransporte({
      porVehiculo: [
        {
          placa: 'PEA1234',
          conductor: 'Pedro Ruiz',
          conductores: 2,
          traslados: 3,
          diasConSalida: 1,
          horas: 6.5,
          excedeJornada: false,
          hojasEmitidas: 1,
          hojasTotal: 2,
          hojaRuta: 'PENDIENTE',
        },
      ],
      tramos: [10, 11, 12].map((operativoId, i) => ({
        id: i,
        fecha: '2026-11-10',
        tipo: 'COMPLETO',
        horaInicio: '08:00',
        horaFin: '09:00',
        operativoId,
        conductorId: 1,
        conductor: 'Pedro Ruiz',
        vehiculoId: 1,
        placa: 'PEA1234',
        compartidoConTramoId: null,
      })),
      // 10 y 11 son la misma patrulla: un operativo atendido; 12 es otro.
      registros: [
        registro({ operativoIds: [10, 11] }),
        registro({ operativoIds: [12] }),
      ],
      guardas: [
        {
          placa: 'PEA1234',
          fecha: '2026-11-09',
          tipo: 'GARAJE',
          domicilio: false,
          ubicacion: 'Bodega',
        },
        {
          placa: 'PEA1234',
          fecha: '2026-11-10',
          tipo: null,
          domicilio: true,
          ubicacion: null,
        },
      ],
    });
    expect(fila).toEqual({
      placa: 'PEA1234',
      conductor: 'Pedro Ruiz (+1)',
      traslados: 3,
      horas: 6.5,
      operativosAtendidos: 2,
      hojaRuta: '1 de 2 emitidas',
      guardaFinal: 'Domicilio · 10/11/2026',
    });
    expect(textoDeGuarda(undefined)).toBe('—');
  });

  it('Zonas incluye las zonales sin operativos y los formularios que las atienden', () => {
    const filas = filasZonas({
      reporte: {
        indicadores: {} as never,
        porZonal: [
          {
            zonaId: 1,
            zona: 'Zonal Norte',
            operativos: 1,
            personas: 2,
            pct: 100,
          },
        ],
        zonasSinOperativos: [{ zonaId: 2, zona: 'Zonal Sur' }],
        sinZonal: 0,
      },
      registros: [registro({ operativoIds: [10] })],
      cobertura: [{ operativoId: 10, zonaId: 1 }],
      formularios: FORMULARIOS,
      sectores: new Map([
        [1, 'NORTE'],
        [2, null],
      ]),
    });
    expect(filas).toEqual([
      {
        zonal: 'Zonal Norte',
        sector: 'Norte',
        operativos: 1,
        personas: 2,
        pct: 100,
        formularios: '5',
      },
      {
        zonal: 'Zonal Sur',
        sector: '—',
        operativos: 0,
        personas: 0,
        pct: 0,
        formularios: '—',
      },
    ]);
  });

  it('proyectar deja solo las columnas elegidas, en su orden', () => {
    const columnas = columnasElegidas('zonas', ['pct', 'zonal']);
    expect(
      proyectar([{ zonal: 'Norte', pct: 40, operativos: 3 }], columnas),
    ).toEqual([[40, 'Norte']]);
  });
});
