/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Reportes · generador
 * Archivo: catalogo-reporte.spec.ts
 * Responsabilidad: Fijar el catálogo cerrado de columnas, sus por defecto y que nunca lleve datos de contacto.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-10
 */

import { TIPOS_REPORTE } from './alcance-reporte';
import {
  CATALOGO_REPORTES,
  columnasElegidas,
  columnasPorDefecto,
} from './catalogo-reporte';

describe('catálogo de columnas', () => {
  it('las por defecto son las de la referencia visual', () => {
    expect(columnasPorDefecto('operativos')).toEqual([
      'identificador',
      'fecha',
      'formulario',
      'personal',
      'zonal',
      'estado',
    ]);
    expect(columnasPorDefecto('personal')).toEqual([
      'persona',
      'cargo',
      'operativos',
      'horas',
      'nivelCarga',
    ]);
    expect(columnasPorDefecto('transporte')).toEqual([
      'placa',
      'conductor',
      'traslados',
      'horas',
      'hojaRuta',
    ]);
    expect(columnasPorDefecto('zonas')).toEqual([
      'zonal',
      'operativos',
      'personas',
      'pct',
    ]);
  });

  it.each(TIPOS_REPORTE)(
    'el catálogo de %s no tiene cédula, teléfono ni correo',
    (tipo) => {
      const textos = CATALOGO_REPORTES[tipo]
        .flatMap((c) => [c.clave, c.titulo])
        .join(' ')
        .toLowerCase();
      expect(textos).not.toMatch(/c[eé]dula|tel[eé]fono|correo|email/);
    },
  );

  it('respeta el orden pedido', () => {
    expect(
      columnasElegidas('zonas', ['pct', 'zonal']).map((c) => c.clave),
    ).toEqual(['pct', 'zonal']);
  });

  it('sin pedido, las por defecto', () => {
    expect(columnasElegidas('zonas', undefined).map((c) => c.clave)).toEqual(
      columnasPorDefecto('zonas'),
    );
  });

  it('vacía, desconocida o repetida es 400', () => {
    expect(() => columnasElegidas('zonas', [])).toThrow(
      'Elija al menos una columna.',
    );
    expect(() => columnasElegidas('personal', ['cedula'])).toThrow(
      'La columna «cedula» no existe en este reporte.',
    );
    expect(() => columnasElegidas('zonas', ['zonal', 'zonal'])).toThrow(
      'La columna «zonal» está repetida.',
    );
  });
});
