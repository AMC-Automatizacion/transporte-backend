/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Reportes
 * Archivo: alcance-reportes.service.ts
 * Responsabilidad: Resolver el alcance de un reporte con el servicio publicado de formularios.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-09
 *
 * Los formularios los da `FormulariosService.obtenerPermitidos` (servicio publicado de
 * `configuracion`, RN-48): este submódulo no lee `t_formulario_rol` por su cuenta. La regla de qué
 * entra la aplica `alcance-reporte.ts`, que es pura.
 */

import { Injectable } from '@nestjs/common';
import { RolDepartamental } from '@prisma/client';

import { FormulariosService } from '../../configuracion/application/formularios.service';
import {
  armarAlcance,
  esDepartamento,
  veTodaLaAmc,
  type Alcance,
  type TipoReporte,
} from './politicas/alcance-reporte';

@Injectable()
export class AlcanceReportesService {
  constructor(private readonly formularios: FormulariosService) {}

  async resolver(
    tipo: TipoReporte,
    roles: readonly RolDepartamental[],
  ): Promise<Alcance> {
    const todaLaAmc = veTodaLaAmc(tipo, roles);
    // Toda la AMC = los formularios vigentes que ve la Dirección (rol transversal: todos).
    const permitidos = await this.formularios.obtenerPermitidos(
      todaLaAmc ? [RolDepartamental.DIRECTOR] : roles.filter(esDepartamento),
    );
    const propios = todaLaAmc
      ? permitidos
      : permitidos.filter(
          (p) => p.acceso === 'ESCRITURA' || p.acceso === 'COMPARTIDO',
        );
    return armarAlcance(
      todaLaAmc,
      propios.map(({ formulario }) => ({
        id: formulario.id,
        numero: formulario.numero,
        codigo: formulario.codigo,
        nombre: formulario.nombre,
        departamento: esDepartamento(formulario.rolDueno)
          ? formulario.rolDueno
          : null,
      })),
    );
  }
}
