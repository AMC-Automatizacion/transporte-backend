/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Jornada del día (P-13)
 * Archivo: exportador-jornada-xlsx.ts
 * Responsabilidad: Armar el libro de Excel de la jornada de un departamento (Resumen, Jornada, Datos).
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-12
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 * EL MISMO LIBRO QUE LA MATRIZ, CON EL ALCANCE DEL DEPARTAMENTO (RN-48).
 *
 * Con el diseño de «Jornada_del_Dia_AMC-2026-11-13.xlsx». Las hojas, los colores y las reglas los
 * pone `libro-cuadro-xlsx.ts`; aquí va lo propio de la jornada:
 *   · el encabezado suma Perfil, el estado del cuadro con la ventana del departamento y el Alcance
 *     («N de N formularios editables»);
 *   · la franja dice « · personal editable» o « · solo lectura» (`frol_edita_desde_jornada`);
 *   · el personal lleva su cargo debajo, y Datos suma las columnas Cargo y Editable;
 *   · Observaciones abre con la nota de composición del registro, la misma de la pantalla.
 *
 * SOLO VAN LAS SECCIONES QUE `JornadaService.componer` DEJA AL ROL: las que escribe o aporta. Las
 * filas son las de P-13 (`filas-jornada.ts`), con la COMPARTIDA hacia un formulario ajeno oculta.
 * Aquí no se decide ningún alcance: se escribe el que la pantalla ya tiene.
 * ═══════════════════════════════════════════════════════════════════════════════
 */

import type { AreaPersonal } from '@prisma/client';

import { bloquesDeFilas } from './agrupacion-matriz';
import type { FilaJornada } from './filas-jornada';
import type { JornadaCompuesta, SeccionJornada } from './jornada.service';
import {
  conMayuscula,
  escribirLibroCuadro,
  fechaHoraLarga,
  LEYENDA_CUADRO,
  NOMBRE_ESTADO_CUADRO,
  type DatoEncabezado,
  type FilaLibro,
  type LibroCuadro,
  type SeccionLibro,
} from './libro-cuadro-xlsx';

/** Los mismos nombres que `NOMBRE_AREA` del frontend (`utils/personal.util.ts`). */
const NOMBRE_AREA: Record<AreaPersonal, string> = {
  GENERAL: 'Inspector General - DMIP',
  TECNICO: 'Inspector Técnico - DMIP',
  INSTRUCCION: 'Personal de Instrucción',
  OPERATIVOS: 'Unidad de Operativos',
};

/**
 * La nota de composición de la pantalla (`notaDeComposicion`, `notasDeTabla.util.ts`): qué áreas
 * no tiene ningún operativo del registro, para que quien registra decida. Sin áreas, ninguna.
 */
export function notaDeComposicion(
  areas: readonly AreaPersonal[],
): string | null {
  if (areas.length === 0) return null;
  const nombres = areas.map((area) => NOMBRE_AREA[area]).join(', ');
  return areas.length === 1
    ? `Sin ${nombres}. Puede agregarlo si corresponde.`
    : `Sin ${nombres}. Puede agregarlos si corresponde.`;
}

/** Lo que el encabezado de la jornada dice de quien exporta y de su alcance. */
export interface ContextoJornada {
  /** El departamento del usuario, en palabras: «DMIP · Unidad de Operativos». */
  perfil: string;
  /** «Aprobado por Pablo Osorio · 09:40», «En revisión»… `null` sin flujo de aprobación. */
  aprobacion: string | null;
  /** «ventana activa hasta 14H21», «ventana cerrada»… `null` sin ventana que decir. */
  ventana: string | null;
  /** Formularios con personal editable de los que ve, y cuántos ve. */
  editables: number;
  visibles: number;
  /** El nombre de quien exporta. */
  nombre: string;
  exportadoEn: Date;
}

/** Una sección de la jornada con sus filas, lista para el libro. */
export interface SeccionConFilas {
  seccion: SeccionJornada;
  filas: FilaJornada[];
}

function seccionDelLibro({ seccion, filas }: SeccionConFilas): SeccionLibro {
  const conAvisos: (FilaLibro & FilaJornada)[] = filas.map((fila) => {
    const aviso = notaDeComposicion(fila.composicionPorInformar);
    return { ...fila, avisos: aviso ? [aviso] : [] };
  });
  return {
    numero: seccion.formulario.numero,
    nombre: seccion.formulario.nombre,
    colorFondo: seccion.formulario.colorFondo,
    colorNombre: seccion.formulario.colorNombre,
    responsable: seccion.responsable,
    bloques: bloquesDeFilas(conAvisos, seccion.formulario.numero),
    marcaFranja: seccion.puedeEditarPersonal
      ? ' · personal editable'
      : ' · solo lectura',
    editable: seccion.puedeEditarPersonal,
  };
}

/** El libro de la jornada, sin escribir. `secciones` llega ya filtrada por formulario. */
export function libroDeJornada(
  jornada: JornadaCompuesta,
  secciones: SeccionConFilas[],
  contexto: ContextoJornada,
): LibroCuadro {
  const { cuadro } = jornada;
  const perfilPlano = contexto.perfil.split(' · ').join(' ');
  const estado = [NOMBRE_ESTADO_CUADRO[cuadro.estado], contexto.ventana]
    .filter(Boolean)
    .join(' · ');

  return {
    ordenTrabajo: cuadro.ordenTrabajo,
    hojaCuadro: 'Jornada',
    titulo: 'JORNADA DEL DÍA',
    tituloResumen: `RESUMEN · JORNADA DEL DÍA ${cuadro.ordenTrabajo} · ${perfilPlano.toUpperCase()}`,
    encabezado: [
      [
        ['Cuadro', cuadro.ordenTrabajo],
        ['Fecha', conMayuscula(jornada.fechaNatural)],
        ['Semana', `${cuadro.nroSemana} de ${cuadro.anioSemana}`],
      ],
      [
        ['Perfil', contexto.perfil],
        ['Estado del cuadro', estado],
        [
          'Alcance',
          `${contexto.editables} de ${contexto.visibles} formularios editables`,
        ],
      ],
      [
        ['Exportado por', contexto.nombre],
        ['Exportado el', fechaHoraLarga(contexto.exportadoEn)],
        ...(contexto.aprobacion
          ? [['Aprobación', contexto.aprobacion] as DatoEncabezado]
          : []),
      ],
    ],
    pie: `SIGOC · Jornada del Día ${cuadro.ordenTrabajo} · ${perfilPlano}`,
    leyenda: `${LEYENDA_CUADRO} Solo aparecen los formularios en los que su departamento participa.`,
    conCargo: true,
    secciones: secciones.map(seccionDelLibro),
  };
}

/** Compone el libro de la jornada y lo devuelve completo, listo para responder. */
export function exportarJornadaXlsx(
  jornada: JornadaCompuesta,
  secciones: SeccionConFilas[],
  contexto: ContextoJornada,
): Promise<Buffer> {
  return escribirLibroCuadro(libroDeJornada(jornada, secciones, contexto));
}
