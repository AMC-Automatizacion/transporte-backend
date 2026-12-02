/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Formularios y catálogos
 * Archivo: areas-formulario.service.ts
 * Responsabilidad: Cambiar qué áreas de personal admite un formulario.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-08-27
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 * HASTA HOY ESTO SOLO CAMBIABA POR MIGRACIÓN.
 *
 * `t_formulario_area` existe desde el esquema inicial y gobierna una regla que se aplica
 * en dos sitios —`GET /personal/elegible` filtra por ella en SQL, y `reglaAreaAdmitida`
 * la vuelve a comprobar al asignar— pero **no había una sola línea de código que la
 * escribiera**: el reparto de los nueve formularios venía de la semilla y cada ajuste
 * exigía un despliegue.
 *
 * Este servicio es esa escritura, y nada más. No cambia ninguna regla: cambia el dato
 * sobre el que las reglas de siempre operan.
 * ═══════════════════════════════════════════════════════════════════════════════
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 * UNA PUERTA: UN FORMULARIO NO SE QUEDA SIN ÁREAS. `personal-elegible.service.ts` devuelve lista
 * vacía cuando no hay ninguna declarada, así que el formulario quedaría inservible **sin decir por
 * qué**: el operador vería un selector de personal vacío y ningún mensaje.
 *
 * QUITAR UN ÁREA YA NO SE RECHAZA POR TENER PERSONAL ASIGNADO (2026-12-01, plan
 * `docs/PLAN-formularios-areas.md`, decisión del negocio). Los operativos ya registrados conservan
 * a su gente: el cambio rige para los registros nuevos, que es donde se ofrece el personal.
 * ═══════════════════════════════════════════════════════════════════════════════
 *
 * UN SOLO RECURSO PARA LEER Y GUARDAR (2026-12-01). «Catálogos del cuadro» y «Formularios del
 * cuadro» usan `GET` y `PUT /administracion/formularios/:codigo/areas`, con la misma respuesta:
 * lo que se cambia en una pantalla se ve en la otra. Lleva las fichas activas por área, para el
 * «N personas activas» del selector.
 */

import { Injectable } from '@nestjs/common';
import { AccionAuditoria, AreaPersonal } from '@prisma/client';

import { AuditoriaService } from '../../../common/auditoria/auditoria.service';
import {
  RecursoNoEncontradoError,
  ValidacionError,
} from '../../../common/errors/errores-dominio';
import { LoggerService } from '../../../common/logger/logger.service';
import { CatalogosRepository } from '../infrastructure/catalogos.repository';
import {
  FormulariosRepository,
  type FormularioConAreas,
} from '../infrastructure/formularios.repository';

/** Lo que devuelven la lectura y el guardado: el formulario con sus áreas y las fichas por área. */
export interface AreasDeFormulario {
  formulario: FormularioConAreas;
  personasPorArea: Record<AreaPersonal, number>;
}

@Injectable()
export class AreasFormularioService {
  constructor(
    private readonly repositorio: FormulariosRepository,
    private readonly auditoria: AuditoriaService,
    private readonly logger: LoggerService,
    private readonly catalogos: CatalogosRepository,
  ) {}

  /** Las áreas que el formulario admite hoy, con las fichas activas de cada área. */
  async obtener(codigo: string): Promise<AreasDeFormulario> {
    return this.conPersonas(await this.exigirFormulario(codigo));
  }

  /**
   * Deja el formulario con exactamente esas áreas.
   *
   * Se recibe **el conjunto entero**, no una operación de alta o de baja. Con altas y
   * bajas sueltas existe el instante en que el formulario se queda sin ninguna, y ese
   * instante es exactamente lo que la primera puerta impide.
   */
  async reemplazar(
    codigo: string,
    areas: AreaPersonal[],
    usuarioId: number,
  ): Promise<AreasDeFormulario> {
    const formulario = await this.exigirFormulario(codigo);

    // Se ordena y se quitan repetidos: el cliente manda una lista y la clave primaria de
    // la tabla es `(form_id, área)`, así que un repetido sería un error de inserción con
    // un mensaje de base de datos en lugar de uno legible.
    const pedidas = [...new Set(areas)];

    this.exigirAlgunaArea(formulario, pedidas);

    const antes = formulario.areas.map((fila) => fila.area).sort();

    await this.repositorio.ejecutarEnTransaccion(async (cliente) => {
      await this.repositorio.igualarAreas(formulario.id, pedidas, cliente);

      await this.auditoria.registrar(
        {
          entidad: 't_formulario_area',
          entidadId: formulario.id,
          accion: AccionAuditoria.ACTUALIZAR,
          cambios: [
            {
              campo: 'farea_area',
              valorAnterior: antes.join(', '),
              valorNuevo: [...pedidas].sort().join(', '),
            },
          ],
          usuario: usuarioId,
        },
        cliente,
      );
    });

    this.logger.log('Áreas de formulario actualizadas', {
      formulario: formulario.codigo,
      antes,
      ahora: [...pedidas].sort(),
    });

    return this.conPersonas(await this.exigirFormulario(codigo));
  }

  /** Las fichas ACTIVAS de cada una de las cuatro áreas (0 si no tiene), en una consulta. */
  private async conPersonas(
    formulario: FormularioConAreas,
  ): Promise<AreasDeFormulario> {
    const personas = await this.catalogos.personasActivasPorArea();
    return {
      formulario,
      personasPorArea: Object.fromEntries(
        Object.values(AreaPersonal).map((area) => [
          area,
          personas.find((fila) => fila.area === area)?.personas ?? 0,
        ]),
      ) as Record<AreaPersonal, number>,
    };
  }

  // ─────────────────────────── Puertas ───────────────────────────

  private exigirAlgunaArea(
    formulario: FormularioConAreas,
    areas: AreaPersonal[],
  ): void {
    if (areas.length > 0) return;

    throw new ValidacionError(
      `Elija al menos un área para ${formulario.nombre}: sin ninguna, el formulario no ofrece personal al registrar.`,
      { formulario: formulario.codigo },
    );
  }

  private async exigirFormulario(codigo: string): Promise<FormularioConAreas> {
    const formulario = await this.repositorio.buscarPorCodigo(codigo);

    if (!formulario) {
      throw new RecursoNoEncontradoError(
        `No existe un formulario vigente con el código ${codigo}.`,
        { codigo },
      );
    }

    return formulario;
  }
}
