/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Formularios y catálogos
 * Archivo: reglas-formulario.spec.ts
 * Responsabilidad: Verificar qué acceso tiene cada rol sobre cada formulario.
 * Desarrollador: Steven Matute
 * Fecha: 2026-08-05
 */

import { RolDepartamental } from '@prisma/client';

import {
  accesoDe,
  leCorresponde,
  type PropiedadFormulario,
} from './reglas-formulario';

/** Formulario 1. Propiedad exclusiva de la Unidad de Operativos. */
const FIJOS: PropiedadFormulario = {
  rolDueno: RolDepartamental.DMIP_OPERATIVOS,
  rolCompartido: null,
};

/** Formulario 6. Inspecciones es dueño; Instrucción tiene un cupo de una persona. */
const REACCION_NOCTURNA: PropiedadFormulario = {
  rolDueno: RolDepartamental.DMIP_INSPECCIONES,
  rolCompartido: RolDepartamental.DMIT_INSTRUCTOR,
};

describe('accesoDe', () => {
  it('da ESCRITURA al rol dueño', () => {
    expect(accesoDe(FIJOS, RolDepartamental.DMIP_OPERATIVOS)).toBe('ESCRITURA');
  });

  it('da COMPARTIDO al rol con cupo, no ESCRITURA', () => {
    expect(accesoDe(REACCION_NOCTURNA, RolDepartamental.DMIT_INSTRUCTOR)).toBe(
      'COMPARTIDO',
    );
  });

  it('da LECTURA a un departamento ajeno', () => {
    expect(accesoDe(FIJOS, RolDepartamental.DMIT_INSTRUCTOR)).toBe('LECTURA');
  });

  it('da LECTURA a la DAF: escribe transporte, no la planificación', () => {
    expect(accesoDe(FIJOS, RolDepartamental.DAF)).toBe('LECTURA');
  });

  it('da LECTURA al Director', () => {
    expect(accesoDe(FIJOS, RolDepartamental.DIRECTOR)).toBe('LECTURA');
  });
});

describe('leCorresponde', () => {
  it('ofrece al departamento solo sus formularios', () => {
    expect(leCorresponde(FIJOS, RolDepartamental.DMIP_OPERATIVOS)).toBe(true);
    expect(leCorresponde(FIJOS, RolDepartamental.DMIP_INSPECCIONES)).toBe(
      false,
    );
    expect(leCorresponde(FIJOS, RolDepartamental.DMIT_INSTRUCTOR)).toBe(false);
  });

  it('ofrece el formulario compartido a quien tiene el cupo', () => {
    expect(
      leCorresponde(REACCION_NOCTURNA, RolDepartamental.DMIT_INSTRUCTOR),
    ).toBe(true);
  });

  it('ofrece los nueve a los roles transversales', () => {
    for (const rol of [
      RolDepartamental.DAF,
      RolDepartamental.DIRECTOR,
      RolDepartamental.ADMINISTRADOR,
    ]) {
      expect(leCorresponde(FIJOS, rol)).toBe(true);
      expect(leCorresponde(REACCION_NOCTURNA, rol)).toBe(true);
    }
  });
});
