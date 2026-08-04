/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Configuración
 * Archivo: app.config.ts
 * Responsabilidad: Exponer de forma tipada la configuración tomada del entorno.
 * Desarrollador: Steven Matute
 * Fecha: 2026-08-04
 */

export interface AppConfig {
  server: {
    port: number;
    prefijoApi: string;
  };
  /** Cadena de conexión que consume Prisma. Ver docs/IMPLEMENTATION_GUIDE.md §15.3 */
  baseDatos: {
    url: string;
  };
  /**
   * Zona horaria de evaluación de las ventanas de carga.
   * CRÍTICO: si queda mal configurada, los cierres ocurren a otra hora sin que nadie lo note.
   */
  zonaHoraria: string;
  /**
   * Habilita la cabecera de identidad de pruebas del IdentidadGuard.
   * DEBE ser falso en producción. Ver docs/IMPLEMENTATION_GUIDE.md §16.3.
   */
  modoIdentidadProvisional: boolean;
}

const aNumero = (valor: string | undefined, porDefecto: number): number => {
  const convertido = Number(valor);
  return Number.isFinite(convertido) ? convertido : porDefecto;
};

const aBooleano = (valor: string | undefined, porDefecto: boolean): boolean => {
  if (valor === undefined) {
    return porDefecto;
  }

  return valor.toLowerCase() === 'true';
};

export const appConfig: AppConfig = {
  server: {
    port: aNumero(process.env.PORT, 3003),
    prefijoApi: 'api/v1',
  },
  baseDatos: {
    url: process.env.DATABASE_URL ?? '',
  },
  zonaHoraria: process.env.TZ ?? 'America/Guayaquil',
  modoIdentidadProvisional: aBooleano(
    process.env.MODO_IDENTIDAD_PROVISIONAL,
    false,
  ),
};
