/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Personal elegible
 * Archivo: personal-elegible.service.spec.ts
 * Responsabilidad: Verificar el caso 4 del plan y lo que la respuesta NO contiene.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-08-05
 */

import {
  AreaPersonal,
  RolDepartamental,
  TipoContrato,
  type Funcionario,
} from '@prisma/client';

import type { FormulariosService } from '../../configuracion/application/formularios.service';
import type { DisponibilidadService } from './disponibilidad.service';
import type { FuncionariosService } from './funcionarios.service';
import { PersonalElegibleService } from './personal-elegible.service';
import { aFechaUtc } from './reglas-personal';

const dia = (texto: string): Date => aFechaUtc(texto) as Date;

const persona = (
  id: number,
  area: AreaPersonal,
  apellidos: string,
): Funcionario =>
  ({
    id,
    cedula: `171003406${id}`,
    apellidos,
    nombres: 'NOMBRE',
    telefono: '98 514 4231',
    cargo: 'Inspector',
    area,
    tipoContrato: TipoContrato.NOMBRAMIENTO,
    direccion: RolDepartamental.DMIP_INSPECCIONES,
    activo: true,
    creadoEn: new Date(),
    actualizadoEn: new Date(),
  }) as Funcionario;

const CANDIDATOS = [
  persona(1, AreaPersonal.GENERAL, 'BENAVIDES'),
  persona(2, AreaPersonal.TECNICO, 'SEGOVIA'),
  persona(3, AreaPersonal.GENERAL, 'YUNDA'),
];

const armar = (
  opciones: {
    areas?: AreaPersonal[];
    candidatos?: Funcionario[];
    ausentes?: number[];
  } = {},
) => {
  const {
    areas = [AreaPersonal.GENERAL, AreaPersonal.TECNICO],
    candidatos = CANDIDATOS,
    ausentes = [],
  } = opciones;

  const listarPorAreas = jest.fn().mockResolvedValue(candidatos);

  const servicio = new PersonalElegibleService(
    {
      obtenerDefinicion: jest.fn().mockResolvedValue({
        id: 8,
        codigo: 'INSP',
        areas: areas.map((area) => ({ area, esCompartida: false })),
      }),
    } as unknown as FormulariosService,
    { listarPorAreas } as unknown as FuncionariosService,
    {
      ausentesEntre: jest.fn().mockResolvedValue(new Set(ausentes)),
    } as unknown as DisponibilidadService,
  );

  return { servicio, listarPorAreas };
};

const CONSULTA = {
  formularioCodigo: 'INSP',
  desde: dia('2026-08-06'),
  hasta: dia('2026-08-06'),
};

describe('PersonalElegibleService', () => {
  it('devuelve el personal de las áreas que admite el formulario', async () => {
    const { servicio, listarPorAreas } = armar();

    const elegibles = await servicio.consultar(CONSULTA);

    expect(listarPorAreas).toHaveBeenCalledWith([
      AreaPersonal.GENERAL,
      AreaPersonal.TECNICO,
    ]);
    expect(elegibles).toHaveLength(3);
  });

  /**
   * PV-37, RESUELTO EL 2026-08-11. Esta prueba afirmaba lo contrario —«quien está de
   * vacaciones NO aparece en la lista»— y esa era precisamente la pérdida registrada: la
   * persona desaparecía sin explicación y había que llamar por teléfono para saber por
   * qué. Se conserva invertida para que conste que el cambio fue deliberado.
   */
  it('caso 4 del plan · quien está ausente aparece, marcado y con motivo', async () => {
    const { servicio } = armar({ ausentes: [2] });

    const candidatos = await servicio.consultar(CONSULTA);

    expect(candidatos.map((persona) => persona.id)).toEqual([1, 2, 3]);

    const ausente = candidatos.find((persona) => persona.id === 2);
    expect(ausente?.elegible).toBe(false);
    expect(ausente?.motivo).toContain('no está disponible');
  });

  it('el motivo de una ausencia NO dice cuál es: eso no se publica', async () => {
    // `ausentesEntre` entrega solo identificadores a propósito, para no exponer que
    // alguien está de reposo médico o de calamidad doméstica. El motivo aquí dice que
    // hay una ausencia, nunca su causa.
    const { servicio } = armar({ ausentes: [2] });

    const candidatos = await servicio.consultar(CONSULTA);
    const ausente = candidatos.find((persona) => persona.id === 2);

    for (const estado of [
      'VACACIONES',
      'PERMISO',
      'CALAMIDAD',
      'REPOSO',
      'MEDICO',
    ]) {
      expect(ausente?.motivo).not.toContain(estado);
    }
  });

  it('quien sí puede llega sin motivo, no con uno vacío', async () => {
    const { servicio } = armar();

    const [primero] = await servicio.consultar(CONSULTA);

    expect(primero.elegible).toBe(true);
    expect(primero.motivo).toBeNull();
  });

  it('LA RESPUESTA NO LLEVA CÉDULA NI TELÉFONO', async () => {
    const { servicio } = armar();

    const [primero] = await servicio.consultar(CONSULTA);

    expect(Object.keys(primero).sort()).toEqual([
      'apellidos',
      'area',
      'cargo',
      'elegible',
      'id',
      'motivo',
      'nombres',
    ]);
    expect(JSON.stringify(primero)).not.toContain('98 514');
  });

  it('un formulario sin áreas declaradas devuelve lista vacía, no todo el personal', async () => {
    // Mismo criterio que los catálogos de M-07: devolverlo todo «mientras llega la
    // delimitación» ofrecería gente de otro departamento sin que nadie lo notara.
    const { servicio, listarPorAreas } = armar({ areas: [] });

    expect(await servicio.consultar(CONSULTA)).toEqual([]);
    expect(listarPorAreas).not.toHaveBeenCalled();
  });

  it('sin candidatos no consulta las ausencias', async () => {
    const { servicio } = armar({ candidatos: [] });

    expect(await servicio.consultar(CONSULTA)).toEqual([]);
  });

  it('si todos están ausentes, se devuelven todos con su motivo', async () => {
    // Antes la lista quedaba vacía y parecía que el formulario no tuviera personal. La
    // diferencia entre «no hay nadie» y «hoy no puede nadie» importa a quien arma el
    // cuadro: la primera es un error de configuración y la segunda, del calendario.
    const { servicio } = armar({ ausentes: [1, 2, 3] });

    const candidatos = await servicio.consultar(CONSULTA);

    expect(candidatos).toHaveLength(3);
    expect(candidatos.every((persona) => !persona.elegible)).toBe(true);
    expect(candidatos.every((persona) => persona.motivo !== null)).toBe(true);
  });
});
