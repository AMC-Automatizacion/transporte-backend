/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Identidad y acceso
 * Archivo: identidad.module.ts
 * Responsabilidad: Componer el submódulo de sesión con Auth central.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-08-17
 *
 * SÉPTIMO SUBMÓDULO, y el primero que no es de negocio. Los seis de
 * docs/IMPLEMENTATION_GUIDE.md §6 son contextos del cuadro; éste es el ingreso al
 * sistema, que no pertenece a ninguno de ellos y los precede a todos.
 *
 * NO EXPORTA NADA. Ningún submódulo de negocio necesita hablar con la sesión: la
 * identidad les llega ya resuelta en `request.user`, que es lo que pone `IdentidadGuard`.
 * Un submódulo que exporta lo que nadie importa acaba importándose «por si acaso».
 */

import { Module } from '@nestjs/common';

import { SesionService } from './application/sesion.service';
import { UsuarioSesionRepository } from './infrastructure/usuario-sesion.repository';
import { SesionController } from './presentation/sesion.controller';

@Module({
  controllers: [SesionController],
  providers: [SesionService, UsuarioSesionRepository],
})
export class IdentidadModule {}
