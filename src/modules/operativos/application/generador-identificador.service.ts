/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Operativos
 * Archivo: generador-identificador.service.ts
 * Responsabilidad: Elegir el prefijo del formulario y componer el identificador.
 * Desarrollador: Steven Matute
 * Fecha: 2026-08-06
 *
 * POL-04. RN-09 a RN-12. El identificador se genera, nunca se digita: nació de que el
 * Product Owner se equivocaba «en el año y en el secuencial» al escribirlo a mano.
 *
 * ESTE SERVICIO NO DECIDE EL SECUENCIAL. Lo recibe. RN-12 exige que reinicie cada día
 * y que dos registros simultáneos no colisionen, y eso solo lo garantiza la base dentro
 * de una transacción (VAL-32): el conteo y la inserción tienen que ocurrir juntos, y
 * eso pertenece al repositorio. Aquí se elige el prefijo y se compone el código.
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 * PV-27 · QUÉ PREFIJO SE ELIGE CUANDO EL FORMULARIO TIENE VARIOS.
 *
 * `t_formulario_prefijo` admite un prefijo por área —el formulario 8 usa `IG` o `IT`
 * según el área del personal— y **ninguna fuente define el criterio de selección**.
 * Tampoco podría aplicarse todavía: el personal se asigna en M-15, después de que el
 * operativo exista y ya tenga su identificador impreso.
 *
 * Por eso aquí se elige el marcado como predeterminado, y si no hay ninguno y existe un
 * solo prefijo, ese. Si hay varios y ninguno es predeterminado, **se detiene con un
 * mensaje que nombra el formulario**: elegir por orden alfabético produciría un código
 * institucional que no significa lo que aparenta. Ver PV-27.
 * ═══════════════════════════════════════════════════════════════════════════════
 */

import { Injectable } from '@nestjs/common';
import type { FormularioPrefijo } from '@prisma/client';

import { ValidacionError } from '../../../common/errors/errores-dominio';
import { FormulariosService } from '../../configuracion/application/formularios.service';
import { IdentificadorOperativo } from '../domain/identificador-operativo';

@Injectable()
export class GeneradorIdentificadorService {
  constructor(private readonly formularios: FormulariosService) {}

  /**
   * Compone el identificador de un operativo.
   *
   * @param formulario identificador y nombre, para elegir el prefijo y redactar el error
   * @param secuencial número dentro de la jornada, que el repositorio obtuvo en la transacción
   * @param fechaJornada día del operativo en UTC, tal como se guarda en `cuad_fecha`
   */
  async generar(
    formulario: { id: number; nombre: string },
    secuencial: number,
    fechaJornada: Date,
  ): Promise<string> {
    const prefijos = await this.formularios.obtenerPrefijos(formulario.id);
    const prefijo = elegirPrefijo(prefijos, formulario.nombre);

    return IdentificadorOperativo.componer(
      prefijo,
      secuencial,
      comoFechaDeCalendario(fechaJornada),
    ).toString();
  }
}

/** PV-27. Ver la cabecera del archivo. */
function elegirPrefijo(
  prefijos: FormularioPrefijo[],
  nombreFormulario: string,
): string {
  if (prefijos.length === 0) {
    throw new ValidacionError(
      `El formulario ${nombreFormulario} no tiene configurado ningún prefijo de identificador. Comuníquelo al administrador del sistema.`,
      { nombreFormulario },
    );
  }

  const predeterminado = prefijos.find((prefijo) => prefijo.esPredeterminado);
  if (predeterminado) return predeterminado.prefijo;

  if (prefijos.length === 1) return prefijos[0].prefijo;

  throw new ValidacionError(
    `El formulario ${nombreFormulario} tiene varios prefijos de identificador y ninguno está marcado como predeterminado. Comuníquelo al administrador del sistema.`,
    { nombreFormulario, prefijos: prefijos.map((fila) => fila.prefijo) },
  );
}

/**
 * Traduce la fecha de calendario de la jornada a los componentes locales.
 *
 * `cuad_fecha` es `@db.Date` y se maneja en UTC en todo el sistema, pero
 * `IdentificadorOperativo` lee día, mes y año con los captadores locales —y su lector
 * `desde()` los interpreta igual—. En Quito, UTC-5, pasarle la fecha UTC directamente
 * imprimiría **el día anterior** en el código: `2026-08-05` saldría como `04-AGO-2026`,
 * y ese código va en la matriz y en las órdenes de servicio.
 *
 * La conversión vive aquí, en el borde, y no dentro del objeto de valor: cambiarlo a él
 * modificaría un módulo ya entregado y su lectura dejaría de ser simétrica.
 */
function comoFechaDeCalendario(fechaUtc: Date): Date {
  return new Date(
    fechaUtc.getUTCFullYear(),
    fechaUtc.getUTCMonth(),
    fechaUtc.getUTCDate(),
  );
}
