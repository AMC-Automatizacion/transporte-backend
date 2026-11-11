/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Reportes · generador
 * Archivo: plantillas-reportes.service.ts
 * Responsabilidad: Listar, guardar y quitar las plantillas de reporte de cada persona.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-10
 *
 * UNA PLANTILLA GUARDA LA CONSULTA, NO LOS DATOS: tipo, filtros, periodo RELATIVO (hoy, semana, mes,
 * últimos 90 días), columnas en orden y formato. Las fechas se resuelven al aplicarla, en la
 * pantalla. Son personales: solo las ve y las quita su dueño.
 *
 * Se validan como un pedido: el permiso del tipo, las columnas contra el catálogo y el formulario
 * contra el alcance. Una plantilla que no se podría ejecutar no se guarda.
 */

import { Injectable } from '@nestjs/common';
import {
  PeriodoRelativo,
  Prisma,
  type ReportePlantilla,
  type RolDepartamental,
} from '@prisma/client';

import type { UsuarioAutenticado } from '../../../common/auth/interfaces/usuario-autenticado.interface';
import { RecursoNoEncontradoError } from '../../../common/errors/errores-dominio';
import { PlantillasRepository } from '../infrastructure/plantillas.repository';
import { PlantillaRepetidaError } from './errores-reportes';
import {
  GeneradorReportesService,
  type FormatoExportacion,
} from './generador-reportes.service';
import type { Departamento, TipoReporte } from './politicas/alcance-reporte';
import { formulariosDeLaConsulta } from './politicas/alcance-reporte';
import { columnasElegidas } from './politicas/catalogo-reporte';
import {
  aFormatoPrisma,
  aTipoPrisma,
  deTipoPrisma,
} from './politicas/enumerados-reporte';
import { AlcanceReportesService } from './alcance-reportes.service';

/** Los periodos relativos, como los nombra la API (los atajos de la pantalla). */
export type PeriodoPlantilla = 'hoy' | 'semana' | 'mes' | 'ultimos90';

export const PERIODOS_PLANTILLA: readonly PeriodoPlantilla[] = [
  'hoy',
  'semana',
  'mes',
  'ultimos90',
];

const A_PERIODO: Record<PeriodoPlantilla, PeriodoRelativo> = {
  hoy: PeriodoRelativo.HOY,
  semana: PeriodoRelativo.SEMANA,
  mes: PeriodoRelativo.MES,
  ultimos90: PeriodoRelativo.ULTIMOS_90,
};

export const dePeriodoPrisma = (periodo: PeriodoRelativo): PeriodoPlantilla =>
  (Object.entries(A_PERIODO).find(([, valor]) => valor === periodo)?.[0] ??
    'mes') as PeriodoPlantilla;

/** Lo que llega para guardar una plantilla. */
export interface NuevaPlantilla {
  nombre: string;
  tipo: TipoReporte;
  periodo: PeriodoPlantilla;
  columnas: string[];
  formato: FormatoExportacion;
  filtros: {
    departamento?: Departamento;
    formularioId?: number;
    zonaId?: number;
  };
}

@Injectable()
export class PlantillasReportesService {
  constructor(
    private readonly repositorio: PlantillasRepository,
    private readonly generador: GeneradorReportesService,
    private readonly alcances: AlcanceReportesService,
  ) {}

  /** Las suyas, solo de los reportes que hoy puede ver. */
  async listar(usuario: UsuarioAutenticado): Promise<ReportePlantilla[]> {
    const plantillas = await this.repositorio.listarDe(usuario.usuarioId);
    const visibles = await Promise.all(
      plantillas.map((p) =>
        this.generador.tienePermiso(deTipoPrisma(p.tipo), usuario.roles),
      ),
    );
    return plantillas.filter((_, indice) => visibles[indice]);
  }

  async crear(
    nueva: NuevaPlantilla,
    usuario: UsuarioAutenticado,
  ): Promise<ReportePlantilla> {
    await this.exigirPermiso(nueva.tipo, usuario.roles);
    const columnas = columnasElegidas(nueva.tipo, nueva.columnas);
    // El formulario elegido tiene que ser del alcance (403 si es ajeno), igual que al consultar.
    const alcance = await this.alcances.resolver(nueva.tipo, usuario.roles);
    formulariosDeLaConsulta(alcance, nueva.filtros);
    const nombre = nueva.nombre.trim();
    try {
      return await this.repositorio.crear({
        usuarioId: usuario.usuarioId,
        nombre,
        tipo: aTipoPrisma(nueva.tipo),
        periodo: A_PERIODO[nueva.periodo],
        columnas: columnas.map((c) => c.clave),
        formato: aFormatoPrisma(nueva.formato),
        filtros: {
          departamento: nueva.filtros.departamento ?? null,
          formularioId: nueva.filtros.formularioId ?? null,
          zonaId: nueva.filtros.zonaId ?? null,
        },
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new PlantillaRepetidaError(nombre);
      }
      throw error;
    }
  }

  /** Quitar: deja de ofrecerse y libera el nombre. */
  async quitar(id: number, usuario: UsuarioAutenticado): Promise<void> {
    const plantilla = await this.repositorio.buscarDe(id, usuario.usuarioId);
    if (!plantilla) {
      throw new RecursoNoEncontradoError('No encontramos esa plantilla.', {
        id,
      });
    }
    await this.repositorio.actualizar(id, { activo: false });
  }

  private exigirPermiso(
    tipo: TipoReporte,
    roles: readonly RolDepartamental[],
  ): Promise<void> {
    return this.generador.exigirPermiso(tipo, roles);
  }
}
