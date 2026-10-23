/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Jornada laboral
 * Archivo: jornadas-laborales.service.ts
 * Responsabilidad: Administrar el catálogo de jornadas laborales que reemplaza al tipo de contrato.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-10-23
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 * LA JORNADA LABORAL DECIDE EN QUÉ DÍAS Y HORAS SE CONVOCA (2026-10-23).
 *
 * Una jornada es un nombre, unos días (1 = lunes … 7 = domingo) y una ventana opcional. Sin ventana
 * se admite cualquier hora de esos días (la 24/7). La aplican las políticas del personal y del
 * conductor (`talento-operativo/domain/jornada-laboral.ts`); aquí solo se administra el catálogo.
 *
 * NO SE BORRA, SE DESACTIVA: quien ya la tiene la conserva y sus reglas siguen valiendo; solo deja
 * de ofrecerse. Las FK de funcionario y conductor son RESTRICT por eso mismo.
 *
 * LA AUDITORÍA SE ESCRIBE DENTRO DE LA TRANSACCIÓN (DA-09), como toda escritura del módulo.
 * ═══════════════════════════════════════════════════════════════════════════════
 */

import { Injectable } from '@nestjs/common';
import {
  AccionAuditoria,
  type JornadaLaboral,
  type RolDepartamental,
} from '@prisma/client';

import { AuditoriaService } from '../../../common/auditoria/auditoria.service';
import {
  RecursoNoEncontradoError,
  ValidacionError,
} from '../../../common/errors/errores-dominio';
import {
  JornadasLaboralesRepository,
  type DatosJornadaLaboral,
  type JornadaConUso,
} from '../infrastructure/jornadas-laborales.repository';

/** Quién escribe, para la auditoría. */
export interface AutorJornada {
  usuarioId: number;
  rol: RolDepartamental;
}

const PATRON_HORA = /^([01]\d|2[0-3]):(00|30)$/;

/** Las columnas de la traza. */
const comoColumnas = (j: Partial<JornadaLaboral>): Record<string, unknown> => ({
  jorl_nombre: j.nombre,
  jorl_dias: j.dias?.join(','),
  jorl_hora_inicio: j.horaInicio ?? null,
  jorl_hora_fin: j.horaFin ?? null,
  jorl_activo: j.activo,
});

@Injectable()
export class JornadasLaboralesService {
  constructor(
    private readonly repositorio: JornadasLaboralesRepository,
    private readonly auditoria: AuditoriaService,
  ) {}

  listar(): Promise<JornadaConUso[]> {
    return this.repositorio.listar();
  }

  async crear(
    datos: DatosJornadaLaboral,
    autor: AutorJornada,
  ): Promise<JornadaConUso> {
    const limpio = this.normalizar(datos);
    await this.exigirNombreLibre(limpio.nombre);

    return this.repositorio.ejecutarEnTransaccion(async (cliente) => {
      const creada = await this.repositorio.crear(
        limpio,
        autor.usuarioId,
        cliente,
      );
      await this.auditoria.registrar(
        {
          entidad: 't_jornada_laboral',
          entidadId: creada.id,
          accion: AccionAuditoria.CREAR,
          usuario: autor.usuarioId,
          rol: autor.rol,
        },
        cliente,
      );
      return (await this.repositorio.buscar(
        creada.id,
        cliente,
      )) as JornadaConUso;
    });
  }

  async actualizar(
    id: number,
    datos: DatosJornadaLaboral,
    autor: AutorJornada,
  ): Promise<JornadaConUso> {
    const actual = await this.exigir(id);
    const limpio = this.normalizar(datos);
    if (limpio.nombre.toLowerCase() !== actual.nombre.toLowerCase()) {
      await this.exigirNombreLibre(limpio.nombre);
    }
    return this.escribir(id, actual, limpio, autor);
  }

  /** Activa o desactiva. Desactivar no la quita a quien ya la tiene: solo deja de ofrecerse. */
  async cambiarActivo(
    id: number,
    activo: boolean,
    autor: AutorJornada,
  ): Promise<JornadaConUso> {
    const actual = await this.exigir(id);
    if (actual.activo === activo) return actual;
    return this.escribir(id, actual, { activo }, autor);
  }

  private async escribir(
    id: number,
    actual: JornadaConUso,
    cambios: Partial<DatosJornadaLaboral> & { activo?: boolean },
    autor: AutorJornada,
  ): Promise<JornadaConUso> {
    return this.repositorio.ejecutarEnTransaccion(async (cliente) => {
      const nueva = await this.repositorio.actualizar(
        id,
        cambios,
        autor.usuarioId,
        cliente,
      );
      const traza = this.auditoria.compararCambios(
        comoColumnas(actual),
        comoColumnas(nueva),
      );
      if (traza.length > 0) {
        await this.auditoria.registrar(
          {
            entidad: 't_jornada_laboral',
            entidadId: id,
            accion: AccionAuditoria.ACTUALIZAR,
            usuario: autor.usuarioId,
            rol: autor.rol,
            cambios: traza,
          },
          cliente,
        );
      }
      return (await this.repositorio.buscar(id, cliente)) as JornadaConUso;
    });
  }

  private async exigir(id: number): Promise<JornadaConUso> {
    const jornada = await this.repositorio.buscar(id);
    if (!jornada) {
      throw new RecursoNoEncontradoError(
        'La jornada laboral indicada no existe.',
        { id },
      );
    }
    return jornada;
  }

  private async exigirNombreLibre(nombre: string): Promise<void> {
    const otra = await this.repositorio.buscarPorNombre(nombre);
    if (otra) {
      throw new ValidacionError(
        `Ya existe una jornada laboral llamada «${otra.nombre}». Use otro nombre o edite esa.`,
        { nombre },
      );
    }
  }

  /**
   * Las reglas de forma, también aquí aunque el DTO las revise: el servicio no confía en quién lo
   * llama. Los días se ordenan y no se repiten; la ventana va entera o no va.
   */
  private normalizar(datos: DatosJornadaLaboral): DatosJornadaLaboral {
    const nombre = datos.nombre.trim().replace(/\s+/g, ' ');
    if (nombre.length < 3 || nombre.length > 80) {
      throw new ValidacionError(
        'El nombre de la jornada tiene de 3 a 80 caracteres.',
        {
          campo: 'nombre',
        },
      );
    }
    const dias = [...new Set(datos.dias)].sort((a, b) => a - b);
    if (
      dias.length === 0 ||
      dias.some((d) => !Number.isInteger(d) || d < 1 || d > 7)
    ) {
      throw new ValidacionError(
        'Elija al menos un día de la semana para la jornada.',
        {
          campo: 'dias',
        },
      );
    }
    const horaInicio = datos.horaInicio || null;
    const horaFin = datos.horaFin || null;
    if ((horaInicio === null) !== (horaFin === null)) {
      throw new ValidacionError(
        'Indique las dos horas del horario, o ninguna si la jornada no tiene horario.',
        { campo: 'horario' },
      );
    }
    if (horaInicio && horaFin) {
      if (!PATRON_HORA.test(horaInicio) || !PATRON_HORA.test(horaFin)) {
        throw new ValidacionError(
          'Las horas se escriben HH:MM, en punto o y media.',
          {
            campo: 'horario',
          },
        );
      }
      if (horaInicio === horaFin) {
        throw new ValidacionError(
          'La hora de inicio y la de fin no pueden ser la misma.',
          {
            campo: 'horario',
          },
        );
      }
    }
    return { nombre, dias, horaInicio, horaFin };
  }
}
