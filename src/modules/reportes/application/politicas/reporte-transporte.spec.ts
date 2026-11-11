/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Reportes
 * Archivo: reporte-transporte.spec.ts
 * Responsabilidad: Fijar las solicitudes (una por registro) y la fila por placa: jornada D8 y hojas.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-09
 */

import { huellaDeTramos } from '../../../transporte/application/politicas/hoja-ruta-emision';
import type { RegistroDelReporte } from './reporte-operativos';
import {
  componerReporteTransporte,
  lapsoDelDia,
  type TramoDelReporte,
} from './reporte-transporte';

const registro = (
  parcial: Partial<RegistroDelReporte>,
): RegistroDelReporte => ({
  fecha: '2026-11-10',
  formularioId: 1,
  departamento: 'DMIP_OPERATIVOS',
  codigos: 1,
  adicional: false,
  pideVehiculo: true,
  propiosMedios: false,
  tipoTransporte: 'COMPLETO',
  asignado: false,
  personas: new Set([1]),
  operativoIds: [1],
  ...parcial,
});

let id = 100;
const tramo = (parcial: Partial<TramoDelReporte>): TramoDelReporte => ({
  id: id++,
  fecha: '2026-11-10',
  tipo: 'COMPLETO',
  horaInicio: '08:00',
  horaFin: '12:00',
  operativoId: 1,
  conductorId: 7,
  conductor: 'CONDUCTOR UNO',
  vehiculoId: 3,
  placa: 'PMA-3370',
  compartidoConTramoId: null,
  ...parcial,
});

const BASE = {
  registrosAnteriores: [],
  emisiones: [],
  inicioJornada: '05:00',
  maxJornadaHoras: 10,
};

describe('reporte de transporte', () => {
  it('cuenta una solicitud por registro: la patrulla con tres códigos es UNA', () => {
    const reporte = componerReporteTransporte({
      ...BASE,
      registros: [
        registro({ codigos: 3, operativoIds: [1, 2, 3], asignado: true }),
        registro({ operativoIds: [4] }),
        registro({
          operativoIds: [5],
          pideVehiculo: false,
          tipoTransporte: 'PROPIOS_MEDIOS',
        }),
        registro({
          operativoIds: [6],
          pideVehiculo: false,
          tipoTransporte: 'OTRA_INSTITUCION',
        }),
        // Pide vehículo, pero la DAF lo dejó en «Propios medios»: no es solicitud.
        registro({ operativoIds: [7], propiosMedios: true }),
      ],
      tramos: [],
    });
    expect(reporte.indicadores.solicitudes.valor).toBe(2);
    expect(reporte.indicadores.asignadas.valor).toBe(1);
    expect(reporte.indicadores.pendientes.valor).toBe(1);
    expect(reporte.indicadores.sinVehiculoDaf.valor).toBe(3);
    expect(reporte.propiosMedios).toBe(2);
    expect(reporte.otraInstitucion).toBe(1);
  });

  it('la jornada es el lapso del primer al último tramo, también de noche (D8)', () => {
    expect(
      lapsoDelDia(
        [
          { horaInicio: '06:00', horaFin: '07:00' },
          { horaInicio: '16:00', horaFin: '17:00' },
        ],
        '05:00',
      ),
    ).toBe(11 * 60);
    expect(
      lapsoDelDia([{ horaInicio: '22:00', horaFin: '02:00' }], '05:00'),
    ).toBe(4 * 60);
  });

  it('una fila por placa: la jornada más larga de un día, la tarea incluida, y si excede el tope', () => {
    const reporte = componerReporteTransporte({
      ...BASE,
      registros: [registro({ operativoIds: [1], asignado: true })],
      tramos: [
        tramo({ fecha: '2026-11-10', horaInicio: '06:00', horaFin: '07:00' }),
        tramo({ fecha: '2026-11-10', horaInicio: '16:00', horaFin: '17:30' }),
        // La tarea (sin operativo) alarga la jornada de ese día, pero no es un traslado del alcance.
        tramo({
          fecha: '2026-11-10',
          operativoId: null,
          tipo: 'TAREA',
          horaInicio: '18:00',
          horaFin: '19:00',
        }),
        tramo({ fecha: '2026-11-11', horaInicio: '08:00', horaFin: '09:00' }),
      ],
    });
    expect(reporte.porVehiculo).toHaveLength(1);
    expect(reporte.porVehiculo[0]).toMatchObject({
      placa: 'PMA-3370',
      traslados: 3,
      diasConSalida: 2,
      horas: 13,
      excedeJornada: true,
      hojasTotal: 2,
      hojasEmitidas: 0,
      hojaRuta: 'PENDIENTE',
    });
  });

  it('la hoja cuenta como emitida solo si la huella sigue siendo la guardada', () => {
    const tramos = [tramo({ fecha: '2026-11-10' })];
    const reporte = componerReporteTransporte({
      ...BASE,
      registros: [registro({ operativoIds: [1] })],
      tramos,
      emisiones: [
        { fecha: '2026-11-10', conductorId: 7, huella: huellaDeTramos(tramos) },
      ],
    });
    expect(reporte.porVehiculo[0]).toMatchObject({
      hojasEmitidas: 1,
      hojasTotal: 1,
      hojaRuta: 'EMITIDA',
    });
  });

  it('una placa que solo sirvió a formularios fuera del alcance no aparece', () => {
    const reporte = componerReporteTransporte({
      ...BASE,
      registros: [registro({ operativoIds: [1] })],
      tramos: [tramo({ operativoId: 99 })],
    });
    expect(reporte.porVehiculo).toEqual([]);
  });
});
