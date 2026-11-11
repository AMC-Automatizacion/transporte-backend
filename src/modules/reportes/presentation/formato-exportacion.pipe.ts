/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Reportes · exportaciones
 * Archivo: formato-exportacion.pipe.ts
 * Responsabilidad: Validar el formato de exportación que viaja en la ruta (`pdf` o `xlsx`).
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-09
 *
 * Otro valor responde 400 con un mensaje para el funcionario, antes de leer nada.
 */

import { Injectable, type PipeTransform } from '@nestjs/common';

import { ValidacionError } from '../../../common/errors/errores-dominio';
import {
  FORMATOS_EXPORTACION,
  type FormatoExportacion,
} from '../application/generador-reportes.service';

@Injectable()
export class FormatoExportacionPipe implements PipeTransform<
  string,
  FormatoExportacion
> {
  transform(valor: string): FormatoExportacion {
    if (!(FORMATOS_EXPORTACION as readonly string[]).includes(valor)) {
      throw new ValidacionError(
        'El formato de exportación no existe: elija PDF, Excel o CSV.',
        { formato: valor },
      );
    }
    return valor as FormatoExportacion;
  }
}
