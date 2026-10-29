/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Operativos · Personal asignado
 * Archivo: operativo-personal.dto.spec.ts
 * Responsabilidad: Fijar que cada persona del operativo trae el cargo ACTUAL del Maestro, y que
 *                  el operativo dice quién lo registró (2026-10-27).
 * Desarrollador: Jose Sosa
 * Fecha: 2026-10-27
 */

import 'reflect-metadata';

import { Prisma } from '@prisma/client';

import type { OperativoCompleto } from '../../infrastructure/operativos.repository';
import { aOperativoResponse } from './operativo.dto';

const conCargo = (cargo: string | null) => ({
  id: 1,
  funcionarioId: 100,
  esResponsable: false,
  asignadoPorRol: 'DMIP_OPERATIVOS',
  horaInicio: null,
  horaFin: null,
  tramiteInspeccion: null,
  funcionario: {
    id: 100,
    apellidos: 'ABAD MOLINA',
    nombres: 'VERONICA GABRIELA',
    area: 'OPERATIVOS',
    telefono: '0991234567',
    cargo,
  },
});

const operativo = (
  personal: ReturnType<typeof conCargo>[],
): OperativoCompleto =>
  ({
    id: 120,
    identificador: 'OCF-001-28-OCT-2026',
    secuencial: 1,
    grupoRegistro: 'c4df5d47-079d-4815-99e8-0432dd60a4e3',
    origenId: null,
    origen: null,
    cuadro: { fecha: new Date('2026-10-28T00:00:00.000Z'), estado: 'ABIERTO' },
    formulario: {
      numero: 1,
      codigo: 'FIJOS',
      nombre: 'OPERATIVOS DE CONTROL FIJOS',
      colorFondo: '#A2C4C9',
      colorAcento: '#000000',
      colorNombre: 'Verde azulado',
      condicionanteNoct: false,
      esPatrulla: false,
      variosPorPersona: false,
      politicaVehiculo: 'NO_APLICA',
      rolDueno: 'DMIP_OPERATIVOS',
      prefijos: [],
      areas: [],
      roles: [],
    },
    horaInicio: '08:00',
    horaFin: '12:00',
    esNocturno: false,
    cruzaMedianoche: false,
    duracionHoras: new Prisma.Decimal(4),
    puntoEncuentro: null,
    puntoLibre: null,
    tipoControl: null,
    tiposControl: [],
    tipoLibre: null,
    zonales: [],
    instituciones: [],
    observaciones: [],
    personal,
    alertas: [],
    alertaActiva: false,
    estadoTransporte: 'PENDIENTE',
    tipoTransporte: 'PROPIOS_MEDIOS',
    esMacrooperativo: false,
    compartirCon: null,
    justificacionExclusivo: null,
    creadoPor: 2,
    creadoPorRol: 'DMIP_OPERATIVOS',
    creadoEn: new Date('2026-10-27T13:39:12.000Z'),
    modificadoPor: null,
    modificadoPorRol: null,
    version: 1,
    _count: { adicionales: 0 },
  }) as unknown as OperativoCompleto;

describe('Personal del operativo · cargo del Maestro (2026-10-27)', () => {
  it('cada persona trae el cargo de su ficha', () => {
    const respuesta = aOperativoResponse(
      operativo([conCargo('Agente de control')]),
    );

    expect(respuesta.personal[0]).toEqual(
      expect.objectContaining({
        nombre: 'ABAD MOLINA VERONICA GABRIELA',
        cargo: 'Agente de control',
        telefono: '0991234567',
      }),
    );
  });

  it('sin cargo, o con solo espacios, llega como null', () => {
    expect(
      aOperativoResponse(operativo([conCargo(null)])).personal[0].cargo,
    ).toBeNull();
    expect(
      aOperativoResponse(operativo([conCargo('   ')])).personal[0].cargo,
    ).toBeNull();
  });

  it('se lee en vivo: otro cargo en la ficha, otro cargo en la respuesta', () => {
    expect(
      aOperativoResponse(operativo([conCargo('Agente')])).personal[0].cargo,
    ).toBe('Agente');
    expect(
      aOperativoResponse(operativo([conCargo('Inspector')])).personal[0].cargo,
    ).toBe('Inspector');
  });
});

describe('Registrado por · el detalle del operativo (2026-10-27)', () => {
  it('trae el nombre de la cuenta que lo registró', () => {
    const respuesta = aOperativoResponse({
      ...operativo([]),
      autores: { 2: 'DE LA GUERRA PORTUGAL LIDER FRANKLIN' },
    });

    expect(respuesta.registradoPor).toBe(
      'DE LA GUERRA PORTUGAL LIDER FRANKLIN',
    );
  });

  it('sin la cuenta en el mapa, el departamento en palabras', () => {
    expect(aOperativoResponse(operativo([])).registradoPor).toBe(
      'DMIP · Unidad de Operativos',
    );
  });
});
