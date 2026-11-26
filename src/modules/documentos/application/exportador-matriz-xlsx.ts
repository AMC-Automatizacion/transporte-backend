/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Matriz consolidada
 * Archivo: exportador-matriz-xlsx.ts
 * Responsabilidad: Armar el libro de Excel de la matriz del día (Resumen, Matriz y Datos).
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-11
 *
 * Con el diseño de «Matriz_Consolidada_AMC-2026-11-13.xlsx» (2026-11-12). Las hojas, los colores y
 * las reglas los pone `libro-cuadro-xlsx.ts`, el mismo generador de la Jornada del Día; aquí solo
 * va lo propio de la matriz: su título, el encabezado con quién exportó y su leyenda.
 *
 * El PDF (`exportador-matriz.ts`) sigue siendo el documento que se archiva y se firma.
 */

import {
  conMayuscula,
  escribirLibroCuadro,
  fechaHoraLarga,
  LEYENDA_CUADRO,
  NOMBRE_ESTADO_CUADRO,
  TINTA_ESTADO_CUADRO,
  type DatoEncabezado,
  type LibroCuadro,
  type QuienExporta,
} from './libro-cuadro-xlsx';
import type { MatrizCompuesta } from './matriz-consolidada.service';

/** El libro de la matriz, sin escribir: lo que el generador común necesita. */
export function libroDeMatriz(
  matriz: MatrizCompuesta,
  quien: QuienExporta,
  exportadoEn: Date,
): LibroCuadro {
  const { cuadro } = matriz;
  return {
    ordenTrabajo: cuadro.ordenTrabajo,
    hojaCuadro: 'Matriz',
    titulo: 'MATRIZ CONSOLIDADA DEL DÍA',
    tituloResumen: `RESUMEN · MATRIZ CONSOLIDADA ${cuadro.ordenTrabajo}`,
    encabezado: [
      [
        ['Cuadro', cuadro.ordenTrabajo],
        ['Fecha', conMayuscula(matriz.fechaNatural)],
        ['Semana', `${cuadro.nroSemana} de ${cuadro.anioSemana}`],
      ],
      [
        [
          'Estado del cuadro',
          NOMBRE_ESTADO_CUADRO[cuadro.estado],
          TINTA_ESTADO_CUADRO,
        ],
        [
          'Exportado por',
          [quien.nombre, quien.rol].filter(Boolean).join(' · '),
        ],
        ['Exportado el', fechaHoraLarga(exportadoEn)],
      ],
      // La aprobación de cada departamento sujeto al flujo (2026-11-12).
      ...(matriz.aprobaciones.length > 0
        ? [
            [
              [
                'Aprobación',
                matriz.aprobaciones
                  .map((fila) => `${fila.departamentoNombre}: ${fila.texto}`)
                  .join(' · '),
              ] as DatoEncabezado,
            ],
          ]
        : []),
    ],
    pie: `SIGOC · Matriz Consolidada ${cuadro.ordenTrabajo}`,
    leyenda: LEYENDA_CUADRO,
    conCargo: false,
    secciones: matriz.secciones.map((seccion) => ({
      numero: seccion.formulario.numero,
      nombre: seccion.formulario.nombre,
      colorFondo: seccion.formulario.colorFondo,
      colorNombre: seccion.formulario.colorNombre,
      responsable: seccion.responsable,
      bloques: seccion.bloques,
    })),
  };
}

/**
 * Compone el libro y lo devuelve completo, listo para responder. `matriz` llega ya filtrada por
 * formulario (`MatrizConsolidadaService.exportar`).
 */
export function exportarMatrizXlsx(
  matriz: MatrizCompuesta,
  quien: QuienExporta,
  exportadoEn: Date = new Date(),
): Promise<Buffer> {
  return escribirLibroCuadro(libroDeMatriz(matriz, quien, exportadoEn));
}
