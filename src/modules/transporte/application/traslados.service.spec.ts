/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Transporte DAF · traslados entre zonales
 * Archivo: traslados.service.spec.ts
 * Responsabilidad: Verificar el guardado de la matriz (con su valor anterior) y el aviso de impacto.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-10-20
 */

import { RolDepartamental, TipoTramo } from '@prisma/client';

import type { AuditoriaService } from '../../../common/auditoria/auditoria.service';
import { ValidacionError } from '../../../common/errors/errores-dominio';
import type { PlanificacionTransporteRepository } from '../infrastructure/planificacion-transporte.repository';
import type { ParametrosTransporteService } from './parametros-transporte.service';
import { hoyEnGuayaquil } from './politicas/vencimiento-documentos';
import { TrasladosService } from './traslados.service';

const AUTOR = { usuarioId: 7, rol: RolDepartamental.DAF };
const CALDERON = { id: 3, sector: 'NORTE' };
const DELICIA = { id: 2, sector: 'NORTE' };

const tramoDelRango = (
  id: number,
  operativoId: number,
  horaInicio: string,
  horaFin: string,
  zonal: { id: number; sector: string },
  funcionarioId: number,
) => ({
  id,
  fecha: new Date(`${hoyEnGuayaquil()}T00:00:00.000Z`),
  tipo: TipoTramo.COMPLETO,
  horaInicio,
  horaFin,
  descripcion: null,
  compartidoConTramoId: null,
  operativoId,
  operativo: {
    identificador: `OCPMO-00${operativoId}`,
    horaInicio,
    horaFin,
    personal: [{ funcionarioId }],
  },
  conductor: { id: 53, nombreCompleto: 'Jose Luis Sosa' },
  vehiculo: { placa: 'PMA-3370' },
  zonalOrigen: zonal,
  zonalDestino: zonal,
});

const armar = (
  opciones: {
    traslados?: {
      zonalOrigenId: number;
      zonalDestinoId: number;
      minutos: number;
    }[];
    tramos?: ReturnType<typeof tramoDelRango>[];
  } = {},
) => {
  const registrar = jest.fn().mockResolvedValue(undefined);
  const guardarTraslados = jest.fn().mockResolvedValue(undefined);
  const tramosAsignadosEnRango = jest
    .fn()
    .mockResolvedValue(opciones.tramos ?? []);
  const repositorio = {
    zonalesActivas: jest.fn().mockResolvedValue([
      { id: 2, nombre: 'La Delicia', sector: 'NORTE', esDmq: false },
      { id: 3, nombre: 'Calderón', sector: 'NORTE', esDmq: false },
    ]),
    traslados: jest.fn().mockResolvedValue(opciones.traslados ?? []),
    guardarTraslados,
    tramosAsignadosEnRango,
    ejecutarEnTransaccion: jest
      .fn()
      .mockImplementation((operacion: (c: unknown) => Promise<unknown>) =>
        operacion({}),
      ),
  };
  const parametros = {
    leer: jest.fn().mockResolvedValue({
      inicioJornada: '05:00',
      asignacion: {
        traslado: { mismaZona: 15, mismoSector: 30, otroSector: 60 },
      },
    }),
  };
  const servicio = new TrasladosService(
    repositorio as unknown as PlanificacionTransporteRepository,
    parametros as unknown as ParametrosTransporteService,
    { registrar } as unknown as AuditoriaService,
  );
  return { servicio, registrar, guardarTraslados, tramosAsignadosEnRango };
};

describe('TrasladosService · guardar', () => {
  it('la traza lleva el valor ANTERIOR de cada par (vacío = regla general)', async () => {
    const { servicio, registrar } = armar({
      traslados: [{ zonalOrigenId: 3, zonalDestinoId: 2, minutos: 40 }],
    });

    await servicio.guardar(
      [
        { zonalOrigenId: 3, zonalDestinoId: 2, minutos: 55 },
        { zonalOrigenId: 2, zonalDestinoId: 3, minutos: 35 },
      ],
      AUTOR,
    );

    const [entrada] = registrar.mock.calls[0] as [
      {
        cambios: { campo: string; valorAnterior: string; valorNuevo: string }[];
      },
    ];
    expect(entrada.cambios).toEqual([
      { campo: '3-2', valorAnterior: '40', valorNuevo: '55' },
      { campo: '2-3', valorAnterior: '', valorNuevo: '35' },
    ]);
  });
});

describe('TrasladosService · verificarImpacto', () => {
  const dosTramos = [
    tramoDelRango(1, 1, '08:00', '10:00', CALDERON, 50),
    tramoDelRango(2, 2, '10:40', '12:00', DELICIA, 51),
  ];

  it('dice qué asignaciones dejarían de llegar, desde hoy y sin escribir nada', async () => {
    const { servicio, registrar, guardarTraslados, tramosAsignadosEnRango } =
      armar({ tramos: dosTramos });

    const r = await servicio.verificarImpacto([
      { zonalOrigenId: 3, zonalDestinoId: 2, minutos: 55 },
    ]);

    expect(r.desde).toBe(hoyEnGuayaquil());
    expect(r.afectadas).toBe(1);
    expect(r.nuevasNoLlega[0]).toMatchObject({
      conductor: 'Jose Luis Sosa',
      placa: 'PMA-3370',
      desde: 'OCPMO-001 (completo)',
      hacia: 'OCPMO-002 (completo)',
      fin: '10H00',
      inicio: '10H40',
      huecoMin: 40,
      antesMin: 30,
      despuesMin: 55,
      faltanMin: 15,
    });
    const [desde] = tramosAsignadosEnRango.mock.calls[0] as [Date, Date];
    expect(desde.toISOString().slice(0, 10)).toBe(hoyEnGuayaquil());
    expect(registrar).not.toHaveBeenCalled();
    expect(guardarTraslados).not.toHaveBeenCalled();
  });

  it('una cadena del mismo funcionario no pide traslado entre sus operativos', async () => {
    const { servicio } = armar({
      tramos: [
        tramoDelRango(1, 1, '08:00', '10:00', CALDERON, 50),
        tramoDelRango(2, 2, '10:00', '12:00', DELICIA, 50),
      ],
    });

    const r = await servicio.verificarImpacto([
      { zonalOrigenId: 3, zonalDestinoId: 2, minutos: 55 },
    ]);

    expect(r.afectadas).toBe(0);
  });

  it('sin pares no consulta nada', async () => {
    const { servicio, tramosAsignadosEnRango } = armar({ tramos: dosTramos });
    const r = await servicio.verificarImpacto([]);
    expect(r.afectadas).toBe(0);
    expect(tramosAsignadosEnRango).not.toHaveBeenCalled();
  });

  it('valida igual que al guardar: misma zonal → 400', async () => {
    const { servicio } = armar();
    await expect(
      servicio.verificarImpacto([
        { zonalOrigenId: 3, zonalDestinoId: 3, minutos: 20 },
      ]),
    ).rejects.toBeInstanceOf(ValidacionError);
  });
});
