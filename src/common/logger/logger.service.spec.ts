/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Trazabilidad
 * Archivo: logger.service.spec.ts
 * Responsabilidad: Verificar que los datos personales nunca salen en un registro.
 * Desarrollador: Steven Matute
 * Fecha: 2026-08-05
 *
 * Es la prueba que respalda la prohibición de FASE4 §12.4. No comprueba que el
 * programador recuerde no registrar un teléfono: comprueba que, aunque lo pase,
 * el servicio no lo emite.
 */

import { suprimirDatosPersonales } from './logger.service';

describe('suprimirDatosPersonales', () => {
  it('suprime el teléfono y la cédula', () => {
    const resultado = suprimirDatosPersonales({
      funcionarioId: 118,
      telefono: '98 514 4231',
      cedula: '1700000001',
    });
    expect(resultado).toEqual({
      funcionarioId: 118,
      telefono: '[suprimido]',
      cedula: '[suprimido]',
    });
  });

  it('suprime el contenido de la orden de servicio', () => {
    const resultado = suprimirDatosPersonales({
      ordenId: 12,
      datoAislado: { horario: '18H00 A 23H30', funcionario: 'YUNDA JESSICA' },
    });
    expect(resultado).toEqual({ ordenId: 12, datoAislado: '[suprimido]' });
  });

  it('suprime credenciales y tokens', () => {
    const resultado = suprimirDatosPersonales({
      token: 'abc',
      authorization: 'Bearer abc',
      password: 'x',
      clave: 'y',
    });
    expect(resultado).toEqual({
      token: '[suprimido]',
      authorization: '[suprimido]',
      password: '[suprimido]',
      clave: '[suprimido]',
    });
  });

  it('recorre objetos anidados', () => {
    const resultado = suprimirDatosPersonales({
      operativo: { id: 5120, responsable: { nombre: 'X', telefono: '099' } },
    });
    expect(resultado).toEqual({
      operativo: {
        id: 5120,
        responsable: { nombre: 'X', telefono: '[suprimido]' },
      },
    });
  });

  it('recorre arreglos', () => {
    const resultado = suprimirDatosPersonales([
      { cedula: '1' },
      { cedula: '2' },
    ]);
    expect(resultado).toEqual([
      { cedula: '[suprimido]' },
      { cedula: '[suprimido]' },
    ]);
  });

  it('deja intacto lo que no es sensible', () => {
    const resultado = suprimirDatosPersonales({
      operacion: 'POST /operativos',
      duracionMs: 42,
      estado: 201,
    });
    expect(resultado).toEqual({
      operacion: 'POST /operativos',
      duracionMs: 42,
      estado: 201,
    });
  });
});
