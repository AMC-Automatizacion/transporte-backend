/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Matriz consolidada y Jornada del día
 * Archivo: libro-cuadro-xlsx.ts
 * Responsabilidad: Escribir el libro de Excel del cuadro: Resumen, la hoja del cuadro y Datos.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-12
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 * UN SOLO GENERADOR PARA LA MATRIZ (P-04) Y LA JORNADA DEL DÍA (P-13).
 *
 * Nació el 2026-11-11 para la Matriz (`exportador-matriz-xlsx.ts`) y el 2026-11-12 se separó aquí
 * para que la Jornada (`exportador-jornada-xlsx.ts`) use el mismo: los dos archivos tienen las
 * mismas tres hojas, los mismos colores y las mismas reglas, y cambian solo el encabezado, la
 * leyenda, las marcas de la franja y dos columnas de Datos. Cada exportador arma un `LibroCuadro`
 * con lo suyo; aquí no hay ninguna rama por pantalla.
 *
 *   · RESUMEN: una fila por formulario y el TOTAL arriba. Los valores son FÓRMULAS sobre la hoja
 *     Datos (COUNTIFS y SUMPRODUCT), con su resultado calculado aquí para que el archivo muestre
 *     los números aunque lo abra un visor que no recalcula.
 *   · LA HOJA DEL CUADRO («Matriz» o «Jornada»): una franja por formulario con su color, una fila
 *     por persona y las celdas del operativo combinadas en los bloques agrupados.
 *   · DATOS: plana y sin combinar, como tabla de Excel con filtros. Es la fuente del Resumen.
 *
 * LOS BLOQUES SON LOS DE LA PANTALLA (`agrupacion-matriz.ts`). Una columna se combina solo si
 * todas las filas del bloque dicen lo mismo: la celda combinada nunca muestra un dato que no es de
 * todos. Observaciones es la excepción, como en la pantalla: el bloque muestra lo de su primera
 * fila (la persona que aporta el DMIT nace sin notas propias).
 *
 * `exceljs` (CLAUDE.md §2): uso pedido por el usuario el 2026-11-11 (Matriz) y el 2026-11-12
 * (Jornada).
 * ═══════════════════════════════════════════════════════════════════════════════
 */

import * as ExcelJS from 'exceljs';
import type { EstadoCuadro } from '@prisma/client';

import { marcaDeTiempo } from '../../../common/utilidades/marca-tiempo';
import {
  filasEnOrden,
  tieneAlertaLogistica,
  type BloqueMatriz,
} from './agrupacion-matriz';
import { detalleEnLinea } from '../../aprobacion/domain/estado-compartido';
import { contrasteSobre } from './contraste-color';
import { NOMBRE_ESTADO_VISIBLE } from './estado-transporte-visible';
import type { FilaMatriz } from './filas-matriz';
import { comoHoraInstitucional } from './reglas-matriz';
import { TEXTO_VEHICULO_DAF_EN_ESPERA } from '../domain/alertas-daf';
import { lineaSinTramite } from '../../operativos/domain/tramite-por-identificador';

/** Una fila del libro: la de la matriz, con los avisos del sistema que van antes de las notas. */
export type FilaLibro = FilaMatriz & {
  /** «Sin Inspector Técnico - DMIP. Puede agregarlo si corresponde.» (Jornada). */
  avisos?: string[];
};

/** Un formulario del libro, con sus bloques ya agrupados. */
export interface SeccionLibro {
  numero: number;
  nombre: string;
  colorFondo: string;
  colorNombre: string;
  responsable: string;
  bloques: BloqueMatriz<FilaLibro>[];
  /** Al final de la franja: « · personal editable» o « · solo lectura» (Jornada). */
  marcaFranja?: string;
  /** La columna «Editable» de Datos (Jornada). */
  editable?: boolean;
}

/** Un dato del encabezado: rótulo, valor y, si hace falta, su color de tinta. */
export type DatoEncabezado = [string, ExcelJS.CellValue, string?];

/** Lo que distingue un libro de otro. El resto —hojas, colores, reglas— es común. */
export interface LibroCuadro {
  ordenTrabajo: string;
  /** El nombre de la hoja del cuadro: «Matriz» o «Jornada». */
  hojaCuadro: string;
  /** «MATRIZ CONSOLIDADA DEL DÍA» o «JORNADA DEL DÍA». */
  titulo: string;
  /** La primera línea de la hoja Resumen. */
  tituloResumen: string;
  /** Filas de hasta tres datos, bajo el título. */
  encabezado: DatoEncabezado[][];
  /** El texto izquierdo del pie de página. */
  pie: string;
  leyenda: string;
  /** Datos con «Cargo» tras «Personal» y «Editable» al final; el cargo bajo el nombre (Jornada). */
  conCargo: boolean;
  secciones: SeccionLibro[];
}

/** Quién descarga el archivo: su nombre y el rol activo, en palabras. */
export interface QuienExporta {
  nombre: string;
  rol: string;
}

/** Las doce columnas de la hoja del cuadro, en el orden de P-04 y P-13. */
export const COLUMNAS_CUADRO = [
  'IDENTIFICADOR',
  'HORARIO',
  'PERSONAL',
  'TELÉFONO',
  'ZONAL',
  'PUNTO',
  'TIPO DE CONTROL',
  'INSTITUCIÓN',
  'CONDUCTOR',
  'PLACA',
  'ESTADO',
  'OBSERVACIONES',
] as const;

/** Las columnas de la hoja Datos. Con `conCargo` se suman «Cargo» y «Editable». */
export function columnasDeDatos(conCargo: boolean): string[] {
  return [
    'N.º formulario',
    'Formulario',
    'Departamento',
    'Color',
    'Operativo',
    'Identificador',
    'Horario',
    'Personal',
    ...(conCargo ? ['Cargo'] : []),
    'Teléfono',
    'Zonal',
    'Punto',
    'Tipo de control',
    'Institución',
    'Conductor',
    'Placa',
    'Estado',
    'Alerta logística',
    'Observaciones',
    ...(conCargo ? ['Editable'] : []),
    // Aprobación por persona (2026-11-19): al final, para no correr las columnas de las fórmulas.
    'Departamento de la persona',
    'Aprobación',
  ];
}

const ANCHO_DATOS: Record<string, number> = {
  'N.º formulario': 8,
  Formulario: 38,
  Departamento: 40,
  Color: 13,
  Operativo: 15,
  Identificador: 24,
  Horario: 14,
  Personal: 34,
  Cargo: 20,
  Teléfono: 13,
  Zonal: 15,
  Punto: 26,
  'Tipo de control': 36,
  Institución: 11,
  Conductor: 15,
  Placa: 12,
  Estado: 12,
  'Alerta logística': 10,
  'Departamento de la persona': 30,
  Aprobación: 26,
  Observaciones: 40,
  Editable: 10,
};

const ANCHOS_RESUMEN = [46, 13, 13, 13, 13, 13];
const ANCHOS_CUADRO = [24, 14, 34, 13, 15, 26, 34, 11, 16, 12, 12, 38];

// Los colores del prototipo, en ARGB.
const AZUL = 'FF20347D';
const AZUL_INSTITUCIONAL = 'FF1B77BB';
const TINTA = 'FF26365F';
const ROTULO = 'FF5A6D99';
const BORDE_CLARO = 'FFD6DEEF';
const BLANCO = 'FFFFFFFF';
const FONDO_TOTAL = 'FFEEF3FB';
const AMARILLO_ALERTA = 'FFFFF2B3';
const AMBAR = 'FFE0A100';
const NARANJA_TEXTO = 'FF8C3F06';
const NARANJA_TENUE = 'FFFFF4EA';
const SIN_TELEFONO = 'FFB5560F';
const CREMA = 'FFFFFBE6';
const TINTA_NOTA = 'FF5A4A00';

/** La tinta del estado del cuadro en el encabezado. */
export const TINTA_ESTADO_CUADRO = 'FF11507E';

/** Ceros como «–», como en el prototipo. */
const FORMATO_CONTEO = '0;-0;–';

export const NOMBRE_ESTADO_CUADRO: Record<EstadoCuadro, string> = {
  BORRADOR: 'Borrador',
  EN_TRANSPORTE: 'En transporte',
  APROBADO: 'Aprobado',
  CERRADO: 'Cerrado',
};

/** La leyenda común. La Jornada le suma una frase sobre su alcance. */
export const LEYENDA_CUADRO =
  'ⓘ Celdas en amarillo con borde: asignación logística pendiente (el comentario de la celda indica el motivo). Estado en naranja: operativo pendiente de validación.';

const NOTA_RESUMEN =
  'Operativos: registros agrupados (patrulla / por zonas / copias del 8) cuentan como uno. Personas: sin contar los operativos sin personal. Operativos con alerta: conductor o placa «Sin asignar». Fuente: hoja Datos.';

const BORDE_FINO: Partial<ExcelJS.Borders> = {
  top: { style: 'thin', color: { argb: BORDE_CLARO } },
  left: { style: 'thin', color: { argb: BORDE_CLARO } },
  bottom: { style: 'thin', color: { argb: BORDE_CLARO } },
  right: { style: 'thin', color: { argb: BORDE_CLARO } },
};

const BORDE_ALERTA: Partial<ExcelJS.Borders> = {
  top: { style: 'medium', color: { argb: AMBAR } },
  left: { style: 'medium', color: { argb: AMBAR } },
  bottom: { style: 'medium', color: { argb: AMBAR } },
  right: { style: 'medium', color: { argb: AMBAR } },
};

/** Arial en todo el libro. */
const arial = (extra: Partial<ExcelJS.Font> = {}): Partial<ExcelJS.Font> => ({
  name: 'Arial',
  size: 9,
  color: { argb: TINTA },
  ...extra,
});

const relleno = (argb: string): ExcelJS.Fill => ({
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb },
});

/** `#1f4e79` → `FF1F4E79`. Un color mal formado da blanco. */
function argb(color: string): string {
  const hex = color.replace('#', '');
  return /^[0-9a-fA-F]{6}$/.test(hex) ? `FF${hex.toUpperCase()}` : BLANCO;
}

/** La tinta legible sobre el color del formulario: la del prototipo, o blanco si es oscuro. */
function tintaSobre(color: string): string {
  return contrasteSobre(color) === '#ffffff' ? BLANCO : AZUL;
}

export const conMayuscula = (texto: string): string =>
  texto ? texto.charAt(0).toUpperCase() + texto.slice(1) : texto;

/** La letra de una columna (1 → A, 27 → AA). */
function letra(columna: number): string {
  let resto = columna;
  let texto = '';
  while (resto > 0) {
    const modulo = (resto - 1) % 26;
    texto = String.fromCharCode(65 + modulo) + texto;
    resto = Math.floor((resto - 1) / 26);
  }
  return texto;
}

/** `2026-11-12T14:42:00Z` → «12/11 09h42», en Quito: la fecha corta de las notas de la pantalla. */
function fechaCortaDeNota(iso: string): string {
  if (!iso) return '';
  const m = marcaDeTiempo(new Date(iso));
  return `${m.slice(8, 10)}/${m.slice(5, 7)} ${m.slice(11, 13)}h${m.slice(14, 16)}`;
}

/** «12/11/2026 10:15», en Quito: cuándo se exportó. */
export function fechaHoraLarga(instante: Date): string {
  const m = marcaDeTiempo(instante);
  return `${m.slice(8, 10)}/${m.slice(5, 7)}/${m.slice(0, 4)} ${m.slice(11, 16)}`;
}

/**
 * La celda Observaciones, una línea por entrada: primero los avisos del sistema («ⓘ …») y después
 * las notas, «texto · autor · dd/mm HHhMM», la más reciente primero.
 */
function textoDeObservaciones(fila: FilaLibro): string {
  const avisos = (fila.avisos ?? []).map((aviso) => `ⓘ ${aviso}`);
  // APROBACIÓN POR PERSONA (2026-11-19): el operativo compartido dice su estado primero.
  const compartida = fila.aprobacionCompartida;
  if (compartida) {
    avisos.unshift(
      `${compartida.estado === 'TODOS' ? '✓' : compartida.estado === 'PARCIAL' ? '◐' : '!'} ${compartida.texto} (${detalleEnLinea(compartida)})`,
    );
  }
  const notas =
    fila.notas.length > 0
      ? fila.notas.map((nota) =>
          [nota.texto, nota.autor, fechaCortaDeNota(nota.fecha)]
            .filter(Boolean)
            .join(' · '),
        )
      : fila.observaciones;
  return [...avisos, ...notas].join('\n');
}

/** El mensaje del servidor para la celda alertada: el mismo que la pantalla pone en su `title`. */
function mensajeDeAlerta(fila: FilaMatriz, campo: string): string | null {
  const mensajes = fila.alertas
    .filter((alerta) => alerta.campo === campo)
    .map((alerta) => alerta.mensaje);
  return mensajes.length > 0 ? mensajes.join(' ') : null;
}

/** Una fila de persona, lista para escribirse en la hoja del cuadro y en Datos. */
export interface FilaXlsx {
  /** Las doce celdas de la hoja del cuadro, en el orden de `COLUMNAS_CUADRO`. */
  celdas: string[];
  funcionarioId: number | null;
  /** El departamento de la persona (2026-11-19); vacío sin persona. */
  departamento: string;
  /** «Aprobación parcial · 1 de 2» en un operativo compartido; vacío en los demás. */
  aprobacion: string;
  /** El cargo del Maestro, que la Jornada escribe bajo el nombre. */
  cargo: string | null;
  /** El motivo de cada celda en «Sin asignar», por índice de columna. */
  alertas: Map<number, string>;
  /** «Sin trámite - memorando - motivo» bajo el identificador (2026-12-10); `null` si no aplica. */
  sinTramite: string | null;
}

const COL = {
  identificador: 0,
  horario: 1,
  personal: 2,
  telefono: 3,
  zonal: 4,
  punto: 5,
  tipo: 6,
  institucion: 7,
  conductor: 8,
  placa: 9,
  estado: 10,
  observaciones: 11,
} as const;

/**
 * Las filas de un bloque: una por persona de cada operativo, en el orden de la pantalla. Un
 * operativo sin personal ocupa una fila con «Sin asignar».
 */
export function filasDelBloque(bloque: BloqueMatriz<FilaLibro>): FilaXlsx[] {
  const filas = filasEnOrden(bloque);
  const observaciones = textoDeObservaciones(filas[0]);

  return filas.flatMap((fila): FilaXlsx[] => {
    const alertaConductor = mensajeDeAlerta(fila, 'conductor');
    const alertaPlaca = mensajeDeAlerta(fila, 'placa');
    const alertaPersonal = mensajeDeAlerta(fila, 'personal');

    const comunes = [
      fila.zonales.join(', '),
      fila.puntoEncuentro,
      fila.tipoControl,
      fila.instituciones.join(', '),
      fila.conductor ??
        (fila.esperaDaf
          ? TEXTO_VEHICULO_DAF_EN_ESPERA
          : alertaConductor
            ? 'Sin asignar'
            : '—'),
      fila.placa ??
        (fila.esperaDaf
          ? TEXTO_VEHICULO_DAF_EN_ESPERA
          : alertaPlaca
            ? 'Sin asignar'
            : '—'),
      NOMBRE_ESTADO_VISIBLE[fila.estadoVisible],
      observaciones,
    ];

    const alertasDeFila = (): Map<number, string> => {
      const mapa = new Map<number, string>();
      if (!fila.conductor && alertaConductor) {
        mapa.set(COL.conductor, alertaConductor);
      }
      if (!fila.placa && alertaPlaca) mapa.set(COL.placa, alertaPlaca);
      return mapa;
    };

    if (fila.personal.length === 0) {
      const alertas = alertasDeFila();
      if (alertaPersonal) alertas.set(COL.personal, alertaPersonal);
      return [
        {
          celdas: [
            fila.identificador,
            fila.horario.replace(' A ', ' a '),
            'Sin asignar',
            '',
            ...comunes,
          ],
          funcionarioId: null,
          departamento: '',
          aprobacion: fila.aprobacionCompartida?.texto ?? '',
          cargo: null,
          alertas,
          sinTramite: lineaSinTramite(fila.sinTramite),
        },
      ];
    }

    return fila.personal.map((persona) => ({
      celdas: [
        fila.identificador,
        `${comoHoraInstitucional(persona.horaInicio)} a ${comoHoraInstitucional(persona.horaFin)}`,
        // En un operativo compartido cada persona dice de qué departamento es (2026-11-19).
        fila.aprobacionCompartida
          ? `${persona.nombre} · ${persona.departamentoNombre}`
          : persona.nombre,
        persona.telefono ?? 'Sin teléfono',
        ...comunes,
      ],
      funcionarioId: persona.funcionarioId,
      departamento: persona.departamentoNombre,
      aprobacion: fila.aprobacionCompartida?.texto ?? '',
      cargo: persona.cargo,
      alertas: alertasDeFila(),
      sinTramite: lineaSinTramite(fila.sinTramite),
    }));
  });
}

/**
 * Las columnas que se combinan en un bloque de varias filas: las que dicen lo mismo en todas.
 * Personal y teléfono, solo si es UNA persona (las copias del 8), por su `funcionarioId`: dos
 * personas distintas sin teléfono no comparten celda.
 */
export function columnasCombinadas(filas: FilaXlsx[]): number[] {
  if (filas.length < 2) return [];

  const iguales = (columna: number) =>
    filas.every((fila) => fila.celdas[columna] === filas[0].celdas[columna]);
  const unaPersona =
    filas[0].funcionarioId !== null &&
    filas.every((fila) => fila.funcionarioId === filas[0].funcionarioId);

  return COLUMNAS_CUADRO.map((_, columna) => columna).filter((columna) =>
    columna === COL.personal || columna === COL.telefono
      ? unaPersona
      : iguales(columna),
  );
}

/** Una fila de la hoja Datos, por nombre de columna. */
export type FilaDatos = Record<string, string | number>;

function filasDeDatos(libro: LibroCuadro): FilaDatos[] {
  return libro.secciones.flatMap((seccion) =>
    seccion.bloques.flatMap((bloque) => {
      const alerta = tieneAlertaLogistica(bloque) ? 'Sí' : 'No';
      return filasDelBloque(bloque).map((fila) => {
        const c = fila.celdas;
        const datos: FilaDatos = {
          'N.º formulario': seccion.numero,
          Formulario: seccion.nombre,
          Departamento: seccion.responsable,
          Color: conMayuscula(seccion.colorNombre),
          Operativo: bloque.operativo,
          Identificador: c[COL.identificador],
          Horario: c[COL.horario],
          Personal: c[COL.personal],
          Teléfono: c[COL.telefono],
          Zonal: c[COL.zonal],
          Punto: c[COL.punto],
          'Tipo de control': c[COL.tipo],
          Institución: c[COL.institucion],
          Conductor: c[COL.conductor],
          Placa: c[COL.placa],
          Estado: c[COL.estado],
          'Alerta logística': alerta,
          'Departamento de la persona': fila.departamento,
          Aprobación: fila.aprobacion,
          // Plana: una línea, con « · » entre aviso y notas, para filtrar sin saltos.
          Observaciones: c[COL.observaciones].split('\n').join(' · '),
        };
        if (libro.conCargo) {
          datos.Cargo = fila.cargo ?? '';
          datos.Editable = seccion.editable ? 'Sí' : 'No';
        }
        return datos;
      });
    }),
  );
}

/** Los conteos de un formulario, calculados como los calculan las fórmulas sobre Datos. */
interface ConteoResumen {
  operativos: number;
  personas: number;
  sinTelefono: number;
  conAlerta: number;
  pendientes: number;
}

function conteoDe(datos: FilaDatos[], numero: number): ConteoResumen {
  const suyas = datos.filter((fila) => fila['N.º formulario'] === numero);
  const bloques = new Map<string, FilaDatos>();
  for (const fila of suyas) bloques.set(String(fila.Operativo), fila);
  const porBloque = [...bloques.values()];

  return {
    operativos: porBloque.length,
    personas: suyas.filter((fila) => fila.Personal !== 'Sin asignar').length,
    sinTelefono: suyas.filter((fila) => fila.Teléfono === 'Sin teléfono')
      .length,
    conAlerta: porBloque.filter((fila) => fila['Alerta logística'] === 'Sí')
      .length,
    pendientes: porBloque.filter((fila) => fila.Estado === 'Pendiente').length,
  };
}

/** El TOTAL: operativos, personas, sin teléfono, con alerta y pendientes de todo el libro. */
export function totalesDelLibro(libro: LibroCuadro): number[] {
  const datos = filasDeDatos(libro);
  return sumarConteos(libro, datos);
}

function sumarConteos(libro: LibroCuadro, datos: FilaDatos[]): number[] {
  const conteos = libro.secciones.map((seccion) =>
    conteoDe(datos, seccion.numero),
  );
  const suma = (campo: keyof ConteoResumen) =>
    conteos.reduce((total, conteo) => total + conteo[campo], 0);
  return [
    suma('operativos'),
    suma('personas'),
    suma('sinTelefono'),
    suma('conAlerta'),
    suma('pendientes'),
  ];
}

// ─────────────────────────── Hoja Resumen ───────────────────────────

function escribirResumen(
  hoja: ExcelJS.Worksheet,
  libro: LibroCuadro,
  datos: FilaDatos[],
  totales: number[],
): void {
  ANCHOS_RESUMEN.forEach((ancho, indice) => {
    hoja.getColumn(indice + 1).width = ancho;
  });

  const titulo = hoja.getCell('A1');
  titulo.value = libro.tituloResumen;
  titulo.font = arial({ bold: true, size: 14, color: { argb: AZUL } });

  const encabezado = hoja.getRow(2);
  encabezado.height = 22.35;
  [
    'Formulario',
    'Operativos',
    'Personas',
    'Sin teléfono',
    'Operativos con alerta',
    'Operativos pendientes',
  ].forEach((texto, indice) => {
    const celda = encabezado.getCell(indice + 1);
    celda.value = texto;
    celda.font = arial({ bold: true, color: { argb: BLANCO } });
    celda.fill = relleno(AZUL);
    celda.border = BORDE_FINO;
    celda.alignment = {
      horizontal: 'center',
      vertical: 'middle',
      wrapText: true,
    };
  });

  // Rangos de Datos por NOMBRE de columna: con «Cargo» las letras se corren una.
  const columnas = columnasDeDatos(libro.conCargo);
  const ultima = datos.length + 1;
  const r = (nombre: string) => {
    const l = letra(columnas.indexOf(nombre) + 1);
    return `Datos!$${l}$2:$${l}$${ultima}`;
  };
  const porOperativo = `COUNTIFS(${r('N.º formulario')},${r('N.º formulario')},${r('Operativo')},${r('Operativo')})`;

  const primera = 4;
  libro.secciones.forEach((seccion, indice) => {
    const fila = hoja.getRow(primera + indice);
    const n = seccion.numero;
    const conteo = conteoDe(datos, n);
    const formulario = r('N.º formulario');

    const nombre = fila.getCell(1);
    nombre.value = `${n}. ${seccion.nombre}`;
    nombre.fill = relleno(argb(seccion.colorFondo));
    nombre.font = arial({
      color: {
        argb: tintaSobre(seccion.colorFondo) === BLANCO ? BLANCO : TINTA,
      },
    });
    nombre.border = BORDE_FINO;

    const formulas: [string, number][] = [
      [`SUMPRODUCT((${formulario}=${n})/${porOperativo})`, conteo.operativos],
      [
        `COUNTIFS(${formulario},${n},${r('Personal')},"<>Sin asignar")`,
        conteo.personas,
      ],
      [
        `COUNTIFS(${formulario},${n},${r('Teléfono')},"Sin teléfono")`,
        conteo.sinTelefono,
      ],
      [
        `SUMPRODUCT((${formulario}=${n})*(${r('Alerta logística')}="Sí")/${porOperativo})`,
        conteo.conAlerta,
      ],
      [
        `SUMPRODUCT((${formulario}=${n})*(${r('Estado')}="Pendiente")/${porOperativo})`,
        conteo.pendientes,
      ],
    ];
    formulas.forEach(([formula, resultado], columna) => {
      const celda = fila.getCell(columna + 2);
      celda.value =
        datos.length > 0 ? { formula, result: resultado } : resultado;
      celda.numFmt = FORMATO_CONTEO;
      celda.font = arial();
      celda.border = BORDE_FINO;
      celda.alignment = { horizontal: 'center', vertical: 'middle' };
    });
  });

  // TOTAL arriba (fila 3), sumando las filas de los formularios.
  const fin = primera + libro.secciones.length - 1;
  const total = hoja.getRow(3);
  const rotulo = total.getCell(1);
  rotulo.value = 'TOTAL';
  rotulo.font = arial({ bold: true, size: 10, color: { argb: AZUL } });
  rotulo.fill = relleno(FONDO_TOTAL);
  rotulo.border = BORDE_FINO;
  ['B', 'C', 'D', 'E', 'F'].forEach((columna, indice) => {
    const celda = total.getCell(indice + 2);
    celda.value = {
      formula: `SUM(${columna}${primera}:${columna}${fin})`,
      result: totales[indice],
    };
    celda.numFmt = '0';
    celda.font = arial({ bold: true, size: 11, color: { argb: AZUL } });
    celda.fill = relleno(FONDO_TOTAL);
    celda.border = BORDE_FINO;
    celda.alignment = { horizontal: 'center', vertical: 'middle' };
  });

  // Nota al pie con los criterios.
  const nota = fin + 2;
  hoja.mergeCells(nota, 1, nota + 1, 6);
  const celdaNota = hoja.getCell(nota, 1);
  celdaNota.value = NOTA_RESUMEN;
  celdaNota.font = arial({ italic: true, size: 8, color: { argb: ROTULO } });
  celdaNota.alignment = { vertical: 'top', wrapText: true };

  hoja.views = [{ state: 'frozen', xSplit: 0, ySplit: 3 }];
  hoja.pageSetup = {
    orientation: 'landscape',
    paperSize: 9,
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: 0,
  };
}

// ─────────────────────────── Hoja del cuadro ───────────────────────────

/** Un dato del encabezado: el rótulo en una columna y el valor combinando las tres siguientes. */
function escribirDato(
  hoja: ExcelJS.Worksheet,
  fila: number,
  columna: number,
  [rotulo, valor, tinta]: DatoEncabezado,
): void {
  const celdaRotulo = hoja.getCell(fila, columna);
  celdaRotulo.value = rotulo;
  celdaRotulo.font = arial({ bold: true, size: 8, color: { argb: ROTULO } });
  hoja.mergeCells(fila, columna + 1, fila, columna + 3);
  const celdaValor = hoja.getCell(fila, columna + 1);
  celdaValor.value = valor;
  celdaValor.font = arial({ bold: true, color: { argb: tinta ?? TINTA } });
}

/** La fila del encabezado de la tabla: tras el título, los datos, el resumen y una en blanco. */
export const filaEncabezadoDe = (libro: LibroCuadro): number =>
  libro.encabezado.length + 5;

function escribirCuadro(
  hoja: ExcelJS.Worksheet,
  libro: LibroCuadro,
  totales: number[],
): void {
  ANCHOS_CUADRO.forEach((ancho, indice) => {
    hoja.getColumn(indice + 1).width = ancho;
  });
  const ultimaColumna = COLUMNAS_CUADRO.length;
  const filaEncabezado = filaEncabezadoDe(libro);

  hoja.mergeCells(1, 1, 1, ultimaColumna);
  const institucion = hoja.getCell('A1');
  institucion.value =
    'AGENCIA METROPOLITANA DE CONTROL · DIRECCIÓN METROPOLITANA DE INSPECCIÓN';
  institucion.font = arial({ bold: true, color: { argb: AZUL_INSTITUCIONAL } });

  hoja.mergeCells(2, 1, 2, ultimaColumna);
  hoja.getRow(2).height = 27.75;
  const titulo = hoja.getCell('A2');
  titulo.value = libro.titulo;
  titulo.font = arial({ bold: true, size: 18, color: { argb: AZUL } });
  titulo.alignment = { vertical: 'middle' };

  libro.encabezado.forEach((datos, indice) => {
    datos.forEach((dato, posicion) => {
      escribirDato(hoja, 3 + indice, 1 + posicion * 4, dato);
    });
  });

  // La línea de resumen sale de la hoja Resumen: una sola fuente para los números.
  const filaResumen = 3 + libro.encabezado.length;
  const rotuloResumen = hoja.getCell(filaResumen, 1);
  rotuloResumen.value = 'Resumen';
  rotuloResumen.font = arial({ bold: true, size: 8, color: { argb: ROTULO } });
  hoja.mergeCells(filaResumen, 2, filaResumen, ultimaColumna);
  const [operativos, personas, , conAlerta, pendientes] = totales;
  const resumen = hoja.getCell(filaResumen, 2);
  resumen.value = {
    formula:
      'Resumen!B3&" operativos · "&Resumen!C3&" personas · "&Resumen!E3&" con alerta logística · "&Resumen!F3&" pendientes de validar"',
    result: `${operativos} operativos · ${personas} personas · ${conAlerta} con alerta logística · ${pendientes} pendientes de validar`,
  };
  resumen.font = arial({ bold: true });

  // Encabezado de la tabla.
  const encabezado = hoja.getRow(filaEncabezado);
  encabezado.height = 24;
  COLUMNAS_CUADRO.forEach((texto, indice) => {
    const celda = encabezado.getCell(indice + 1);
    celda.value = texto;
    celda.font = arial({ bold: true, color: { argb: BLANCO } });
    celda.fill = relleno(AZUL);
    celda.border = BORDE_FINO;
    celda.alignment = {
      horizontal: 'center',
      vertical: 'middle',
      wrapText: true,
    };
  });

  let fila = filaEncabezado + 1;
  for (const seccion of libro.secciones) {
    escribirFranja(hoja, fila, seccion);
    fila += 1;
    for (const bloque of seccion.bloques) {
      fila = escribirBloque(hoja, fila, bloque, libro.conCargo);
    }
  }

  // Leyenda, tras una fila en blanco.
  const leyenda = fila + 1;
  hoja.mergeCells(leyenda, 1, leyenda, ultimaColumna);
  const celdaLeyenda = hoja.getCell(leyenda, 1);
  celdaLeyenda.value = libro.leyenda;
  celdaLeyenda.font = arial({ italic: true, size: 8, color: { argb: ROTULO } });

  hoja.views = [{ state: 'frozen', xSplit: 1, ySplit: filaEncabezado }];
  hoja.pageSetup = {
    orientation: 'landscape',
    paperSize: 9,
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: 0,
    printTitlesRow: `${filaEncabezado}:${filaEncabezado}`,
    margins: {
      left: 0.3,
      right: 0.3,
      top: 0.5,
      bottom: 0.5,
      header: 0.3,
      footer: 0.3,
    },
  };
  hoja.headerFooter = {
    oddFooter: `&L&8${libro.pie}&R&8Página &P de &N`,
  };
}

/** La franja: «N. NOMBRE» a la izquierda; «Departamento · N operativos · Color[ · marca]». */
function escribirFranja(
  hoja: ExcelJS.Worksheet,
  numeroFila: number,
  seccion: SeccionLibro,
): void {
  const fondo = relleno(argb(seccion.colorFondo));
  const tinta = tintaSobre(seccion.colorFondo);
  const cantidad = seccion.bloques.length;

  hoja.getRow(numeroFila).height = 19.5;
  hoja.mergeCells(numeroFila, 1, numeroFila, 7);
  hoja.mergeCells(numeroFila, 8, numeroFila, COLUMNAS_CUADRO.length);

  const izquierda = hoja.getCell(numeroFila, 1);
  izquierda.value = `${seccion.numero}. ${seccion.nombre}`;
  izquierda.font = arial({ bold: true, size: 10, color: { argb: tinta } });
  izquierda.fill = fondo;
  izquierda.alignment = { vertical: 'middle' };

  const derecha = hoja.getCell(numeroFila, 8);
  derecha.value = `${seccion.responsable} · ${cantidad} ${cantidad === 1 ? 'operativo' : 'operativos'} · ${conMayuscula(seccion.colorNombre)}${seccion.marcaFranja ?? ''}`;
  derecha.font = arial({ size: 8, color: { argb: tinta } });
  derecha.fill = fondo;
  derecha.alignment = { horizontal: 'right', vertical: 'middle' };
}

/** Las columnas que van centradas, como en el prototipo. */
const CENTRADAS = new Set<number>([
  COL.horario,
  COL.institucion,
  COL.conductor,
  COL.placa,
  COL.estado,
]);

/** Escribe un bloque desde `inicio` y devuelve la fila siguiente. */
function escribirBloque(
  hoja: ExcelJS.Worksheet,
  inicio: number,
  bloque: BloqueMatriz<FilaLibro>,
  conCargo: boolean,
): number {
  const filas = filasDelBloque(bloque);
  const combinadas = new Set(columnasCombinadas(filas));
  const fin = inicio + filas.length - 1;

  filas.forEach((datos, desplazamiento) => {
    const numeroFila = inicio + desplazamiento;
    const fila = hoja.getRow(numeroFila);
    fila.height = (conCargo && datos.cargo) || datos.sinTramite ? 26 : 18;

    datos.celdas.forEach((valor, columna) => {
      const celda = fila.getCell(columna + 1);
      // En una columna combinada solo escribe la primera fila; las demás quedan bajo la combinación.
      const cubierta = combinadas.has(columna) && desplazamiento > 0;
      if (!cubierta) {
        // El cargo bajo el nombre, en 8 pt gris (Jornada).
        celda.value =
          columna === COL.personal && conCargo && datos.cargo
            ? {
                richText: [
                  { text: `${valor}\n`, font: arial() },
                  {
                    text: datos.cargo,
                    font: arial({ size: 8, color: { argb: ROTULO } }),
                  },
                ],
              }
            : columna === COL.identificador && datos.sinTramite
              ? {
                  // Trámite por identificador (2026-12-10): la línea bajo el id, en 8 pt.
                  richText: [
                    { text: `${valor}\n`, font: arial({ bold: true }) },
                    {
                      text: datos.sinTramite,
                      font: arial({ size: 8, color: { argb: ROTULO } }),
                    },
                  ],
                }
              : valor;
      }
      celda.border = BORDE_FINO;
      celda.font = arial({ bold: columna === COL.identificador });
      celda.alignment = {
        vertical: combinadas.has(columna) ? 'middle' : 'top',
        horizontal: CENTRADAS.has(columna) ? 'center' : 'left',
        wrapText: true,
      };

      if (columna === COL.telefono && valor === 'Sin teléfono') {
        celda.font = arial({ italic: true, color: { argb: SIN_TELEFONO } });
      }
      if (columna === COL.estado && valor === NOMBRE_ESTADO_VISIBLE.PENDIENTE) {
        celda.fill = relleno(NARANJA_TENUE);
        celda.font = arial({ bold: true, color: { argb: NARANJA_TEXTO } });
      }
      if (columna === COL.observaciones && valor) {
        celda.fill = relleno(CREMA);
        celda.font = arial({ size: 8, color: { argb: TINTA_NOTA } });
      }

      const motivo = datos.alertas.get(columna);
      if (motivo) {
        celda.fill = relleno(AMARILLO_ALERTA);
        celda.font = arial({ bold: true, color: { argb: NARANJA_TEXTO } });
        celda.border = BORDE_ALERTA;
        // El comentario va una vez por celda visible: en una combinada, solo en la primera.
        if (!cubierta) celda.note = motivo;
      }
    });
  });

  if (fin > inicio) {
    for (const columna of combinadas) {
      hoja.mergeCells(inicio, columna + 1, fin, columna + 1);
    }
  }

  return fin + 1;
}

// ─────────────────────────── Hoja Datos ───────────────────────────

function escribirDatos(
  hoja: ExcelJS.Worksheet,
  libro: LibroCuadro,
  datos: FilaDatos[],
): void {
  const columnas = columnasDeDatos(libro.conCargo);
  columnas.forEach((nombre, indice) => {
    hoja.getColumn(indice + 1).width = ANCHO_DATOS[nombre] ?? 14;
  });

  if (datos.length > 0) {
    hoja.addTable({
      name: 'DatosMatriz',
      ref: 'A1',
      headerRow: true,
      style: { theme: 'TableStyleLight1', showRowStripes: false },
      columns: columnas.map((nombre) => ({ name: nombre, filterButton: true })),
      rows: datos.map((fila) => columnas.map((nombre) => fila[nombre] ?? '')),
    });
  } else {
    // Una tabla de Excel sin filas no se puede escribir: el encabezado va solo, con filtro.
    hoja.getRow(1).values = columnas;
    hoja.autoFilter = {
      from: { row: 1, column: 1 },
      to: { row: 1, column: columnas.length },
    };
  }

  const encabezado = hoja.getRow(1);
  encabezado.height = 32.8;
  encabezado.eachCell((celda) => {
    celda.font = arial({ bold: true, color: { argb: BLANCO } });
    celda.fill = relleno(AZUL);
    celda.alignment = {
      horizontal: 'center',
      vertical: 'middle',
      wrapText: true,
    };
  });

  const columnaAlerta = columnas.indexOf('Alerta logística') + 1;
  datos.forEach((fila, indice) => {
    const numeroFila = indice + 2;
    hoja.getRow(numeroFila).eachCell({ includeEmpty: true }, (celda) => {
      celda.font = arial();
    });
    if (fila['Alerta logística'] === 'Sí') {
      hoja.getCell(numeroFila, columnaAlerta).fill = relleno(AMARILLO_ALERTA);
    }
  });

  hoja.views = [{ state: 'frozen', xSplit: 0, ySplit: 1 }];
  hoja.pageSetup = {
    orientation: 'landscape',
    paperSize: 9,
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: 0,
  };
}

// ─────────────────────────── El libro ───────────────────────────

/** Compone el libro y lo devuelve completo, listo para responder. */
export async function escribirLibroCuadro(libro: LibroCuadro): Promise<Buffer> {
  const excel = new ExcelJS.Workbook();
  excel.creator = 'Agencia Metropolitana de Control';
  excel.title = `${conMayuscula(libro.titulo.toLowerCase())} ${libro.ordenTrabajo}`;

  const datos = filasDeDatos(libro);
  const totales = sumarConteos(libro, datos);

  escribirResumen(excel.addWorksheet('Resumen'), libro, datos, totales);
  escribirCuadro(excel.addWorksheet(libro.hojaCuadro), libro, totales);
  escribirDatos(excel.addWorksheet('Datos'), libro, datos);

  const contenido = await excel.xlsx.writeBuffer();
  return Buffer.from(contenido);
}
