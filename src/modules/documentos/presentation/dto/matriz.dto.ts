/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Matriz consolidada
 * Archivo: matriz.dto.ts
 * Responsabilidad: Componer la respuesta de la matriz consolidada.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-08-06
 *
 * LOS COLORES VIAJAN EN EL JSON. Es el caso 6 del plan y una regla del proyecto: el
 * frontend **no los define ni los interpreta**, los pinta. Son dato institucional del
 * Excel aprobado (FASE5 §10.2), y tenerlos en el cliente significaría que cambiar el
 * color de un formulario exige desplegar la interfaz.
 *
 * LAS ALERTAS TAMBIÉN. Vienen calculadas por POL-06 y guardadas en `oper_alertas`; la
 * matriz las transporta tal cual. Un segundo cálculo en el navegador podría discrepar del
 * que ve el departamento en su propia pantalla.
 */

import type { EstadoCuadro } from '@prisma/client';

import type { FilaMatriz } from '../../application/filas-matriz';
import type { MatrizCompuesta } from '../../application/matriz-consolidada.service';
import type { EstadoDepartamento } from '../../../aprobacion/application/aprobacion-jornada.service';

/**
 * Una fila de la matriz (`filas-matriz.ts`) con su bloque (2026-11-12).
 *
 * LA AGRUPACIÓN LA DECIDE EL SERVIDOR (`agrupacion-matriz.ts`): las filas con el mismo `grupo` se
 * pintan como UN operativo, igual que en el Excel y en los totales. La pantalla no calcula claves.
 */
export interface FilaMatrizDto extends FilaMatriz {
  /** El bloque al que pertenece: `<n.º de formulario>-<orden>`. */
  grupo: string;
  /** Los identificadores del bloque, compactados («IGECU-001 a IGECU-003»). */
  operativoGrupo: string;
}

export interface SeccionMatrizDto {
  numero: number;
  codigo: string;
  nombre: string;
  /** Caso 6 del plan: el color viene del servidor. */
  colorFondo: string;
  colorAcento: string;
  colorNombre: string;
  responsable: string;
  esPatrulla: boolean;
  /**
   * RN-61. Si este formulario admite operativos adicionales. Desde el 2026-08-24.
   *
   * Lo dice el dato, no el código: el formulario los admite si tiene un prefijo marcado
   * con `fpre_es_adicional`, y hoy lo tiene **uno solo**, `OCAPMO` del 2 · PMO.
   *
   * P-05 lo necesita porque **ofrecía «Adicional» en los nueve formularios** y el
   * servidor lo rechazaba en ocho al pulsarlo. Sus filas nacen de esta matriz, no del
   * contrato de operativo, así que el dato tiene que viajar también por aquí.
   */
  admiteAdicionales: boolean;
  totalOperativos: number;
  filas: FilaMatrizDto[];
  /** RN-53 y RN-54. Presente solo si el formulario quedó vacío y su ventana venció. */
  evidencia: {
    leyenda: string;
    responsable: string;
    horaCierre: string | null;
  } | null;
  /**
   * La aprobación del departamento dueño del formulario (2026-11-12): «Aprobado por Pablo Osorio
   * · 09:40». `null` si ese departamento no tiene Aprobador.
   */
  aprobacion: EstadoDepartamento | null;
  /**
   * La aprobación de CADA departamento que llena el formulario (2026-11-19): en el 4 y el 6 son
   * dos, porque cada uno aprueba a su personal. En los demás, la misma de `aprobacion`.
   */
  aprobaciones: EstadoDepartamento[];
}

export interface MatrizResponseDto {
  cabecera: {
    ordenTrabajo: string;
    fecha: string;
    fechaNatural: string;
    nroSemana: number;
    anioSemana: number;
    estado: EstadoCuadro;
    totalOperativos: number;
    totalAlertas: number;
    formulariosSinCarga: number;
    /**
     * Todas las áreas aprobaron su parte (2026-12-09). Antes, la DAF no tiene nada pendiente: sus
     * alertas no viajan y el transporte DAF se lee «se asigna cuando se apruebe la jornada».
     */
    jornadaAprobada: boolean;
    /** Indicador de flota de M-18. `null` mientras la DAF no declare. */
    flota: {
      declarados: number;
      requeridos: number;
      hayAdvertencia: boolean;
    } | null;
    /** La aprobación de cada departamento sujeto al flujo: «Cerrar cuadro» avisa las que faltan. */
    aprobaciones: EstadoDepartamento[];
  };
  secciones: SeccionMatrizDto[];
}

export function aMatrizResponse(matriz: MatrizCompuesta): MatrizResponseDto {
  return {
    cabecera: {
      ordenTrabajo: matriz.cuadro.ordenTrabajo,
      fecha: matriz.cuadro.fecha.toISOString().slice(0, 10),
      fechaNatural: matriz.fechaNatural,
      nroSemana: matriz.cuadro.nroSemana,
      anioSemana: matriz.cuadro.anioSemana,
      estado: matriz.cuadro.estado,
      totalOperativos: matriz.totales.operativos,
      totalAlertas: matriz.totales.alertas,
      formulariosSinCarga: matriz.totales.formulariosSinCarga,
      jornadaAprobada: matriz.jornadaAprobada,
      flota: matriz.flota,
      aprobaciones: matriz.aprobaciones,
    },
    secciones: matriz.secciones.map((seccion) => ({
      numero: seccion.formulario.numero,
      codigo: seccion.formulario.codigo,
      nombre: seccion.formulario.nombre,
      colorFondo: seccion.formulario.colorFondo,
      colorAcento: seccion.formulario.colorAcento,
      colorNombre: seccion.formulario.colorNombre,
      responsable: seccion.responsable,
      esPatrulla: seccion.formulario.esPatrulla,
      admiteAdicionales: seccion.formulario.prefijos.some(
        (prefijo) => prefijo.esAdicional,
      ),
      // Bloques, no códigos (2026-11-12): una patrulla de tres es UN operativo.
      totalOperativos: seccion.bloques.length,
      filas: conSuBloque(seccion),
      evidencia: seccion.evidencia,
      aprobacion:
        matriz.aprobaciones.find(
          (fila) => fila.departamento === seccion.formulario.rolDueno,
        ) ?? null,
      aprobaciones: matriz.aprobaciones.filter((fila) =>
        seccion.formulario.roles.some((rol) => rol.rol === fila.departamento),
      ),
    })),
  };
}

/** Las filas en el orden en que llegan, cada una con la clave y los identificadores de su bloque. */
function conSuBloque(
  seccion: MatrizCompuesta['secciones'][number],
): FilaMatrizDto[] {
  const bloqueDe = new Map(
    seccion.bloques.flatMap((bloque) =>
      bloque.filas.map((fila) => [fila.id, bloque] as const),
    ),
  );

  return seccion.filas.map((fila) => {
    const bloque = bloqueDe.get(fila.id);
    return {
      ...fila,
      grupo: bloque?.clave ?? `${seccion.formulario.numero}-op${fila.id}`,
      operativoGrupo: bloque?.operativo ?? fila.identificador,
    };
  });
}
