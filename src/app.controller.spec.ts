/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Estado del servicio
 * Archivo: app.controller.spec.ts
 * Responsabilidad: Verificar que el punto de comprobación responde el estado del servicio.
 * Desarrollador: Steven Matute
 * Fecha: 2026-08-04
 */

import { Test, TestingModule } from '@nestjs/testing';
import { AppController } from './app.controller';
import { AppService } from './app.service';

describe('AppController', () => {
  let appController: AppController;

  beforeEach(async () => {
    const app: TestingModule = await Test.createTestingModule({
      controllers: [AppController],
      providers: [AppService],
    }).compile();

    appController = app.get<AppController>(AppController);
  });

  describe('estado', () => {
    it('devuelve el servicio y su estado', () => {
      expect(appController.obtenerEstado()).toEqual({
        servicio: 'transporte-backend',
        estado: 'operativo',
      });
    });
  });
});
