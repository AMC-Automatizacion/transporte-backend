/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Órdenes de servicio
 * Archivo: formato-orden.spec.ts
 * Responsabilidad: Fijar quién emite órdenes y qué formato toca a cada área.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-10-27
 */
import { AreaPersonal, RolDepartamental } from '@prisma/client';

import {
  avisoSinFormato,
  emiteOrdenes,
  esDepartamentoFormato,
  formatoDelArea,
} from './formato-orden';

describe('formato-orden (2026-10-27)', () => {
  it('solo la Dirección emite: un solo lugar decide', () => {
    expect(
      emiteOrdenes([RolDepartamental.DAF, RolDepartamental.DIRECTOR]),
    ).toBe(true);
    for (const rol of [
      RolDepartamental.DMIP_OPERATIVOS,
      RolDepartamental.DMIP_INSPECCIONES,
      RolDepartamental.DMIT_INSTRUCTOR,
      RolDepartamental.DAF,
      RolDepartamental.ADMINISTRADOR,
    ]) {
      expect(emiteOrdenes([rol])).toBe(false);
    }
  });

  it('el formato sale del ÁREA de la persona', () => {
    expect(formatoDelArea(AreaPersonal.INSTRUCCION)).toBe(
      RolDepartamental.DMIT_INSTRUCTOR,
    );
    expect(formatoDelArea(AreaPersonal.OPERATIVOS)).toBe(
      RolDepartamental.DMIP_OPERATIVOS,
    );
    expect(formatoDelArea(AreaPersonal.GENERAL)).toBe(
      RolDepartamental.DMIP_INSPECCIONES,
    );
    expect(formatoDelArea(AreaPersonal.TECNICO)).toBe(
      RolDepartamental.DMIP_INSPECCIONES,
    );
  });

  it('solo los tres departamentos tienen formato', () => {
    expect(esDepartamentoFormato('DMIT_INSTRUCTOR')).toBe(true);
    expect(esDepartamentoFormato('DMIP_OPERATIVOS')).toBe(true);
    expect(esDepartamentoFormato('DMIP_INSPECCIONES')).toBe(true);
    expect(esDepartamentoFormato('DAF')).toBe(false);
    expect(esDepartamentoFormato('cualquier-cosa')).toBe(false);
  });

  it('el aviso nombra el formato que falta', () => {
    expect(avisoSinFormato(AreaPersonal.TECNICO)).toBe(
      'No hay formato de orden para DMIP · Inspecciones Técnicas y Generales. Configúrelo en Editar plantilla.',
    );
  });
});
