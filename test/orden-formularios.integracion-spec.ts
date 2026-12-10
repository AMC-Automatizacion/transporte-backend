/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Formularios del cuadro
 * Archivo: orden-formularios.integracion-spec.ts
 * Responsabilidad: Verificar la migración 20261204120000 contra la base real: Limpiaparabrisas al 2,
 *                  PMO al 3 y el transporte sugerido de Limpiaparabrisas.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-12-04
 *
 * EXIGE LA BASE LEVANTADA (`npm run test:integracion`, sobre `transportedb_pruebas`).
 *
 * La base de pruebas no tiene los formularios institucionales (cada suite crea los suyos). Si faltan,
 * esta prueba crea PMO (2) y LIMPIA (3) con la numeración de origen, corre el bloque de la migración
 * —el mismo SQL del archivo— y comprueba el resultado; lo corre dos veces para probar que es
 * idempotente. Al terminar borra lo que creó y su traza. Si la base ya los tuviera, solo comprueba el
 * estado final.
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { PrismaClient } from '@prisma/client';

const MIGRACION = join(
  __dirname,
  '..',
  'prisma',
  'migrations',
  '20261204120000_limpiaparabrisas_2_pmo_3',
  'migration.sql',
);
const CORRELACION = 'migracion-20261204120000';

/** El bloque `DO $$ … $$;` de la migración: una sola sentencia, sin el BEGIN/COMMIT. */
const bloqueDeLaMigracion = (): string => {
  const sql = readFileSync(MIGRACION, 'utf8');
  const inicio = sql.indexOf('DO $$');
  const fin = sql.indexOf('END $$;') + 'END $$;'.length;
  return sql.slice(inicio, fin);
};

type Fila = {
  form_id: number;
  form_numero: number;
  form_orden: number;
  form_codigo: string;
  form_color_nombre: string;
  form_tipo_transporte_defecto: string;
};

describe('Migración 20261204120000 · Limpiaparabrisas al 2, PMO al 3', () => {
  const prisma = new PrismaClient();
  const creados: number[] = [];

  const leer = async (): Promise<Record<string, Fila>> => {
    const filas = await prisma.$queryRawUnsafe<Fila[]>(
      `SELECT form_id, form_numero, form_orden, form_codigo, form_color_nombre,
              form_tipo_transporte_defecto::text AS form_tipo_transporte_defecto
         FROM public.t_formulario WHERE form_codigo IN ('PMO', 'LIMPIA')`,
    );
    return Object.fromEntries(filas.map((fila) => [fila.form_codigo, fila]));
  };

  /** Crea el formulario con la numeración de origen si la base de pruebas no lo tiene. */
  const asegurar = async (
    codigo: string,
    numero: number,
    nombre: string,
    color: string,
    colorNombre: string,
  ) => {
    const existe = await prisma.$queryRawUnsafe<{ form_id: number }[]>(
      `SELECT form_id FROM public.t_formulario WHERE form_codigo = $1`,
      codigo,
    );
    if (existe.length > 0) return;
    const [fila] = await prisma.$queryRawUnsafe<{ form_id: number }[]>(
      `INSERT INTO public.t_formulario (
         form_numero, form_codigo, form_nombre, form_color_fondo, form_color_acento, form_color_nombre,
         form_rol_dueno, form_politica_vehiculo, form_orden, form_tipo_transporte_defecto
       ) VALUES ($1, $2, $3, $4, $4, $5, 'DMIP_OPERATIVOS', $6::e_politica_vehiculo, $1, 'PROPIOS_MEDIOS')
       RETURNING form_id`,
      numero,
      codigo,
      nombre,
      color,
      colorNombre,
      codigo === 'LIMPIA' ? 'NO_APLICA' : 'CONDICIONAL',
    );
    creados.push(fila.form_id);
  };

  beforeAll(async () => {
    await asegurar('PMO', 2, 'CONTROL DE PUNTO DE MANDO OPERATIVO (PMO)', '#FDE7CF', 'Naranja claro');
    await asegurar('LIMPIA', 3, 'OPERATIVOS DE CONTROL LIMPIAPARABRISAS', '#CFE0FD', 'Azul');
  });

  afterAll(async () => {
    if (creados.length > 0) {
      await prisma.$executeRawUnsafe(
        `DELETE FROM public.t_auditoria WHERE audi_correlacion = $1 AND audi_entidad_id = ANY($2::int[])`,
        CORRELACION,
        creados,
      );
      await prisma.$executeRawUnsafe(
        `DELETE FROM public.t_formulario WHERE form_id = ANY($1::int[])`,
        creados,
      );
    }
    await prisma.$disconnect();
  });

  it('intercambia número y orden, conserva el color y deja LIMPIA con «Vehículo de otra institución»', async () => {
    await prisma.$executeRawUnsafe(bloqueDeLaMigracion());
    const { PMO, LIMPIA } = await leer();

    expect(LIMPIA).toMatchObject({
      form_numero: 2,
      form_orden: 2,
      form_color_nombre: 'Azul',
      form_tipo_transporte_defecto: 'OTRA_INSTITUCION',
    });
    expect(PMO).toMatchObject({
      form_numero: 3,
      form_orden: 3,
      form_color_nombre: 'Naranja claro',
      form_tipo_transporte_defecto: 'PROPIOS_MEDIOS',
    });
  });

  it('el orden de los catálogos pone a LIMPIA antes que PMO', async () => {
    const orden = await prisma.$queryRawUnsafe<{ form_codigo: string }[]>(
      `SELECT form_codigo FROM public.t_formulario
        WHERE form_codigo IN ('PMO', 'LIMPIA') ORDER BY form_orden`,
    );
    expect(orden.map((fila) => fila.form_codigo)).toEqual(['LIMPIA', 'PMO']);
  });

  it('es idempotente: correrla otra vez no cambia nada ni deja más traza', async () => {
    const antes = await leer();
    const trazaAntes = await prisma.$queryRawUnsafe<{ n: bigint }[]>(
      `SELECT COUNT(*) AS n FROM public.t_auditoria WHERE audi_correlacion = $1`,
      CORRELACION,
    );

    await prisma.$executeRawUnsafe(bloqueDeLaMigracion());

    expect(await leer()).toEqual(antes);
    const trazaDespues = await prisma.$queryRawUnsafe<{ n: bigint }[]>(
      `SELECT COUNT(*) AS n FROM public.t_auditoria WHERE audi_correlacion = $1`,
      CORRELACION,
    );
    expect(trazaDespues[0].n).toBe(trazaAntes[0].n);
  });
});
