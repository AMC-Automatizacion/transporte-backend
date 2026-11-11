/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Reportes · generador
 * Archivo: almacen-reportes.ts
 * Responsabilidad: Guardar, leer y borrar los archivos del centro de descargas, siempre cifrados.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-10
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 * CIFRADOS EN DISCO (decisión del 2026-11-10). Los reportes llevan nombres y cargos del personal, y
 * es lo primero que el sistema guarda en disco desde que se retiró `/uploads` (2026-08-17). Una
 * copia del volumen no debe ser una copia de la nómina.
 *
 * Formato: «SGR1» (4 bytes) · vector inicial (12) · texto cifrado · etiqueta GCM (16). AES-256-GCM
 * autentica: un archivo alterado falla al descifrar en lugar de entregar basura.
 *
 * NADA DE RUTAS DEL CLIENTE: el nombre en disco es el uuid de la ejecución; `ruta` se valida antes
 * de abrir. El directorio no lo publica ningún servidor estático: solo sale por el endpoint de
 * descarga, que vuelve a comprobar dueño y permiso.
 *
 * SE ESCRIBE EN UN TEMPORAL y se renombra al terminar: nunca queda un archivo a medias con el
 * nombre definitivo.
 * ═══════════════════════════════════════════════════════════════════════════════
 */

import { Injectable } from '@nestjs/common';
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, open, rename, rm, stat } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { Transform, type Readable, type Writable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

import { appConfig } from '../../../config/app.config';
import { CifradoNoConfiguradoError } from '../application/errores-reportes';

const MAGIA = Buffer.from('SGR1');
const LARGO_IV = 12;
const LARGO_ETIQUETA = 16;
const CABECERA = MAGIA.length + LARGO_IV;
const RUTA_VALIDA = /^[0-9a-f-]{36}\.rep$/;

/** Una escritura en curso: se escribe en `destino` y se cierra con `terminar`. */
export interface EscrituraReporte {
  destino: Writable;
  /** Espera a que el archivo quede completo y con su nombre definitivo. */
  terminar(): Promise<{ ruta: string; bytes: number }>;
  /** Borra lo escrito (fallo o cancelación). */
  descartar(): Promise<void>;
}

@Injectable()
export class AlmacenReportes {
  private readonly directorio = resolve(appConfig.reportes.directorio);

  /** ¿Hay clave? Sin ella no se genera nada (lo dice el arranque). */
  get disponible(): boolean {
    return /^[0-9a-f]{64}$/i.test(appConfig.reportes.claveCifrado);
  }

  async abrirEscritura(id: string): Promise<EscrituraReporte> {
    const clave = this.clave();
    await mkdir(this.directorio, { recursive: true });
    const ruta = `${id}.rep`;
    const temporal = join(this.directorio, `${id}.tmp`);
    const iv = randomBytes(LARGO_IV);
    const cifra = createCipheriv('aes-256-gcm', clave, iv);
    let bytes = 0;
    let cabeceraEscrita = false;
    const cifrador = new Transform({
      transform(trozo: Buffer, _codificacion, listo) {
        bytes += trozo.length;
        const cifrado = cifra.update(trozo);
        if (!cabeceraEscrita) {
          cabeceraEscrita = true;
          listo(null, Buffer.concat([MAGIA, iv, cifrado]));
          return;
        }
        listo(null, cifrado);
      },
      flush(listo) {
        const final = cifra.final();
        const etiqueta = cifra.getAuthTag();
        listo(
          null,
          Buffer.concat([
            ...(cabeceraEscrita ? [] : [MAGIA, iv]),
            final,
            etiqueta,
          ]),
        );
      },
    });
    const escrito = pipeline(cifrador, createWriteStream(temporal));
    // Si nadie espera aún, que un fallo no quede como promesa rechazada sin atender.
    escrito.catch(() => undefined);
    return {
      destino: cifrador,
      terminar: async () => {
        await escrito;
        await rename(temporal, join(this.directorio, ruta));
        return { ruta, bytes };
      },
      descartar: async () => {
        cifrador.destroy();
        await escrito.catch(() => undefined);
        await rm(temporal, { force: true });
      },
    };
  }

  /** El archivo descifrado, como stream. */
  async abrirLectura(ruta: string): Promise<Readable> {
    const clave = this.clave();
    const archivo = this.rutaSegura(ruta);
    const { size } = await stat(archivo);
    const manija = await open(archivo, 'r');
    const cabecera = Buffer.alloc(CABECERA);
    const etiqueta = Buffer.alloc(LARGO_ETIQUETA);
    try {
      await manija.read(cabecera, 0, CABECERA, 0);
      await manija.read(etiqueta, 0, LARGO_ETIQUETA, size - LARGO_ETIQUETA);
    } finally {
      await manija.close();
    }
    if (!cabecera.subarray(0, MAGIA.length).equals(MAGIA)) {
      throw new Error(`El archivo ${ruta} no es un reporte cifrado.`);
    }
    const descifra = createDecipheriv(
      'aes-256-gcm',
      clave,
      cabecera.subarray(MAGIA.length),
    );
    descifra.setAuthTag(etiqueta);
    const cuerpo = createReadStream(archivo, {
      start: CABECERA,
      end: size - LARGO_ETIQUETA - 1,
    });
    cuerpo.on('error', (error) => descifra.destroy(error));
    return cuerpo.pipe(descifra);
  }

  /** Borra un archivo; si ya no está, no es un error. */
  async borrar(ruta: string): Promise<void> {
    await rm(this.rutaSegura(ruta), { force: true });
  }

  private rutaSegura(ruta: string): string {
    if (!RUTA_VALIDA.test(ruta)) {
      throw new Error(`Ruta de reporte no válida: ${ruta}`);
    }
    return join(this.directorio, ruta);
  }

  private clave(): Buffer {
    if (!this.disponible) throw new CifradoNoConfiguradoError();
    return Buffer.from(appConfig.reportes.claveCifrado, 'hex');
  }
}
