/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Operativos
 * Archivo: generador-identificador.service.ts
 * Responsabilidad: Elegir el prefijo del formulario y componer el identificador.
 * Desarrollador: Jose Sosa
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
 *
 * PV-27 SIGUE ABIERTO PARA LOS FORMULARIOS 5, 6, 7 Y 8, y conviene decirlo porque el
 * cambio del 2026-08-20 podría hacer creer lo contrario: allí los dos prefijos designan
 * ÁREAS del personal —`IG` frente a `IT`—, no la naturaleza del operativo, y ese criterio
 * sigue sin fuente. Lo que se resolvió es únicamente el PMO.
 * ═══════════════════════════════════════════════════════════════════════════════
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 * 2026-08-20 · EL ADICIONAL SE NOMBRA CON SU PROPIO PREFIJO.
 *
 * Un adicional del PMO no es `OCPMO-007`: es `OCAPMO-001`. Lleva prefijo distinto y
 * **serie propia**, de modo que el primer adicional del día es el 001 aunque el
 * formulario lleve seis operativos ordinarios. Los dos códigos no se confunden porque el
 * prefijo los separa, y `uq_operativo_cuad_ident` sigue garantizando que ninguno se
 * repita dentro de la jornada.
 *
 * QUÉ PREFIJO ES EL DEL ADICIONAL LO DICE LA FILA, con `fpre_es_adicional`. No se deduce
 * del texto: la A de `OCAPMO` significa «adicional», pero la I de `IG` e `IT` significa
 * otra cosa, y una regla que acierta por casualidad en un caso y falla en el otro no es
 * una regla.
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
   * @param esAdicional si el operativo nace como adicional de otro
   */
  async generar(
    formulario: { id: number; nombre: string },
    secuencial: number,
    fechaJornada: Date,
    esAdicional = false,
  ): Promise<string> {
    const prefijos = await this.formularios.obtenerPrefijos(formulario.id);
    const prefijo = esAdicional
      ? elegirPrefijoDeAdicional(prefijos, formulario.nombre)
      : elegirPrefijo(prefijos, formulario.nombre);

    return IdentificadorOperativo.componer(
      prefijo,
      secuencial,
      comoFechaDeCalendario(fechaJornada),
    ).toString();
  }

  /**
   * Comprueba que el formulario admita adicionales, **antes de validar nada más**.
   *
   * Se expone aparte porque el orden de las comprobaciones importa (§11.1 de la guía):
   * sin esto, quien intentara colgar un adicional de un formulario que no los contempla
   * recibiría primero los rechazos de sus catálogos o de su personal, y descubriría el
   * verdadero motivo al final. El mensaje habría sido correcto y la explicación, tardía.
   *
   * Que `generar` vuelva a resolverlo después no es una duplicación ociosa: es la
   * invariante del identificador, y vive donde el identificador se compone.
   */
  async exigirQueAdmitaAdicionales(formulario: {
    id: number;
    nombre: string;
  }): Promise<void> {
    elegirPrefijoDeAdicional(
      await this.formularios.obtenerPrefijos(formulario.id),
      formulario.nombre,
    );
  }
}

/** PV-27. Ver la cabecera del archivo. */
function elegirPrefijo(
  prefijos: FormularioPrefijo[],
  nombreFormulario: string,
): string {
  // Los de adicional no compiten por el puesto de prefijo ordinario: sin apartarlos, el
  // PMO volvería a tener «varios y ninguno predeterminado» en cuanto se le quitara la
  // marca a OCPMO, y el mensaje culparía a una configuración que sí es correcta.
  const ordinarios = prefijos.filter((prefijo) => !prefijo.esAdicional);

  if (ordinarios.length === 0) {
    throw new ValidacionError(
      `El formulario ${nombreFormulario} no tiene configurado ningún prefijo de identificador. Comuníquelo al administrador del sistema.`,
      { nombreFormulario },
    );
  }

  const predeterminado = ordinarios.find((prefijo) => prefijo.esPredeterminado);
  if (predeterminado) return predeterminado.prefijo;

  if (ordinarios.length === 1) return ordinarios[0].prefijo;

  throw new ValidacionError(
    `El formulario ${nombreFormulario} tiene varios prefijos de identificador y ninguno está marcado como predeterminado. Comuníquelo al administrador del sistema.`,
    { nombreFormulario, prefijos: ordinarios.map((fila) => fila.prefijo) },
  );
}

/**
 * El prefijo con el que se nombran los adicionales del formulario.
 *
 * NO HAY VALOR DE RESPALDO. Si el formulario no declara ninguno, esto se detiene en
 * lugar de reutilizar el ordinario: un adicional nombrado `OCPMO` sería indistinguible
 * de un operativo planificado en la matriz y en la orden de servicio, que es justo la
 * diferencia que el negocio pidió poder ver.
 */
function elegirPrefijoDeAdicional(
  prefijos: FormularioPrefijo[],
  nombreFormulario: string,
): string {
  const deAdicional = prefijos.filter((prefijo) => prefijo.esAdicional);

  if (deAdicional.length === 0) {
    throw new ValidacionError(
      `El formulario ${nombreFormulario} no admite operativos adicionales: no tiene configurado un prefijo para ellos. Comuníquelo al administrador del sistema.`,
      { nombreFormulario },
    );
  }

  if (deAdicional.length > 1) {
    throw new ValidacionError(
      `El formulario ${nombreFormulario} tiene más de un prefijo marcado para adicionales y no se puede saber cuál corresponde. Comuníquelo al administrador del sistema.`,
      { nombreFormulario, prefijos: deAdicional.map((fila) => fila.prefijo) },
    );
  }

  return deAdicional[0].prefijo;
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
