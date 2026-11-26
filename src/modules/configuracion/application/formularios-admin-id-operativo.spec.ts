/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Formularios y catálogos
 * Archivo: formularios-admin-id-operativo.spec.ts
 * Responsabilidad: Probar el guardado de la configuración del Id Operativo y su permiso.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-18
 *
 * `PUT /administracion/formularios/:codigo/id-operativo`: solo con `catalogos:administrar`
 * (Administración); 400 por forma, 409 por códigos de otros formularios o tipos en uso; en
 * PREFIJO_FIJO conserva los tipos y la regla; escribe y audita en una transacción.
 */

import 'reflect-metadata';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { RolDepartamental } from '@prisma/client';

import type { AuditoriaService } from '../../../common/auditoria/auditoria.service';
import { PERMISO_KEY } from '../../../common/auth/decorators/requiere-permiso.decorator';
import { IdentidadGuard } from '../../../common/auth/guards/identidad.guard';
import { PermisosGuard } from '../../../common/auth/guards/permisos.guard';
import {
  ReglaNegocioError,
  ValidacionError,
} from '../../../common/errors/errores-dominio';
import type { LoggerService } from '../../../common/logger/logger.service';
import type {
  FormularioCompleto,
  FormulariosRepository,
} from '../infrastructure/formularios.repository';
import { AdministracionFormulariosController } from '../presentation/administracion-formularios.controller';
import type { ConfiguracionIdOperativoDto } from '../presentation/dto/configuracion-id-operativo.dto';
import { FormulariosAdminService } from './formularios-admin.service';

const AMC = 371;

/** El formulario 7 antes de configurarlo: prefijo fijo OC, sin tipos. */
const formulario7 = (
  parcial: Partial<FormularioCompleto> = {},
): FormularioCompleto =>
  ({
    id: 245,
    numero: 7,
    codigo: 'DMIT',
    nombre: 'OPERATIVOS E INTERVENCIONES DMIT-DMIP',
    rolDueno: RolDepartamental.DMIT_INSTRUCTOR,
    variosPorPersona: false,
    cantidadPorZona: false,
    elegirUnaArea: false,
    modoIdOperativo: 'PREFIJO_FIJO',
    prefijos: [
      {
        id: 80,
        formularioId: 245,
        prefijo: 'OC',
        areaAplica: null,
        esPredeterminado: true,
        esAdicional: false,
      },
    ],
    areas: [],
    tiposOperativo: [],
    reglaTipo: null,
    ...parcial,
  }) as unknown as FormularioCompleto;

const TIPO_ELEGIBLE: ConfiguracionIdOperativoDto = {
  modo: 'TIPO_ELEGIBLE',
  tipos: [
    { codigo: 'OC', nombre: 'Operativo de Control', orden: 1, activo: true },
    {
      codigo: 'IC',
      nombre: '  Intervención   de Control ',
      orden: 2,
      activo: true,
    },
  ],
  regla: {
    criterio: 'INSTITUCIONES_EXACTAS',
    institucionIds: [AMC],
    tipoSiCumple: 'IC',
    tipoEnOtroCaso: 'OC',
  },
};

const armar = (
  opciones: {
    existente?: FormularioCompleto;
    prefijosEnUso?: { formularioId: number; prefijo: string }[];
    codigosEnUso?: string[];
  } = {},
) => {
  const guardarConfiguracionId = jest.fn().mockResolvedValue(undefined);
  const registrar = jest.fn().mockResolvedValue(undefined);
  const repositorio = {
    buscarPorCodigoIncluidosInactivos: jest
      .fn()
      .mockResolvedValue(opciones.existente ?? formulario7()),
    prefijosEnUso: jest.fn().mockResolvedValue(
      opciones.prefijosEnUso ?? [
        { formularioId: 239, prefijo: 'OCF' },
        { formularioId: 245, prefijo: 'OC' },
        { formularioId: 245, prefijo: 'IC' },
      ],
    ),
    institucionesDe: jest.fn().mockResolvedValue([AMC, 374]),
    codigosDeTipoEnUso: jest
      .fn()
      .mockResolvedValue(opciones.codigosEnUso ?? []),
    guardarConfiguracionId,
    ejecutarEnTransaccion: jest
      .fn()
      .mockImplementation((operacion: (cliente: unknown) => Promise<unknown>) =>
        operacion({}),
      ),
  };
  const servicio = new FormulariosAdminService(
    repositorio as unknown as FormulariosRepository,
    { registrar } as unknown as AuditoriaService,
    { log: jest.fn() } as unknown as LoggerService,
  );
  return { servicio, guardarConfiguracionId, registrar };
};

describe('FormulariosAdminService · Id Operativo (2026-11-18)', () => {
  it('pasa el formulario 7 a tipo elegible con OC, IC y la regla, y lo audita', async () => {
    const { servicio, guardarConfiguracionId, registrar } = armar();

    await servicio.actualizarConfiguracionId('DMIT', TIPO_ELEGIBLE, 1);

    expect(guardarConfiguracionId).toHaveBeenCalledWith(
      245,
      {
        modo: 'TIPO_ELEGIBLE',
        tipos: [
          {
            codigo: 'OC',
            nombre: 'Operativo de Control',
            orden: 1,
            activo: true,
          },
          {
            codigo: 'IC',
            nombre: 'Intervención de Control',
            orden: 2,
            activo: true,
          },
        ],
        regla: {
          criterio: 'INSTITUCIONES_EXACTAS',
          institucionIds: [AMC],
          tipoSiCumple: 'IC',
          tipoEnOtroCaso: 'OC',
        },
      },
      {},
    );
    expect(registrar).toHaveBeenCalledWith(
      expect.objectContaining({ entidad: 't_formulario', entidadId: 245 }),
      {},
    );
  });

  it('los prefijos del propio formulario no cuentan como duplicados; los de otro, sí (409)', async () => {
    const { servicio } = armar({
      prefijosEnUso: [{ formularioId: 239, prefijo: 'OC' }],
    });

    await expect(
      servicio.actualizarConfiguracionId('DMIT', TIPO_ELEGIBLE, 1),
    ).rejects.toThrow(ReglaNegocioError);
  });

  it('quitar un tipo que ya llevan operativos responde 409', async () => {
    const { servicio, guardarConfiguracionId } = armar({
      codigosEnUso: ['IC'],
    });

    await expect(
      servicio.actualizarConfiguracionId(
        'DMIT',
        {
          modo: 'TIPO_ELEGIBLE',
          tipos: [
            {
              codigo: 'OC',
              nombre: 'Operativo de Control',
              orden: 1,
              activo: true,
            },
          ],
          regla: null,
        },
        1,
      ),
    ).rejects.toThrow('solo desactivar');
    expect(guardarConfiguracionId).not.toHaveBeenCalled();
  });

  it('sin tipos activos responde 400', async () => {
    const { servicio } = armar();

    await expect(
      servicio.actualizarConfiguracionId(
        'DMIT',
        { modo: 'TIPO_ELEGIBLE', tipos: [], regla: null },
        1,
      ),
    ).rejects.toThrow(ValidacionError);
  });

  it('un formulario que numera por área no admite tipo elegible', async () => {
    const { servicio } = armar({
      existente: formulario7({ variosPorPersona: true }),
    });

    await expect(
      servicio.actualizarConfiguracionId('DMIT', TIPO_ELEGIBLE, 1),
    ).rejects.toThrow(ValidacionError);
  });

  it('volver a prefijo fijo conserva los tipos y la regla', async () => {
    const { servicio, guardarConfiguracionId } = armar({
      existente: formulario7({
        modoIdOperativo: 'TIPO_ELEGIBLE',
        tiposOperativo: [
          {
            id: 1,
            formularioId: 245,
            codigo: 'OC',
            nombre: 'Operativo de Control',
            orden: 1,
            activo: true,
          },
        ],
      }),
    });

    await servicio.actualizarConfiguracionId(
      'DMIT',
      { modo: 'PREFIJO_FIJO' },
      1,
    );

    expect(guardarConfiguracionId).toHaveBeenCalledWith(
      245,
      expect.objectContaining({
        modo: 'PREFIJO_FIJO',
        tipos: [expect.objectContaining({ codigo: 'OC' })],
      }),
      {},
    );
  });

  it('guardar sin cambios no escribe', async () => {
    const { servicio, guardarConfiguracionId } = armar();

    await servicio.actualizarConfiguracionId(
      'DMIT',
      { modo: 'PREFIJO_FIJO' },
      1,
    );

    expect(guardarConfiguracionId).not.toHaveBeenCalled();
  });
});

describe('AdministracionFormulariosController · permiso (2026-11-18)', () => {
  it('la configuración del Id solo es de Administración: catalogos:administrar', () => {
    expect(
      Reflect.getMetadata(PERMISO_KEY, AdministracionFormulariosController),
    ).toEqual(['catalogos:administrar']);
    expect(
      Reflect.getMetadata(GUARDS_METADATA, AdministracionFormulariosController),
    ).toEqual([IdentidadGuard, PermisosGuard]);
    // El método no rebaja el permiso de la clase.
    expect(
      Reflect.getMetadata(
        PERMISO_KEY,
        // Se lee por su descriptor: el método no se separa de su clase (unbound-method).
        Object.getOwnPropertyDescriptor(
          AdministracionFormulariosController.prototype,
          'actualizarIdOperativo',
        )?.value as object,
      ),
    ).toBeUndefined();
  });
});
