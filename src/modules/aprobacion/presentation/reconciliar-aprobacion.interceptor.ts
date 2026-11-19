/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Aprobación por persona
 * Archivo: reconciliar-aprobacion.interceptor.ts
 * Responsabilidad: Después de cada escritura de operativos que sale bien, devolver a revisión la
 *   jornada aprobada que quedó con personal sin aprobar.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-19
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 * POR QUÉ UN INTERCEPTOR Y NO UNA LLAMADA EN CADA MÉTODO DE `operativos`.
 *
 * Una parte aprobada vuelve a pendiente sola cuando cambia su huella (`huella-parte.ts`): la
 * Jornada, la Matriz y el cierre ya la leen como pendiente, sin que nadie escriba nada. Lo único
 * que falta es mover el ESTADO de la jornada aprobada a EN_REVISION y avisar a su Aprobador. Hay
 * once caminos que editan operativos y personal; engancharlos uno por uno dejaría el día en que
 * se agregue el duodécimo sin aviso. Aquí se cubren todos.
 *
 * Corre DESPUÉS de confirmar la escritura (regla 6: los avisos, tras la transacción). Si falla, no
 * deshace la edición: se registra, y la próxima acción del Aprobador reconcilia antes de decidir
 * (`AprobacionJornadaService.ejecutar`). Solo en métodos que escriben.
 * ═══════════════════════════════════════════════════════════════════════════════
 */

import {
  Injectable,
  type CallHandler,
  type ExecutionContext,
  type NestInterceptor,
} from '@nestjs/common';
import type { Request } from 'express';
import { from, type Observable } from 'rxjs';
import { concatMap } from 'rxjs/operators';

import { LoggerService } from '../../../common/logger/logger.service';
import { AprobacionJornadaService } from '../application/aprobacion-jornada.service';

const LECTURAS = new Set(['GET', 'HEAD', 'OPTIONS']);

@Injectable()
export class ReconciliarAprobacionInterceptor implements NestInterceptor {
  constructor(
    private readonly aprobaciones: AprobacionJornadaService,
    private readonly logger: LoggerService,
  ) {}

  intercept(
    contexto: ExecutionContext,
    siguiente: CallHandler,
  ): Observable<unknown> {
    const metodo = contexto.switchToHttp().getRequest<Request>().method;
    if (LECTURAS.has(metodo)) return siguiente.handle();

    return siguiente.handle().pipe(
      concatMap((respuesta: unknown) =>
        from(
          this.aprobaciones
            .reconciliarRecientes()
            .catch((error: unknown) => {
              this.logger.error(
                'Jornada: no se pudo reconciliar la aprobación',
                {
                  error: error instanceof Error ? error.message : String(error),
                },
              );
            })
            .then(() => respuesta),
        ),
      ),
    );
  }
}
