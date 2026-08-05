/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Arranque
 * Archivo: main.ts
 * Responsabilidad: Arrancar la aplicación con su prefijo, CORS, validación y filtro de excepciones.
 * Desarrollador: Steven Matute
 * Fecha: 2026-08-04
 */

import 'dotenv/config';

import { Logger, ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import express from 'express';

import { appConfig } from './config/app.config';
import { AppModule } from './app.module';
import { AllExceptionsFilter } from './common/filters/http-exception.filter';
import { correlacionMiddleware } from './common/interceptors/correlacion.middleware';
import { LoggingInterceptor } from './common/interceptors/logging.interceptor';
import { LoggerService } from './common/logger/logger.service';

async function bootstrap() {
  const logger = new Logger('Arranque');
  // bufferLogs retiene los mensajes de arranque anteriores a useLogger y los vuelca
  // por el registrador definitivo. Sin esto, las primeras líneas salen sin formato.
  const app = await NestFactory.create(AppModule, { bufferLogs: true });

  // PRIMERO de todo: el identificador de correlación debe estar disponible para
  // cualquier petición, incluidas las que no emparejan con ninguna ruta.
  app.use(correlacionMiddleware);

  // Todas las rutas cuelgan de /api/v1. Ver docs/FASE4-arquitectura-tecnica.md §8.1.
  app.setGlobalPrefix(appConfig.server.prefijoApi);

  // Lista blanca de orígenes configurable por CORS_ORIGINS (separados por coma). Cuando el
  // cliente envía credenciales el navegador rechaza '*', por eso se usa el origen exacto con
  // credentials:true. Sin CORS_ORIGINS se refleja el origen de la petición.
  const origenes = (process.env.CORS_ORIGINS ?? '')
    .split(',')
    .map((origen) => origen.trim())
    .filter(Boolean);
  app.enableCors({
    origin: origenes.length > 0 ? origenes : true,
    credentials: true,
  });

  // whitelist + forbidNonWhitelisted son la garantía de que la DAF no pueda escribir campos
  // fuera de contrato. Ver docs/IMPLEMENTATION_GUIDE.md §16.2.
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );

  const raizCargas = join(process.cwd(), 'uploads');
  if (!existsSync(raizCargas)) {
    mkdirSync(raizCargas, { recursive: true });
  }
  app.use('/uploads', express.static(raizCargas));

  // Toda la aplicación emite el mismo formato estructurado, incluidos los mensajes
  // internos de NestJS: un registro donde la mitad de las líneas son JSON y la otra
  // mitad texto con color no es explotable.
  const registro = app.get(LoggerService);
  app.useLogger(registro);
  app.useGlobalInterceptors(new LoggingInterceptor(registro));
  app.useGlobalFilters(new AllExceptionsFilter(registro));

  // Sin esto, OnModuleDestroy nunca se ejecuta ante SIGTERM o SIGINT y la conexión de
  // Prisma queda abierta al detener el contenedor. Ver docs/IMPLEMENTATION_GUIDE.md §13.2.
  app.enableShutdownHooks();

  // RT-05: la cabecera de identidad de pruebas nunca debe quedar activa en producción.
  if (appConfig.modoIdentidadProvisional) {
    logger.warn(
      'MODO_IDENTIDAD_PROVISIONAL está ACTIVO: la identidad se toma de una cabecera de pruebas. No usar en producción.',
    );
  }

  await app.listen(appConfig.server.port);
  logger.log(
    `Cuadro de Colores escuchando en http://localhost:${appConfig.server.port}/${appConfig.server.prefijoApi} · zona horaria ${appConfig.zonaHoraria}`,
  );
}

void bootstrap();
