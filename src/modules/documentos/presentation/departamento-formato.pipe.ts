/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Órdenes de servicio
 * Archivo: departamento-formato.pipe.ts
 * Responsabilidad: Validar el departamento del formato que viaja en la ruta de la plantilla.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-10-27
 *
 * Solo admite los tres departamentos con formato (`DEPARTAMENTOS_CON_FORMATO`). Cualquier otro valor
 * —otro rol, un texto inventado— responde 400 con un mensaje para el funcionario, antes de tocar la
 * base.
 */

import { Injectable, type PipeTransform } from '@nestjs/common';

import { ValidacionError } from '../../../common/errors/errores-dominio';
import {
  esDepartamentoFormato,
  type DepartamentoFormato,
} from '../domain/formato-orden';

@Injectable()
export class DepartamentoFormatoPipe implements PipeTransform<
  string,
  DepartamentoFormato
> {
  transform(valor: string): DepartamentoFormato {
    if (!esDepartamentoFormato(valor)) {
      throw new ValidacionError(
        'El formato indicado no existe: elija DMIT · Instrucción, DMIP · Unidad de Operativos o DMIP · Inspecciones Técnicas y Generales.',
        { departamento: valor },
      );
    }
    return valor;
  }
}
