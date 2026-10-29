/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Órdenes de servicio
 * Archivo: departamento-formato.pipe.spec.ts
 * Responsabilidad: Fijar que la ruta de la plantilla solo admite los tres departamentos.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-10-27
 */
import { ValidacionError } from '../../../common/errors/errores-dominio';
import { DepartamentoFormatoPipe } from './departamento-formato.pipe';

describe('DepartamentoFormatoPipe', () => {
  const pipe = new DepartamentoFormatoPipe();

  it('deja pasar los tres departamentos con formato', () => {
    expect(pipe.transform('DMIT_INSTRUCTOR')).toBe('DMIT_INSTRUCTOR');
    expect(pipe.transform('DMIP_INSPECCIONES')).toBe('DMIP_INSPECCIONES');
  });

  it('otro valor responde 400 antes de tocar la base', () => {
    expect(() => pipe.transform('DAF')).toThrow(ValidacionError);
    expect(() => pipe.transform('1 OR 1=1')).toThrow(ValidacionError);
  });
});
