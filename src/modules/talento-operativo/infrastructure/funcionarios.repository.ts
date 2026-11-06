/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Maestro de personal
 * Archivo: funcionarios.repository.ts
 * Responsabilidad: Leer y escribir el maestro de funcionarios.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-08-05
 *
 * Único punto del submódulo que toca PrismaService para el personal.
 *
 * SIN ÍNDICES NUEVOS, y consta por qué: los dos que estas consultas necesitan ya
 * existen desde M-02, y además son PARCIALES, que es exactamente lo que hace falta.
 *
 *   idx_funcionario_area (func_area) WHERE func_activo = true
 *       cubre la consulta de personal elegible, que nunca pregunta por inactivos.
 *
 *   idx_disponibilidad_func (func_id, disp_desde, disp_hasta) WHERE func_id IS NOT NULL
 *       cubre la comprobación de ausencias, y deja fuera las filas de conductor y
 *       vehículo, que son las otras dos terceras partes de la tabla.
 *
 * Ver prisma/migrations/20260805134200_agrega_indices_parciales.
 */

import { Injectable } from '@nestjs/common';
import type {
  AreaPersonal,
  Funcionario,
  Prisma,
  RolDepartamental,
} from '@prisma/client';

import { RepositorioPrisma } from '../../../common/persistencia/repositorio-prisma';
import { PrismaService } from '../../../prisma/prisma.service';
import type { RelacionesPersonal } from '../application/politicas/eliminacion-personal.policy';

/** Campos que la administración puede modificar de un funcionario. */
export interface CambiosFuncionario {
  cedula?: string;
  apellidos?: string;
  nombres?: string;
  telefono?: string | null;
  correoInstitucional?: string | null;
  correoPersonal?: string | null;
  cargo?: string | null;
  area?: AreaPersonal;
  jornadaLaboralId?: number | null;
  direccion?: RolDepartamental;
  /**
   * Zonal de trabajo. Para el personal DMIP (OPERATIVOS/GENERAL/TECNICO) se captura en la ficha
   * (2026-09-21); para INSTRUCCION la fija la matriz de cobertura del DMIT. Nulo para el resto.
   */
  zonalId?: number | null;
  activo?: boolean;
  /** Motivo de baja (código) y su detalle. Se fijan al desactivar y se limpian al reactivar. */
  motivoBaja?: string | null;
  motivoBajaDetalle?: string | null;
}

/**
 * Lo mínimo para elegir a una persona: sin cédula y sin teléfono.
 *
 * Es la forma en la que el maestro sale del submódulo hacia quien arma el cuadro.
 */
export interface DatosParaSeleccion {
  id: number;
  apellidos: string;
  nombres: string;
  area: AreaPersonal;
  cargo: string | null;
  /**
   * Zona que la persona gestiona (`func_zonal_id`). Viaja para que la pantalla de registro
   * pueda proponer la zonal del operativo al asignarla (2026-09-24). Nula si no tiene.
   */
  zonalId: number | null;
}

export interface FiltroPersonal {
  /**
   * Una o varias. Plural desde el 2026-08-27, porque una persona puede tener más de un
   * rol departamental y ve la unión de lo que cada uno abre, como en todo el sistema.
   */
  direccion?: RolDepartamental | RolDepartamental[];
  area?: AreaPersonal;
  /** Por omisión el maestro devuelve solo el personal vigente. */
  incluirInactivos?: boolean;
}

@Injectable()
export class FuncionariosRepository extends RepositorioPrisma {
  constructor(prisma: PrismaService) {
    super(prisma);
  }

  async listar(filtro: FiltroPersonal = {}): Promise<Funcionario[]> {
    return this.prisma.funcionario.findMany({
      where: {
        direccion: Array.isArray(filtro.direccion)
          ? { in: filtro.direccion }
          : filtro.direccion,
        area: filtro.area,
        // `undefined` deja el filtro fuera de la consulta y devuelve ambos estados.
        activo: filtro.incluirInactivos ? undefined : true,
      },
      orderBy: [{ apellidos: 'asc' }, { nombres: 'asc' }],
    });
  }

  /**
   * Personal activo de las áreas indicadas.
   *
   * Recibe las áreas y no el formulario: el repositorio no sabe qué es un formulario,
   * y averiguarlo es del servicio, que lo pide al submódulo de configuración.
   *
   * NO TRAE LA CÉDULA NI EL TELÉFONO, y es una medida de seguridad, no una
   * optimización. Esta consulta alimenta la lista que ven los departamentales; el DTO
   * ya los excluye, pero si el dato nunca se carga, un descuido futuro en el mapeo
   * tampoco puede filtrarlo. La defensa que no depende de recordar algo es la única
   * que aguanta.
   */
  async listarPorAreas(areas: AreaPersonal[]): Promise<DatosParaSeleccion[]> {
    if (areas.length === 0) return [];

    return this.prisma.funcionario.findMany({
      where: { activo: true, area: { in: areas } },
      select: {
        id: true,
        apellidos: true,
        nombres: true,
        area: true,
        cargo: true,
        zonalId: true,
      },
      orderBy: [{ apellidos: 'asc' }, { nombres: 'asc' }],
    });
  }

  async buscarPorId(id: number): Promise<Funcionario | null> {
    return this.prisma.funcionario.findUnique({ where: { id } });
  }

  /**
   * Varias fichas en UNA consulta (2026-10-07). Los ids que no existen simplemente no vuelven:
   * quien pregunta decide qué hacer con la ausencia, no se lanza por uno solo.
   */
  async buscarPorIds(ids: readonly number[]): Promise<Funcionario[]> {
    if (ids.length === 0) return [];
    return this.prisma.funcionario.findMany({
      where: { id: { in: [...ids] } },
      orderBy: { id: 'asc' },
    });
  }

  async buscarPorCedula(cedula: string): Promise<Funcionario | null> {
    return this.prisma.funcionario.findUnique({ where: { cedula } });
  }

  async crear(
    datos: Prisma.FuncionarioUncheckedCreateInput,
    cliente: Prisma.TransactionClient,
  ): Promise<Funcionario> {
    return cliente.funcionario.create({ data: datos });
  }

  /** Existe una jornada laboral ACTIVA con ese id (2026-10-23). Para validar la de la ficha. */
  async existeJornadaActiva(jornadaLaboralId: number): Promise<boolean> {
    const jornada = await this.prisma.jornadaLaboral.findFirst({
      where: { id: jornadaLaboralId, activo: true },
      select: { id: true },
    });
    return jornada !== null;
  }

  /** Existe una zonal ACTIVA con ese id. Para validar la zonal de la ficha (2026-09-21). */
  async existeZonalActiva(zonalId: number): Promise<boolean> {
    const zonal = await this.prisma.zonal.findFirst({
      where: { id: zonalId, activo: true },
      select: { id: true },
    });
    return zonal !== null;
  }

  async actualizar(
    id: number,
    cambios: CambiosFuncionario,
    cliente: Prisma.TransactionClient,
  ): Promise<Funcionario> {
    return cliente.funcionario.update({ where: { id }, data: cambios });
  }

  /** RF-055. Cuántos operativos históricos registran a esta persona. */
  async contarAsignaciones(funcionarioId: number): Promise<number> {
    return this.prisma.asignacionPersonal.count({ where: { funcionarioId } });
  }

  /**
   * ═══════════════════════════════════════════════════════════════════════════════
   * LAS RELACIONES DE VARIAS FICHAS EN UNA SOLA CONSULTA (2026-11-06).
   *
   * Alimenta `puedeEliminar` del listado y la verificación del borrado. Es UNA sentencia para
   * todo el maestro, con un conteo agrupado por tabla, no una por persona. No se usa `_count`
   * de Prisma porque la cuenta de usuario es una relación 1:1 y Prisma la traería en una
   * segunda consulta.
   *
   * Plantilla etiquetada de `$queryRaw`: los ids viajan como parámetro, nunca concatenados.
   * Un id que no existe simplemente no vuelve.
   * ═══════════════════════════════════════════════════════════════════════════════
   */
  async relacionesDe(
    ids: readonly number[],
    cliente: Prisma.TransactionClient = this.prisma,
  ): Promise<Map<number, RelacionesPersonal>> {
    if (ids.length === 0) return new Map();

    const filas = await cliente.$queryRaw<FilaRelaciones[]>`
      SELECT f.func_id AS id,
             COALESCE(a.total, 0)::int AS operativos,
             COALESCE(o.total, 0)::int AS ordenes,
             COALESCE(h.total, 0)::int AS historial,
             COALESCE(c.total, 0)::int AS coberturas,
             (u.func_id IS NOT NULL) AS cuenta
        FROM t_funcionario f
        LEFT JOIN (SELECT func_id, COUNT(DISTINCT oper_id) AS total
                     FROM t_asignacion_personal
                    WHERE func_id = ANY(${[...ids]}::int[])
                    GROUP BY func_id) a ON a.func_id = f.func_id
        LEFT JOIN (SELECT func_id, COUNT(*) AS total
                     FROM t_orden_servicio
                    WHERE func_id = ANY(${[...ids]}::int[])
                    GROUP BY func_id) o ON o.func_id = f.func_id
        LEFT JOIN (SELECT func_id, COUNT(*) AS total
                     FROM t_historial_jornada
                    WHERE func_id = ANY(${[...ids]}::int[])
                    GROUP BY func_id) h ON h.func_id = f.func_id
        LEFT JOIN (SELECT cotu_funcionario_id AS func_id, COUNT(*) AS total
                     FROM t_cobertura_turno
                    WHERE cotu_funcionario_id = ANY(${[...ids]}::int[])
                    GROUP BY cotu_funcionario_id) c ON c.func_id = f.func_id
        LEFT JOIN (SELECT DISTINCT func_id
                     FROM t_usuario
                    WHERE func_id = ANY(${[...ids]}::int[])) u ON u.func_id = f.func_id
       WHERE f.func_id = ANY(${[...ids]}::int[])
    `;

    return new Map(filas.map(({ id, ...relaciones }) => [id, relaciones]));
  }

  /**
   * Bloquea la ficha hasta el final de la transacción (`FOR UPDATE`).
   *
   * Quien inserta una fila hija (una asignación, un día de historial, un turno) toma `FOR KEY
   * SHARE` sobre la ficha, que choca con este bloqueo. Así, entre volver a contar las relaciones
   * y borrar no puede colarse ninguna: o esperó a que terminemos, o ya la contamos.
   */
  async bloquear(id: number, cliente: Prisma.TransactionClient): Promise<void> {
    await cliente.$queryRaw`
      SELECT func_id FROM t_funcionario WHERE func_id = ${id} FOR UPDATE
    `;
  }

  /**
   * Borra la ficha y sus ausencias, dentro de la transacción de quien llama. Devuelve cuántas
   * ausencias se borraron, para la traza. Las ausencias se borran explícitamente aunque la FK
   * sea CASCADE: así el conteo es exacto y no depende de la regla de la base.
   */
  async eliminar(
    id: number,
    cliente: Prisma.TransactionClient,
  ): Promise<number> {
    const ausencias = await cliente.disponibilidad.deleteMany({
      where: { funcionarioId: id },
    });
    await cliente.funcionario.delete({ where: { id } });
    return ausencias.count;
  }
}

/** Una fila de `relacionesDe`, tal como la devuelve PostgreSQL. */
interface FilaRelaciones extends RelacionesPersonal {
  id: number;
}
