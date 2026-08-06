/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Operativos
 * Archivo: clasificacion-control.ts
 * Responsabilidad: Representar qué se controla en un operativo.
 * Desarrollador: Steven Matute
 * Fecha: 2026-08-06
 *
 * RN-16 y RN-20 · INV-08. Es la SEGUNDA MITAD del patrón que `UbicacionOperativa`
 * abrió en M-09, y que FASE3 §OV-03 pide modelar de forma consistente: la dualidad
 * catálogo/captura libre aparece dos veces en el dominio —punto de encuentro y tipo de
 * control— y merece la misma forma en ambos sitios.
 *
 * `ck_operativo_tipo` exige que esté informado **exactamente uno** de los dos. Se
 * comprueba aquí para que el funcionario lea una frase y no el error del motor.
 *
 * LA DIFERENCIA CON EL PUNTO. ADICIONALES no es una fila del catálogo (INV-08), y no
 * todos los formularios la ofrecen: `form_permite_captura_libre` dice cuáles, y es dato
 * del insumo aprobado —los formularios 2 y 8—, no una suposición. Por eso la captura
 * libre recibe ese permiso como parámetro: quien construye el objeto tiene que haberlo
 * consultado.
 */

import { ValidacionError } from '../../../common/errors/errores-dominio';

/** De dónde salió el tipo de control. RN-20. */
export type OrigenTipoControl = 'CATALOGO' | 'CAPTURA_LIBRE';

/** `oper_tipo_libre` admite 220 caracteres. */
const LARGO_MAXIMO_LIBRE = 220;

export class ClasificacionControl {
  private constructor(
    readonly tipoId: number | null,
    readonly tipoLibre: string | null,
  ) {}

  /** Tipo elegido del catálogo delimitado del formulario. */
  static delCatalogo(tipoId: number): ClasificacionControl {
    if (!Number.isInteger(tipoId) || tipoId <= 0) {
      throw new ValidacionError(
        'El tipo de control seleccionado no es válido.',
        { tipoId },
      );
    }

    return new ClasificacionControl(tipoId, null);
  }

  /**
   * RN-20. Tipo capturado como adicional.
   *
   * @param permiteCapturaLibre si el formulario ofrece la opción ADICIONALES
   */
  static capturada(
    descripcion: string,
    permiteCapturaLibre: boolean,
  ): ClasificacionControl {
    if (!permiteCapturaLibre) {
      throw new ValidacionError(
        'Este formulario no ofrece la opción ADICIONALES: elija un tipo de control del catálogo.',
        {},
      );
    }

    const texto = descripcion.trim();

    if (texto.length === 0) {
      throw new ValidacionError(
        'Indique el tipo de control. Al elegir ADICIONALES hay que escribir cuál es.',
        {},
      );
    }

    if (texto.length > LARGO_MAXIMO_LIBRE) {
      throw new ValidacionError(
        `El tipo de control adicional no puede superar los ${LARGO_MAXIMO_LIBRE} caracteres.`,
        { largo: texto.length },
      );
    }

    return new ClasificacionControl(null, texto);
  }

  /**
   * Construye desde datos sueltos, como llegan de un DTO o de la base.
   *
   * Es el punto donde se rechaza la combinación imposible: los dos informados, o
   * ninguno. Misma forma que `UbicacionOperativa.de`.
   */
  static de(datos: {
    tipoId?: number | null;
    tipoLibre?: string | null;
    permiteCapturaLibre: boolean;
  }): ClasificacionControl {
    const tieneTipo = datos.tipoId !== null && datos.tipoId !== undefined;
    const tieneLibre =
      datos.tipoLibre !== null &&
      datos.tipoLibre !== undefined &&
      datos.tipoLibre.trim().length > 0;

    if (tieneTipo && tieneLibre) {
      throw new ValidacionError(
        'Elija un tipo de control del catálogo o escriba uno como adicional, pero no las dos cosas.',
        { tipoId: datos.tipoId, tipoLibre: datos.tipoLibre },
      );
    }

    if (!tieneTipo && !tieneLibre) {
      throw new ValidacionError(
        'Indique el tipo de control del operativo.',
        {},
      );
    }

    return tieneTipo
      ? ClasificacionControl.delCatalogo(datos.tipoId as number)
      : ClasificacionControl.capturada(
          datos.tipoLibre as string,
          datos.permiteCapturaLibre,
        );
  }

  get origen(): OrigenTipoControl {
    return this.tipoId !== null ? 'CATALOGO' : 'CAPTURA_LIBRE';
  }

  equivaleA(otra: ClasificacionControl): boolean {
    return this.tipoId === otra.tipoId && this.tipoLibre === otra.tipoLibre;
  }
}
