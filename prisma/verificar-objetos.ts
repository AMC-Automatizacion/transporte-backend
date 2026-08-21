/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Persistencia
 * Archivo: verificar-objetos.ts
 * Responsabilidad: Comprobar que las restricciones e índices que Prisma no expresa
 *                  siguen presentes en la base tras cada migración estructural.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-08-05
 *
 * Motivo: Prisma no conoce las restricciones CHECK ni los predicados de índice. Al
 * regenerar una tabla puede perderlos sin avisar, y el defecto solo se notaría el día
 * en que la base admita un dato que jamás debió aceptar. Ver prisma/README.md.
 *
 * Uso: npm run prisma:verificar
 */

import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

/** Restricciones de verificación esperadas. Fuente: migración 0002. */
const RESTRICCIONES_ESPERADAS = [
  'ck_operativo_hora_inicio',
  'ck_operativo_hora_fin',
  'ck_operativo_duracion',
  'ck_operativo_punto',
  'ck_operativo_tipo',
  'ck_operativo_transporte',
  'ck_operativo_secuencial',
  'ck_operativo_version',
  'ck_disponibilidad_sujeto',
  'ck_disponibilidad_rango',
  'ck_formulario_numero',
  'ck_formulario_color_fondo',
  'ck_formulario_color_acento',
  'ck_formulario_vigencia',
  'ck_formulario_compartido',
  'ck_cuadro_semana',
  'ck_cuadro_cierre',
  'ck_ventana_horas',
  'ck_ventana_dias',
  'ck_capacidad_positiva',
  'ck_historial_horas',
  'ck_solicitud_cantidad',
  'ck_parametro_valor',
  'ck_parametro_rango',
  // 2026-08-20: un operativo no puede ser adicional de sí mismo.
  'ck_operativo_origen',
];

/**
 * Índices con predicado esperados. Fuente: migración 0003 y la del 2026-08-20.
 *
 * LOS TRES ÚLTIMOS SE SUMARON CON EL ADICIONAL DEL DÍA, y los dos únicos son los que
 * más importa vigilar de toda esta lista: si una migración futura los recreara sin su
 * predicado, la base volvería a exigir que el secuencial fuera único entre ordinarios y
 * adicionales juntos. Nada fallaría al desplegar; fallaría el día en que alguien
 * intentara registrar el primer adicional de un formulario que ya lleva un operativo.
 */
const INDICES_PARCIALES_ESPERADOS = [
  'idx_operativo_conductor',
  'idx_operativo_vehiculo',
  'idx_operativo_alerta',
  'idx_historial_pesadas',
  'idx_disponibilidad_func',
  'idx_disponibilidad_cond',
  'idx_funcionario_area',
  'uq_orden_vigente',
  'uq_operativo_cuad_form_sec',
  'uq_operativo_cuad_form_sec_adic',
  'idx_operativo_origen',
];

// 29 desde el 2026-08-19: se sumaron t_rol_auth -homologacion con Auth central- y
// t_usuario_rol -una persona puede tener varios roles-.
const TABLAS_ESPERADAS = 29;
const ENUMERADOS_ESPERADOS = 11;

async function verificar(): Promise<void> {
  const fallos: string[] = [];

  const tablas = await prisma.$queryRaw<{ total: bigint }[]>`
    SELECT count(*)::bigint AS total FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name LIKE 't\\_%'`;
  const totalTablas = Number(tablas[0].total);
  if (totalTablas !== TABLAS_ESPERADAS) {
    fallos.push(`Tablas: se esperaban ${TABLAS_ESPERADAS} y hay ${totalTablas}.`);
  }

  const enumerados = await prisma.$queryRaw<{ total: bigint }[]>`
    SELECT count(*)::bigint AS total FROM pg_type WHERE typtype = 'e'`;
  const totalEnumerados = Number(enumerados[0].total);
  if (totalEnumerados !== ENUMERADOS_ESPERADOS) {
    fallos.push(
      `Enumerados: se esperaban ${ENUMERADOS_ESPERADOS} y hay ${totalEnumerados}.`,
    );
  }

  const restricciones = await prisma.$queryRaw<{ conname: string }[]>`
    SELECT conname FROM pg_constraint WHERE contype = 'c' AND conname LIKE 'ck\\_%'`;
  const presentes = new Set(restricciones.map((fila) => fila.conname));
  for (const esperada of RESTRICCIONES_ESPERADAS) {
    if (!presentes.has(esperada)) {
      fallos.push(`Falta la restricción de verificación ${esperada}.`);
    }
  }

  const indices = await prisma.$queryRaw<{ relname: string }[]>`
    SELECT c.relname FROM pg_index i
    JOIN pg_class c ON c.oid = i.indexrelid
    WHERE i.indpred IS NOT NULL`;
  const indicesPresentes = new Set(indices.map((fila) => fila.relname));
  for (const esperado of INDICES_PARCIALES_ESPERADOS) {
    if (!indicesPresentes.has(esperado)) {
      fallos.push(
        `El índice ${esperado} no existe o perdió su predicado: dejó de ser parcial.`,
      );
    }
  }

  if (fallos.length > 0) {
    /* eslint-disable no-console */
    console.error('\nVERIFICACIÓN FALLIDA\n');
    fallos.forEach((fallo) => console.error(`  · ${fallo}`));
    console.error(
      '\nRevise la última migración: pudo regenerar una tabla y perder estos objetos.',
    );
    console.error('Ver prisma/README.md.\n');
    /* eslint-enable no-console */
    process.exitCode = 1;
    return;
  }

  /* eslint-disable-next-line no-console */
  console.log(
    `Verificación correcta: ${totalTablas} tablas, ${totalEnumerados} enumerados, ` +
      `${RESTRICCIONES_ESPERADAS.length} restricciones y ${INDICES_PARCIALES_ESPERADOS.length} índices parciales.`,
  );
}

verificar()
  .catch((error: unknown) => {
    /* eslint-disable-next-line no-console */
    console.error('No se pudo verificar la base:', error);
    process.exitCode = 1;
  })
  .finally(() => {
    void prisma.$disconnect();
  });
