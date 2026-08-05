/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Personal elegible
 * Archivo: personal-elegible.service.spec.ts
 * Responsabilidad: Verificar el caso 4 del plan y lo que la respuesta NO contiene.
 * Desarrollador: Steven Matute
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

  it('caso 4 del plan · quien está de vacaciones NO aparece en la lista', async () => {
    const { servicio } = armar({ ausentes: [2] });

    const elegibles = await servicio.consultar(CONSULTA);

    expect(elegibles.map((persona) => persona.id)).toEqual([1, 3]);
  });

  it('LA RESPUESTA NO LLEVA CÉDULA NI TELÉFONO', async () => {
    const { servicio } = armar();

    const [primero] = await servicio.consultar(CONSULTA);

    expect(Object.keys(primero).sort()).toEqual([
      'apellidos',
      'area',
      'cargo',
      'id',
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

  it('si todos están ausentes, la lista queda vacía', async () => {
    const { servicio } = armar({ ausentes: [1, 2, 3] });

    expect(await servicio.consultar(CONSULTA)).toEqual([]);
  });
});
