/**
 * App: Transporte
 * Módulo: Transporte (DAF)
 * Feature: Planificar el día · Reporte de distribución
 * Archivo: distribucion-vehicular.service.ts
 * Responsabilidad: Leer lo planificado de un día (pasos 1 a 3), las notas y los parámetros del reporte
 *   y entregar el modelo, el Excel del día o del mes y el PDF de «Distribución personal - vehicular».
 *   También administra las notas y citas de taller de la jornada.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-12-02
 *
 * Plan `docs/PLAN-reporte-distribucion.md`. No cambia la planificación ni las hojas de ruta: LEE el
 * resumen de «Planificar el día» (`JornadaDafService.resumen`) y lo traduce con `armarDistribucion`.
 */

import { Injectable } from '@nestjs/common';
import { AccionAuditoria } from '@prisma/client';

import { AuditoriaService } from '../../../common/auditoria/auditoria.service';
import {
  RecursoNoEncontradoError,
  ValidacionError,
} from '../../../common/errors/errores-dominio';
import { pdfDesdeHtml } from '../../../common/pdf/pdf-desde-html';
import { ParametroPoliticaService } from '../../configuracion/application/parametro-politica.service';
import type { Autor } from '../../operativos/application/operativos.service';
import { DistribucionRepository } from '../infrastructure/distribucion.repository';
import { PlanificacionTransporteRepository } from '../infrastructure/planificacion-transporte.repository';
import { htmlDistribucion, libroDistribucion } from './exportador-distribucion';
import { JornadaDafService } from './jornada-daf.service';
import {
  armarDistribucion,
  type ModeloDistribucion,
  type NotaDistribucion,
} from './politicas/reporte-distribucion';

const MINUTOS_DIA = 24 * 60;

/** Lo que el planificador escribe al agregar una nota o una cita de taller. */
export interface NuevaNota {
  tipo: 'NOTA' | 'CITA';
  conductor?: string | null;
  placa?: string | null;
  detalle: string;
}

@Injectable()
export class DistribucionVehicularService {
  constructor(
    private readonly jornada: JornadaDafService,
    private readonly repositorio: PlanificacionTransporteRepository,
    private readonly notas: DistribucionRepository,
    private readonly parametros: ParametroPoliticaService,
    private readonly auditoria: AuditoriaService,
  ) {}

  /** El modelo del reporte de un día: lo mismo que dibujan la vista previa, el Excel y el PDF. */
  async modelo(fecha: Date): Promise<ModeloDistribucion> {
    const ayer = new Date(fecha.getTime() - MINUTOS_DIA * 60_000);
    const [
      resumen,
      conductores,
      destinosAyer,
      notas,
      supervisor,
      placa,
      dia,
      noche,
    ] = await Promise.all([
      this.jornada.resumen(fecha),
      this.repositorio.conductoresActivos(),
      this.repositorio.destinosDe(ayer),
      this.notas.notasDe(fecha),
      this.parametros.obtenerTextoOpcional('DAF_REPORTE_SUPERVISOR'),
      this.parametros.obtenerTextoOpcional('DAF_REPORTE_SUPERVISOR_PLACA'),
      this.parametros.obtenerTextoOpcional('DAF_REPORTE_HORARIO_DIA'),
      this.parametros.obtenerTextoOpcional('DAF_REPORTE_HORARIO_NOCHE'),
    ]);
    const sectorDe = new Map(conductores.map((c) => [c.id, c.sector]));
    const amaneceEn = new Map<number, string>();
    for (const destino of destinosAyer) {
      if (destino.ubicacion)
        amaneceEn.set(destino.vehiculoId, destino.ubicacion.nombre);
      else if (destino.domicilio)
        amaneceEn.set(destino.vehiculoId, 'Domicilio del conductor');
    }
    return armarDistribucion({
      fecha: fecha.toISOString().slice(0, 10),
      conductores: resumen.conductores.map((c) => ({
        id: c.id,
        nombre: c.nombre,
        sector: sectorDe.get(c.id) ?? null,
        turno: c.turno,
      })),
      operativos: resumen.operativos.map((o) => ({
        identificador: o.identificador,
        zonal: o.zonal,
        horaInicio: o.horaInicio,
        horaFin: o.horaFin,
        cubierto: o.cubierto,
        tramos: o.tramos.map((t) => ({
          conductorId: t.conductorId,
          vehiculoId: t.vehiculoId,
        })),
      })),
      vehiculos: resumen.vehiculos.lista.map((v) => ({
        id: v.id,
        placa: v.placa,
        enTaller: v.enTaller,
        conductorDelDiaId: v.conductorDelDia?.id ?? null,
      })),
      guardas: resumen.finDelDia.map((g) => ({
        vehiculoId: g.vehiculoId,
        tipo: g.declarada?.tipo ?? g.tipo,
        ubicacion: g.declarada ? g.declarada.ubicacion : g.ubicacion,
      })),
      amaneceEn,
      notas: notas.map(
        (n): NotaDistribucion => ({
          id: n.id,
          tipo: n.tipo === 'CITA' ? 'CITA' : 'NOTA',
          conductor: n.conductor,
          placa: n.placa,
          detalle: n.detalle,
        }),
      ),
      supervisor: { nombre: supervisor, placa },
      horarios: {
        dia: dia || '08H00 - 16H30',
        noche: noche || '17H30 A 02H00',
      },
    });
  }

  /** El Excel del día: una hoja con el nombre del día («3 DICIEMBRE»). */
  async excelDelDia(fecha: Date): Promise<Buffer> {
    return libroDistribucion([await this.modelo(fecha)]);
  }

  /**
   * El Excel del mes (`AAAA-MM`): una hoja por cada día con algo planificado (conductores con
   * operativos o con vehículo del día). Sin ninguno, lo dice.
   */
  async excelDelMes(mes: string): Promise<Buffer> {
    const [anio, numero] = mes.split('-').map(Number);
    const dias = new Date(Date.UTC(anio, numero, 0)).getUTCDate();
    const modelos: ModeloDistribucion[] = [];
    // Uno por uno: cada día lee el resumen completo de «Planificar el día».
    for (let d = 1; d <= dias; d += 1) {
      const fecha = new Date(Date.UTC(anio, numero - 1, d));
      const tramos = await this.repositorio.tramosDeFecha(fecha);
      if (!tramos.some((t) => t.conductorId !== null)) continue;
      modelos.push(await this.modelo(fecha));
    }
    if (modelos.length === 0) {
      throw new ValidacionError(
        `Ningún día de ${mes} tiene conductores asignados: no hay distribución que exportar.`,
        { mes },
      );
    }
    return libroDistribucion(modelos);
  }

  /** El PDF del día: la misma tabla, horizontal y ajustada a una página de ancho. */
  async pdfDelDia(fecha: Date): Promise<Buffer> {
    const modelo = await this.modelo(fecha);
    return pdfDesdeHtml(htmlDistribucion(modelo), {
      pie: `SIGOC · ${modelo.titulo}`,
    });
  }

  // ─────────────────────────── Notas y citas ───────────────────────────

  async listarNotas(fecha: Date) {
    return (await this.notas.notasDe(fecha)).map((n) => ({
      id: n.id,
      tipo: n.tipo,
      conductor: n.conductor,
      placa: n.placa,
      detalle: n.detalle,
    }));
  }

  async agregarNota(fecha: Date, datos: NuevaNota, autor: Autor) {
    const detalle = datos.detalle.trim();
    if (detalle === '') {
      throw new ValidacionError('Escriba el detalle de la nota.', {});
    }
    const creada = await this.notas.ejecutarEnTransaccion(async (cliente) => {
      const nota = await this.notas.crearNota(
        {
          fecha,
          tipo: datos.tipo,
          conductor: datos.conductor?.trim() || null,
          placa: datos.placa?.trim().toUpperCase() || null,
          detalle,
          registradoPor: autor.usuarioId,
        },
        cliente,
      );
      await this.auditoria.registrar(
        {
          entidad: 't_nota_distribucion',
          entidadId: nota.id,
          accion: AccionAuditoria.CREAR,
          cambios: [{ campo: 'nota', valorNuevo: `${nota.tipo}: ${detalle}` }],
          usuario: autor.usuarioId,
          rol: autor.rol,
        },
        cliente,
      );
      return nota;
    });
    return {
      id: creada.id,
      tipo: creada.tipo,
      conductor: creada.conductor,
      placa: creada.placa,
      detalle: creada.detalle,
    };
  }

  async quitarNota(id: number, autor: Autor): Promise<void> {
    const nota = await this.notas.nota(id);
    if (!nota) {
      throw new RecursoNoEncontradoError('La nota indicada no existe.', { id });
    }
    await this.notas.ejecutarEnTransaccion(async (cliente) => {
      await this.notas.borrarNota(id, cliente);
      await this.auditoria.registrar(
        {
          entidad: 't_nota_distribucion',
          entidadId: id,
          accion: AccionAuditoria.ELIMINAR,
          cambios: [
            { campo: 'nota', valorAnterior: `${nota.tipo}: ${nota.detalle}` },
          ],
          usuario: autor.usuarioId,
          rol: autor.rol,
        },
        cliente,
      );
    });
  }
}
