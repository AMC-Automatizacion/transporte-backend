/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Transporte DAF · optimizador «Cubrir al máximo»
 * Archivo: optimizador-transporte.spec.ts
 * Responsabilidad: Verificar que el optimizador cubre al máximo sin violar la política de asignación.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-10-06
 */

import type {
  ConductorEvaluado,
  ParametrosAsignacion,
  TramoEvaluado,
  VehiculoEvaluado,
} from './asignacion-conductor.policy';
import { franjaDe } from './linea-de-tiempo';
import {
  optimizar,
  type BloqueOptimizable,
  type ConductorOptimizable,
  type EntradaOptimizador,
  type TramoFijo,
} from './optimizador-transporte';
import type { Lugar } from './traslados';

const INICIO = '05:00';
const NORTE: Lugar = { zonalId: 1, sector: 'NORTE' };

const PARAMETROS: ParametrosAsignacion & { compartirVentanaMin: number } = {
  maxJornadaHoras: 14,
  jornadaAvisoHoras: 12,
  descansoMinHoras: 9,
  traslado: { mismaZona: 15, mismoSector: 30, otroSector: 60 },
  tablaTraslados: new Map(),
  costoAviso: 30,
  costoActivarLibre: 120,
  costoArranqueLejos: 20,
  compartirVentanaMin: 30,
};

const tramo = (
  inicio: string,
  fin: string,
  lugar: Lugar = NORTE,
): TramoEvaluado => ({
  franja: franjaDe(inicio, fin, INICIO),
  origen: lugar,
  destino: lugar,
  etiqueta: `${inicio}-${fin}`,
});

let siguienteTramo = 100;
const bloque = (
  clave: string,
  operativoId: number,
  inicio: string,
  fin: string,
  cambios: Partial<BloqueOptimizable> = {},
): BloqueOptimizable => ({
  clave,
  tramoIds: [(siguienteTramo += 1)],
  tramos: [tramo(inicio, fin)],
  tipos: ['COMPLETO'],
  operativoIds: [operativoId],
  personas: 1,
  esMacrooperativo: false,
  esTareaTaller: false,
  vehiculoFijoId: null,
  ...cambios,
});

const conductor = (
  id: number,
  cambios: Partial<ConductorEvaluado> = {},
  extra: Partial<ConductorOptimizable> = {},
): ConductorOptimizable => ({
  conductor: {
    id,
    nombre: `CONDUCTOR ${id}`,
    tipoContrato: 'OCASIONAL',
    turno: null,
    activado: false,
    ausente: false,
    ultimoFinAyer: null,
    ...cambios,
  },
  ventanaTurno: null,
  vehiculoLlevadoId: null,
  vehiculoHabitualId: null,
  ...extra,
});

const vehiculo = (
  id: number,
  cambios: Partial<VehiculoEvaluado> = {},
): VehiculoEvaluado => ({
  id,
  asientos: 4,
  enTaller: false,
  amaneceEn: null,
  ...cambios,
});

const entrada = (cambios: Partial<EntradaOptimizador>): EntradaOptimizador => ({
  bloques: [],
  conductores: [],
  vehiculos: [vehiculo(10), vehiculo(11), vehiculo(12)],
  fijos: [],
  contexto: {
    esFinDeSemana: false,
    ventanaNombramiento: franjaDe('08:00', '16:30', INICIO),
  },
  parametros: PARAMETROS,
  opciones: { activarLibres: false, compartirCarro: false },
  operativosYaCubiertos: 0,
  ...cambios,
});

describe('optimizador · cubrir al máximo', () => {
  it('dos bloques simultáneos con dos conductores: los dos cubiertos y con placas distintas', () => {
    const p = optimizar(
      entrada({
        bloques: [
          bloque('a', 1, '09:00', '11:00'),
          bloque('b', 2, '09:00', '11:00'),
        ],
        conductores: [conductor(1), conductor(2)],
      }),
    );

    expect(p.cubiertos).toBe(2);
    expect(p.total).toBe(2);
    expect(new Set(p.asignaciones.map((a) => a.conductorId)).size).toBe(2);
    expect(new Set(p.asignaciones.map((a) => a.vehiculoId)).size).toBe(2);
    expect(p.sinRecurso).toHaveLength(0);
  });

  it('ordenar por dificultad cubre lo que el orden por hora deja sin recurso', () => {
    // X lo puede hacer cualquiera; Y termina después del nombramiento: solo el ocasional (1).
    const p = optimizar(
      entrada({
        bloques: [
          bloque('x', 1, '15:00', '16:00'),
          bloque('y', 2, '15:30', '18:00'),
        ],
        conductores: [
          conductor(1),
          conductor(2, { tipoContrato: 'NOMBRAMIENTO' }),
        ],
      }),
    );

    expect(p.cubiertos).toBe(2);
    expect(p.asignaciones.find((a) => a.clave === 'y')?.conductorId).toBe(1);
    expect(p.asignaciones.find((a) => a.clave === 'x')?.conductorId).toBe(2);
  });

  it('sin permiso para activar libres, el bloque queda sin recurso y explica por qué', () => {
    const p = optimizar(
      entrada({
        bloques: [bloque('a', 1, '09:00', '11:00')],
        conductores: [conductor(1, { turno: 'LIBRE' })],
      }),
    );

    expect(p.cubiertos).toBe(0);
    expect(p.activaciones).toHaveLength(0);
    expect(p.sinRecurso).toHaveLength(1);
    expect(p.sinRecurso[0].operativoIds).toEqual([1]);
    expect(p.sinRecurso[0].motivo.length).toBeGreaterThan(0);
  });

  it('con «activar libres» propone activarlo, solo si así cubre más', () => {
    const p = optimizar(
      entrada({
        bloques: [
          bloque('a', 1, '09:00', '11:00'),
          bloque('b', 2, '13:00', '14:00'),
        ],
        conductores: [conductor(1), conductor(2, { turno: 'LIBRE' })],
        opciones: { activarLibres: true, compartirCarro: false },
      }),
    );

    // El conductor 1 cubre los dos sin solaparse: no hace falta el libre.
    expect(p.cubiertos).toBe(2);
    expect(p.activaciones).toHaveLength(0);

    const conLibre = optimizar(
      entrada({
        bloques: [
          bloque('a', 1, '09:00', '11:00'),
          bloque('b', 2, '09:00', '11:00'),
        ],
        conductores: [conductor(1), conductor(2, { turno: 'LIBRE' })],
        opciones: { activarLibres: true, compartirCarro: false },
      }),
    );
    expect(conLibre.cubiertos).toBe(2);
    expect(conLibre.activaciones.map((a) => a.conductorId)).toEqual([2]);
  });

  it('prefiere el vehículo que el conductor se llevó a casa (se le repite al día siguiente)', () => {
    const p = optimizar(
      entrada({
        bloques: [bloque('a', 1, '09:00', '11:00')],
        conductores: [
          conductor(1, {}, { vehiculoLlevadoId: 12, vehiculoHabitualId: 11 }),
        ],
      }),
    );

    expect(p.asignaciones[0].vehiculoId).toBe(12);
  });

  it('no usa una placa en taller ni una en la que no caben las personas', () => {
    const p = optimizar(
      entrada({
        bloques: [bloque('a', 1, '09:00', '11:00', { personas: 6 })],
        conductores: [conductor(1)],
        vehiculos: [
          vehiculo(10, { enTaller: true, asientos: 10 }),
          vehiculo(11, { asientos: 4 }),
          vehiculo(12, { asientos: 8 }),
        ],
      }),
    );

    expect(p.asignaciones[0].vehiculoId).toBe(12);
  });

  it('lo asignado a mano es fijo: su placa no se reutiliza en la misma franja', () => {
    const fijo: TramoFijo = {
      tramoId: 1,
      conductorId: 2,
      vehiculoId: 10,
      tramo: tramo('09:00', '11:00'),
      tipo: 'COMPLETO',
      personas: 1,
      esMacrooperativo: false,
    };
    const p = optimizar(
      entrada({
        bloques: [bloque('a', 1, '09:30', '10:30')],
        conductores: [conductor(1), conductor(2)],
        vehiculos: [vehiculo(10), vehiculo(11)],
        fijos: [fijo],
        operativosYaCubiertos: 1,
      }),
    );

    expect(p.asignaciones[0].conductorId).toBe(1);
    expect(p.asignaciones[0].vehiculoId).toBe(11);
    expect(p.cubiertos).toBe(2);
    expect(p.total).toBe(2);
  });

  it('la TAREA de taller usa su vehículo aunque esté en taller', () => {
    const p = optimizar(
      entrada({
        bloques: [
          bloque('t', 0, '08:00', '09:00', {
            operativoIds: [],
            personas: 0,
            esTareaTaller: true,
            vehiculoFijoId: 10,
            tipos: ['TAREA'],
          }),
        ],
        conductores: [conductor(1)],
        vehiculos: [vehiculo(10, { enTaller: true })],
      }),
    );

    expect(p.asignaciones).toHaveLength(1);
    expect(p.asignaciones[0].vehiculoId).toBe(10);
  });
});

describe('optimizador · compartir carro', () => {
  const base = (
    compartirCarro: boolean,
    cambios: Partial<BloqueOptimizable> = {},
  ) =>
    optimizar(
      entrada({
        bloques: [
          bloque('a', 1, '09:00', '11:00'),
          bloque('b', 2, '09:15', '11:00', cambios),
        ],
        conductores: [conductor(1)],
        opciones: { activarLibres: false, compartirCarro },
      }),
    );

  it('un solo conductor, dos operativos compatibles: el segundo comparte carro', () => {
    const p = base(true);

    expect(p.cubiertos).toBe(2);
    expect(p.compartidos).toHaveLength(1);
    expect(p.sinRecurso).toHaveLength(0);
  });

  it('sin la opción, el segundo queda sin recurso', () => {
    const p = base(false);

    expect(p.cubiertos).toBe(1);
    expect(p.compartidos).toHaveLength(0);
    expect(p.sinRecurso).toHaveLength(1);
  });

  it('un macrooperativo no comparte', () => {
    expect(base(true, { esMacrooperativo: true }).compartidos).toHaveLength(0);
  });

  it('fuera de la ventana de ±30 minutos no comparte', () => {
    const p = optimizar(
      entrada({
        bloques: [
          bloque('a', 1, '09:00', '11:00'),
          bloque('b', 2, '10:00', '11:00'),
        ],
        conductores: [conductor(1)],
        opciones: { activarLibres: false, compartirCarro: true },
      }),
    );
    expect(p.compartidos).toHaveLength(0);
  });

  it('si no caben las personas no comparte', () => {
    expect(base(true, { personas: 4 }).compartidos).toHaveLength(0);
  });
});

describe('optimizador · macrooperativo prioritario (2026-10-07)', () => {
  it('cuando compite por el único conductor, el macrooperativo se cubre primero', () => {
    // Mismo horario, un solo conductor y sin compartir: solo uno puede cubrirse. Aunque el normal
    // empiece antes, el que pide vehículo exclusivo gana el conductor.
    const p = optimizar(
      entrada({
        bloques: [
          bloque('normal', 1, '09:00', '11:00'),
          bloque('macro', 2, '09:15', '11:00', { esMacrooperativo: true }),
        ],
        conductores: [conductor(1)],
      }),
    );

    expect(p.cubiertos).toBe(1);
    expect(p.asignaciones.map((a) => a.clave)).toEqual(['macro']);
    expect(p.sinRecurso.map((s) => s.clave)).toEqual(['normal']);
  });

  it('sin competencia, el orden no cambia lo que se cubre', () => {
    const p = optimizar(
      entrada({
        bloques: [
          bloque('normal', 1, '09:00', '11:00'),
          bloque('macro', 2, '09:00', '11:00', { esMacrooperativo: true }),
        ],
        conductores: [conductor(1), conductor(2)],
      }),
    );

    expect(p.cubiertos).toBe(2);
  });
});
