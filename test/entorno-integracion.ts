/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Pruebas de integración
 * Archivo: entorno-integracion.ts
 * Responsabilidad: Preparar el entorno antes de que se cargue la aplicación.
 * Desarrollador: Steven Matute
 * Fecha: 2026-08-05
 *
 * `appConfig` lee `process.env` AL IMPORTARSE. Si la variable se fijara dentro del
 * archivo de prueba, el módulo ya estaría cargado con el valor anterior y la cabecera
 * de identidad provisional quedaría desactivada.
 */

import 'dotenv/config';

process.env.MODO_IDENTIDAD_PROVISIONAL = 'true';
process.env.TZ = process.env.TZ ?? 'America/Guayaquil';
