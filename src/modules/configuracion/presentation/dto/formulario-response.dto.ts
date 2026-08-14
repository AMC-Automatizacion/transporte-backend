/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Formularios y catálogos
 * Archivo: formulario-response.dto.ts
 * Responsabilidad: Componer la definición de un formulario para la interfaz.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-08-05
 *
 * LOS COLORES VIAJAN EN LA RESPUESTA. Son dato institucional del Excel aprobado y el
 * frontend no los define ni los interpreta: los aplica. Ver FASE5 §10.2 y la regla 3
 * de transporte-frontend/CLAUDE.md.
 *
 * `acceso` acompaña a cada formulario para que la pantalla sepa si ofrece el registro
 * o solo la consulta, sin volver a deducir la propiedad departamental por su cuenta.
 */

import type {
  AreaPersonal,
  PoliticaVehiculo,
  RolDepartamental,
} from '@prisma/client';

import type { AccesoFormulario } from '../../application/reglas-formulario';
import type { FormularioConAcceso } from '../../application/formularios.service';
import type { FormularioConAreas } from '../../infrastructure/formularios.repository';

export interface AreaFormularioDto {
  area: AreaPersonal;
  esCompartida: boolean;
}

export interface FormularioResponseDto {
  /**
   * EL IDENTIFICADOR VIAJA PORQUE LA ADMINISTRACIÓN DE CATÁLOGOS LO EXIGE. Las tres
   * altas de `AdministracionCatalogosController` delimitan el valor con
   * `formularioIds: number[]`, y esta es la única respuesta que enumera los
   * formularios: sin él, P-08 no puede vincular un punto de encuentro a su formulario.
   * Es una clave sustituta, no información operativa.
   */
  id: number;
  numero: number;
  codigo: string;
  nombre: string;
  colorFondo: string;
  colorAcento: string;
  colorNombre: string;
  rolDueno: RolDepartamental;
  rolCompartido: RolDepartamental | null;
  cupoCompartido: number | null;
  politicaVehiculo: PoliticaVehiculo;
  condicionanteNocturno: boolean;
  esPatrulla: boolean;
  /** RN-20, por catálogo. Separadas el 2026-08-11: ver `catalogos-response.dto.ts`. */
  capturaLibrePunto: boolean;
  capturaLibreTipo: boolean;
  orden: number;
  areas: AreaFormularioDto[];
  acceso: AccesoFormulario;
}

export function aFormularioResponse({
  formulario,
  acceso,
}: FormularioConAcceso): FormularioResponseDto {
  return {
    id: formulario.id,
    numero: formulario.numero,
    codigo: formulario.codigo,
    nombre: formulario.nombre,
    colorFondo: formulario.colorFondo,
    colorAcento: formulario.colorAcento,
    colorNombre: formulario.colorNombre,
    rolDueno: formulario.rolDueno,
    rolCompartido: formulario.rolCompartido,
    cupoCompartido: formulario.cupoCompartido,
    politicaVehiculo: formulario.politicaVehiculo,
    condicionanteNocturno: formulario.condicionanteNoct,
    esPatrulla: formulario.esPatrulla,
    capturaLibrePunto: formulario.capturaLibrePunto,
    capturaLibreTipo: formulario.capturaLibreTipo,
    orden: formulario.orden,
    areas: areasDe(formulario),
    acceso,
  };
}

function areasDe(formulario: FormularioConAreas): AreaFormularioDto[] {
  return formulario.areas.map((area) => ({
    area: area.area,
    esCompartida: area.esCompartida,
  }));
}
