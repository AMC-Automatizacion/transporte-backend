/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Matriz consolidada
 * Archivo: contraste-color.ts
 * Responsabilidad: Elegir tinta blanca o negra sobre el color de un formulario.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-17
 *
 * Vivía en `exportador-matriz.ts`, el generador PDFKit retirado el 2026-11-17. Lo sigue usando el
 * Excel (`libro-cuadro-xlsx.ts`) para la tinta de la franja de cada formulario.
 *
 * La fórmula es la luminancia relativa habitual; PV-23 —la verificación formal de contraste— sigue
 * pendiente.
 */

/** `#a7cbcb` → `#000000`; `#1f4e79` → `#ffffff`. Un color mal formado da negro. */
export function contrasteSobre(color: string): string {
  const hex = color.replace('#', '');

  if (hex.length !== 6) return '#000000';

  const rojo = Number.parseInt(hex.slice(0, 2), 16);
  const verde = Number.parseInt(hex.slice(2, 4), 16);
  const azul = Number.parseInt(hex.slice(4, 6), 16);

  const luminancia = (0.299 * rojo + 0.587 * verde + 0.114 * azul) / 255;

  return luminancia > 0.6 ? '#000000' : '#ffffff';
}
