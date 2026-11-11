/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Reportes · generador
 * Archivo: almacen-reportes.spec.ts
 * Responsabilidad: Fijar que el archivo queda cifrado en disco y se recupera igual, y que sin clave no se guarda.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-10
 */

import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Readable } from 'node:stream';

import { appConfig } from '../../../config/app.config';
import { AlmacenReportes } from './almacen-reportes';

const leer = async (flujo: Readable): Promise<string> => {
  const partes: Buffer[] = [];
  for await (const parte of flujo) partes.push(parte as Buffer);
  return Buffer.concat(partes).toString('utf8');
};

const TEXTO = 'Juan Pérez;Inspector\r\nMaría López;Agente\r\n';

describe('almacén cifrado de reportes', () => {
  const original = { ...appConfig.reportes };
  let directorio: string;

  beforeEach(async () => {
    directorio = await mkdtemp(join(tmpdir(), 'reportes-'));
    appConfig.reportes.directorio = directorio;
    appConfig.reportes.claveCifrado = 'ab'.repeat(32);
  });

  afterEach(async () => {
    Object.assign(appConfig.reportes, original);
    await rm(directorio, { recursive: true, force: true });
  });

  it('guarda cifrado y devuelve el mismo contenido', async () => {
    const almacen = new AlmacenReportes();
    const id = randomUUID();
    const escritura = await almacen.abrirEscritura(id);
    escritura.destino.write('Juan Pérez;Inspector\r\n');
    escritura.destino.end('María López;Agente\r\n');
    const { ruta, bytes } = await escritura.terminar();

    expect(ruta).toBe(`${id}.rep`);
    expect(bytes).toBe(Buffer.byteLength(TEXTO));
    const enDisco = await readFile(join(directorio, ruta));
    expect(enDisco.subarray(0, 4).toString()).toBe('SGR1');
    expect(enDisco.toString('utf8')).not.toContain('Pérez');
    expect(await leer(await almacen.abrirLectura(ruta))).toBe(TEXTO);
  });

  it('descartar no deja el temporal', async () => {
    const almacen = new AlmacenReportes();
    const escritura = await almacen.abrirEscritura(randomUUID());
    escritura.destino.write('parcial');
    await escritura.descartar();
    expect(await readdir(directorio)).toEqual([]);
  });

  it('un archivo alterado no se entrega', async () => {
    const almacen = new AlmacenReportes();
    const escritura = await almacen.abrirEscritura(randomUUID());
    escritura.destino.end('dato');
    const { ruta } = await escritura.terminar();
    const contenido = await readFile(join(directorio, ruta));
    contenido[17] ^= 0xff;
    await writeFile(join(directorio, ruta), contenido);
    await expect(leer(await almacen.abrirLectura(ruta))).rejects.toThrow();
  });

  it('sin clave no se guarda nada (503)', async () => {
    appConfig.reportes.claveCifrado = '';
    await expect(
      new AlmacenReportes().abrirEscritura(randomUUID()),
    ).rejects.toMatchObject({ statusCode: 503 });
  });

  it('no abre una ruta que no sea de un reporte', async () => {
    await expect(
      new AlmacenReportes().abrirLectura('../../etc/passwd'),
    ).rejects.toThrow('Ruta de reporte no válida');
  });
});
