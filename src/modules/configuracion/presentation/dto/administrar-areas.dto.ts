/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Formularios y catálogos
 * Archivo: administrar-areas.dto.ts
 * Responsabilidad: Validar el conjunto de áreas que se pide para un formulario.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-08-27
 *
 * SE MANDA EL CONJUNTO ENTERO, no un alta ni una baja. El servidor iguala lo que hay a lo
 * que llega, y así no existe el instante intermedio en que el formulario se queda sin
 * ninguna área —que es un estado que la aplicación no sabe explicar—.
 *
 * `@IsEnum` sobre cada elemento es lo que impide que llegue un área inventada: la lista
 * de valores admitidos la da Prisma, no una constante escrita aquí, así que retirar un
 * área del enumerado la retira también de este contrato sin tocar este archivo.
 */

import { AreaPersonal } from '@prisma/client';
import { ArrayNotEmpty, IsArray, IsEnum } from 'class-validator';

/** El 400 de un conjunto vacío, para el funcionario (2026-12-01). */
export const MENSAJE_SIN_AREAS =
  'Elija al menos un área: sin ninguna, el formulario no ofrece personal al registrar.';

export class ReemplazarAreasDto {
  /**
   * Las áreas que el formulario debe admitir a partir de ahora.
   *
   * `ArrayNotEmpty` rechaza la lista vacía aquí, en el borde, con un mensaje de campo. El
   * servicio la vuelve a comprobar y explica la consecuencia —el selector de personal se
   * queda vacío sin decir por qué—, porque un rechazo de formato y uno de negocio no se
   * leen igual.
   */
  @IsEnum(AreaPersonal, {
    each: true,
    message: 'El área indicada no es un área de personal del cuadro.',
  })
  @ArrayNotEmpty({ message: MENSAJE_SIN_AREAS })
  @IsArray({ message: MENSAJE_SIN_AREAS })
  areas!: AreaPersonal[];
}
