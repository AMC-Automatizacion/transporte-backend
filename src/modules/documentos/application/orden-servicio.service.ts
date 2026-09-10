/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Órdenes de servicio
 * Archivo: orden-servicio.service.ts
 * Responsabilidad: Emitir las órdenes de un operativo y servir las propias.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-08-06
 *
 * CU-09. **Una orden por funcionario, y ninguna menciona a los demás** (RN-49).
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 * EL CONTENIDO SE CONGELA EN LA EMISIÓN.
 *
 * `oser_dato_aislado` guarda los cuatro campos tal como estaban al imprimir. Si la DAF
 * cambia el conductor media hora después, la orden ya entregada **sigue diciendo lo que
 * decía**: es evidencia de lo comunicado, no una vista en vivo. Un documento que se
 * modifica solo no sirve para responder «¿qué le dijeron a esta persona?».
 *
 * La corrección no reescribe: **anula y reemite** (INV-25). La anterior queda en la tabla
 * marcada como no vigente, que es la diferencia entre corregir y hacer desaparecer.
 * ═══════════════════════════════════════════════════════════════════════════════
 *
 * LA CONSULTA PROPIA FILTRA POR LA IDENTIDAD DEL SERVIDOR. `/ordenes-servicio/mias` no
 * acepta ningún parámetro que diga de quién son las órdenes: el funcionario sale del
 * usuario autenticado. Es el caso 6 del plan, y la única forma de que manipular la
 * petición no sirva de nada.
 */

import { Injectable } from '@nestjs/common';
import { AccionAuditoria, type Prisma } from '@prisma/client';

import { AuditoriaService } from '../../../common/auditoria/auditoria.service';
import { CODIGOS_ERROR } from '../../../common/errors/codigos-error';
import {
  RecursoNoEncontradoError,
  ReglaNegocioError,
} from '../../../common/errors/errores-dominio';
import { LoggerService } from '../../../common/logger/logger.service';
import { construirDatoAislado } from '../domain/dato-aislado';
import {
  OrdenServicioRepository,
  type OperativoParaOrden,
  type OrdenConOperativo,
} from '../infrastructure/orden-servicio.repository';

/** Quién emite. Lo resuelve `IdentidadGuard`, nunca el cuerpo. */
export interface Emisor {
  usuarioId: number;
}

@Injectable()
export class OrdenServicioService {
  constructor(
    private readonly repositorio: OrdenServicioRepository,
    private readonly auditoria: AuditoriaService,
    private readonly logger: LoggerService,
  ) {}

  /**
   * RF-045. Emite una orden por cada funcionario asignado.
   *
   * VAL-30: sin personal no hay destinatario, y un documento sin destinatario no es una
   * orden de servicio. Se responde con el identificador del operativo para que el
   * Director sepa cuál revisar.
   */
  async emitir(
    operativoId: number,
    emisor: Emisor,
  ): Promise<OrdenConOperativo[]> {
    const operativo = await this.exigirOperativo(operativoId);

    if (operativo.personal.length === 0) {
      throw new ReglaNegocioError(
        CODIGOS_ERROR.CUADRO_CERRADO,
        `El operativo ${operativo.identificador} no tiene personal asignado: no hay a quién entregar la orden.`,
        { operativoId },
      );
    }

    await this.repositorio.ejecutarEnTransaccion(async (cliente) => {
      for (const asignacion of operativo.personal) {
        await this.emitirPara(
          operativo,
          asignacion.funcionarioId,
          emisor,
          cliente,
        );
      }
    });

    // Evento `OrdenServicioEmitida`, después de confirmar. **Sin los nombres**: el
    // registro de actividad no es el sitio donde deba quedar quién sale a qué.
    this.logger.log('Órdenes de servicio emitidas', {
      identificador: operativo.identificador,
      ordenes: operativo.personal.length,
      emitidaPor: emisor.usuarioId,
    });

    return this.repositorio.listarDeOperativo(operativoId);
  }

  /** Lo ya emitido para un operativo. Lo consulta la pantalla P-05. */
  async consultarDeOperativo(
    operativoId: number,
  ): Promise<OrdenConOperativo[]> {
    await this.exigirOperativo(operativoId);
    return this.repositorio.listarDeOperativo(operativoId);
  }

  /**
   * RN-49. Las órdenes del funcionario que consulta. **Nunca las de otro.**
   *
   * El identificador de la persona sale del usuario autenticado y de ningún otro sitio:
   * no hay parámetro que lo altere. Si la cuenta no tiene ficha de personal asociada, se
   * dice con claridad en lugar de devolver una lista vacía que parecería «no tiene
   * órdenes».
   */
  async consultarPropias(
    usuarioId: number,
    desde?: Date,
  ): Promise<OrdenConOperativo[]> {
    const funcionarioId =
      await this.repositorio.funcionarioDeUsuario(usuarioId);

    if (funcionarioId === null) {
      throw new RecursoNoEncontradoError(
        'Su usuario no tiene una ficha de personal asociada, así que no puede recibir órdenes de servicio. Comuníquelo al administrador del sistema.',
        { usuarioId },
      );
    }

    return this.repositorio.listarDeFuncionario(funcionarioId, desde);
  }

  /** Una orden concreta, por su código. Para descargar el documento. */
  async obtenerPorCodigo(codigo: string): Promise<OrdenConOperativo> {
    const orden = await this.repositorio.buscarPorCodigo(codigo);

    if (!orden) {
      throw new RecursoNoEncontradoError(
        `No existe una orden de servicio con el código ${codigo}.`,
        { codigo },
      );
    }

    return orden;
  }

  // ─────────────────────────── Apoyo ───────────────────────────

  /**
   * Emite la orden de una persona: anula la anterior y escribe la nueva.
   *
   * Las dos operaciones van con el MISMO cliente de transacción. `uq_orden_vigente` es un
   * índice único parcial: si entre una y otra se colara otra emisión, la base rechazaría
   * la segunda, y con razón.
   */
  private async emitirPara(
    operativo: OperativoParaOrden,
    funcionarioId: number,
    emisor: Emisor,
    cliente: Prisma.TransactionClient,
  ): Promise<void> {
    const asignacion = operativo.personal.find(
      (fila) => fila.funcionarioId === funcionarioId,
    );

    if (!asignacion) return;

    const anuladas = await this.repositorio.anularVigentes(
      operativo.id,
      funcionarioId,
      cliente,
    );

    const emisiones = await this.repositorio.contarEmisiones(
      operativo.id,
      funcionarioId,
      cliente,
    );

    // POL-09. Cuatro valores sueltos: el constructor no recibe el operativo.
    const datoAislado = construirDatoAislado({
      // 2026-09-08. El horario de la orden es el de ESTA persona: su ventana propia si la
      // tiene, o la del operativo. La orden ya es por funcionario (RN-50), así que su hoja
      // dice el turno que le toca a ella, no el del operativo entero.
      horaInicio: asignacion.horaInicio ?? operativo.horaInicio,
      horaFin: asignacion.horaFin ?? operativo.horaFin,
      nombreFuncionario: `${asignacion.funcionario.apellidos} ${asignacion.funcionario.nombres}`,
      nombreConductor: operativo.conductor?.nombreCompleto ?? null,
      telefonoConductor: operativo.conductor?.telefono ?? null,
      placa: operativo.vehiculo?.placa ?? null,
    });

    const creada = await this.repositorio.crear(
      {
        operativoId: operativo.id,
        funcionarioId,
        codigo: componerCodigo(
          operativo.identificador,
          funcionarioId,
          emisiones + 1,
        ),
        datoAislado: datoAislado as unknown as Prisma.InputJsonValue,
        emitidaPor: emisor.usuarioId,
      },
      cliente,
    );

    await this.auditoria.registrar(
      {
        entidad: 't_orden_servicio',
        entidadId: creada.id,
        operativoId: operativo.id,
        accion: AccionAuditoria.EMITIR,
        cambios:
          anuladas > 0
            ? [
                {
                  campo: 'oser_vigente',
                  valorAnterior: 'true',
                  valorNuevo: 'false',
                },
              ]
            : undefined,
        usuario: emisor.usuarioId,
      },
      cliente,
    );
  }

  private async exigirOperativo(id: number): Promise<OperativoParaOrden> {
    const operativo = await this.repositorio.buscarOperativo(id);

    if (!operativo) {
      throw new RecursoNoEncontradoError(
        'El operativo indicado no existe o fue retirado del cuadro.',
        { operativoId: id },
      );
    }

    return operativo;
  }
}

/**
 * RF-049. El código único de la emisión.
 *
 * Se compone de datos que ya existen —el identificador del operativo, la persona y el
 * número de emisión— en lugar de un consecutivo suelto: así el código **dice de qué
 * orden habla** cuando alguien lo cita en un oficio, y la reemisión se distingue de la
 * primera entrega sin consultar la base.
 *
 * A diferencia de `cuad_orden_trabajo` (PV-28), aquí generarlo es lo correcto: FASE2
 * §CU-09 dice que **el sistema** registra la emisión con código único. Lo que ninguna
 * fuente fija es su forma, y esta se eligió por ser trazable, no por ser bonita.
 */
function componerCodigo(
  identificador: string,
  funcionarioId: number,
  numeroDeEmision: number,
): string {
  return `OS-${identificador}-${funcionarioId}-${numeroDeEmision}`;
}
