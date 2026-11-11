/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Órdenes de servicio · plantilla configurable
 * Archivo: filas-operativos.spec.ts
 * Responsabilidad: Fijar las filas del Apartado Cuarto: control, punto, conductor y placa de la DAF,
 *                  y la foto de una vigente con fecha, funcionario y teléfono congelados.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-11
 */

import type { AsignacionParaMemorando } from '../infrastructure/orden-servicio.repository';
import { filasDeOperativos } from './orden-servicio.service';

const asignacion = (operativo: Record<string, unknown> = {}) =>
  ({
    horaInicio: '08:00',
    horaFin: '16:00',
    operativo: {
      identificador: 'OCPMO-001',
      horaInicio: '08:00',
      horaFin: '16:00',
      tipoTransporte: 'COMPLETO',
      zonales: [{ zonal: { nombre: 'Zonal Norte' } }],
      instituciones: [{ institucion: { nombre: 'Policía Nacional' } }],
      puntoEncuentro: { nombre: 'Parque El Ejido' },
      puntoLibre: null,
      tipoControl: { nombre: 'CONTROL DE COMERCIO' },
      tiposControl: [],
      tipoLibre: null,
      conductor: null,
      vehiculo: null,
      ...operativo,
    },
  }) as unknown as AsignacionParaMemorando;

describe('filasDeOperativos', () => {
  it('lleva control, punto e institución del operativo; sin asignación, conductor y placa vacíos («Por asignar» en el PDF)', () => {
    const [fila] = filasDeOperativos([asignacion()]);
    expect(fila).toMatchObject({
      identificador: 'OCPMO-001',
      zonal: 'Zonal Norte',
      control: 'CONTROL DE COMERCIO',
      punto: 'Parque El Ejido',
      institucion: 'Policía Nacional',
      conductor: '',
      placa: '',
    });
    expect(fila.funcionario).toBeUndefined();
  });

  it('con la asignación de la DAF, su conductor y su placa', () => {
    const [fila] = filasDeOperativos([
      asignacion({
        conductor: { nombreCompleto: 'VIVANCO JORGE' },
        vehiculo: { placa: 'PMA-7892' },
      }),
    ]);
    expect(fila).toMatchObject({
      conductor: 'VIVANCO JORGE',
      placa: 'PMA-7892',
    });
  });

  it('otra institución o propios medios lo dicen, porque la DAF no asigna', () => {
    expect(
      filasDeOperativos([
        asignacion({ tipoTransporte: 'OTRA_INSTITUCION' }),
      ])[0],
    ).toMatchObject({ conductor: 'Otra institución', placa: 'No se activa' });
    expect(
      filasDeOperativos([asignacion({ tipoTransporte: 'PROPIOS_MEDIOS' })])[0],
    ).toMatchObject({ conductor: 'Propios medios', placa: 'No se activa' });
  });

  it('el punto capturado como adicional se usa si no hay punto del catálogo', () => {
    expect(
      filasDeOperativos([
        asignacion({ puntoEncuentro: null, puntoLibre: 'Esquina de prueba' }),
      ])[0].punto,
    ).toBe('Esquina de prueba');
  });

  it('la FOTO de una vigente congela fecha, funcionario y teléfono', () => {
    const [fila] = filasDeOperativos([asignacion()], {
      nombre: 'PÉREZ JUAN',
      telefono: '0999999999',
      fechaEmision: '15/11/2026',
    });
    expect(fila).toMatchObject({
      fecha: '15/11/2026',
      funcionario: 'PÉREZ JUAN',
      telefono: '0999999999',
    });
  });
});
