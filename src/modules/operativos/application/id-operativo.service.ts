/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Operativos
 * Archivo: id-operativo.service.ts
 * Responsabilidad: Decidir el prefijo y el número del Id Operativo de los formularios de tipo elegible.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-18
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 * ID OPERATIVO CON TIPO ELEGIBLE (2026-11-18). Ver docs/CONTRATO-id-operativo-tipo-elegible.md.
 *
 * Lee la configuración del formulario (`ConfiguracionIdOperativo`, publicada por
 * `configuracion`) y no pregunta nunca por el número del formulario:
 *
 *   · PREFIJO_FIJO: no interviene. El alta sigue por `GeneradorIdentificadorService` y el
 *     máximo con candado, exactamente como antes. Si llega un tipo, 400.
 *   · TIPO_ELEGIBLE: el tipo es obligatorio y debe ser uno de los activos; su código es el
 *     prefijo, y el número sale de `t_contador_id_operativo` (regla 1: por formulario, prefijo y
 *     fecha del operativo; OC e IC por separado; vuelve a 001 cada día; no se reutiliza).
 *
 * El Id se asigna al crear y queda FIJO: la edición no pasa por aquí.
 * ═══════════════════════════════════════════════════════════════════════════════
 */

import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';

import { ValidacionError } from '../../../common/errors/errores-dominio';
import {
  tiposActivos,
  type ConfiguracionIdOperativo,
} from '../../configuracion/domain/configuracion-id-operativo';
import { OperativosRepository } from '../infrastructure/operativos.repository';
import { GeneradorIdentificadorService } from './generador-identificador.service';

/** El Id ya decidido para un operativo de tipo elegible. */
export interface IdAsignado {
  prefijo: string;
  secuencial: number;
  identificador: string;
}

@Injectable()
export class IdOperativoService {
  constructor(
    private readonly repositorio: OperativosRepository,
    private readonly generador: GeneradorIdentificadorService,
  ) {}

  /**
   * El tipo con que se registrará el operativo, ya validado contra la configuración. `null` si
   * el formulario es de prefijo fijo (y entonces no se admite tipo). Se llama ANTES de abrir la
   * transacción: un tipo inválido no deja nada escrito.
   */
  tipoDelRegistro(
    configuracion: ConfiguracionIdOperativo,
    tipoCodigo: string | undefined,
    nombreFormulario: string,
  ): string | null {
    if (configuracion.modo !== 'TIPO_ELEGIBLE') {
      if (tipoCodigo !== undefined) {
        throw new ValidacionError(
          `El formulario ${nombreFormulario} usa un prefijo fijo: no se elige el tipo de operativo.`,
          { tipoCodigo },
        );
      }
      return null;
    }

    const activos = tiposActivos(configuracion);
    if (tipoCodigo === undefined) {
      throw new ValidacionError(
        `Elija el tipo de operativo: ${activos
          .map((tipo) => `${tipo.codigo} · ${tipo.nombre}`)
          .join(' o ')}.`,
        { tiposPermitidos: activos.map((tipo) => tipo.codigo) },
      );
    }
    if (!activos.some((tipo) => tipo.codigo === tipoCodigo)) {
      throw new ValidacionError(
        `El tipo de operativo «${tipoCodigo}» no está disponible en el formulario ${nombreFormulario}.`,
        { tipoCodigo, tiposPermitidos: activos.map((tipo) => tipo.codigo) },
      );
    }
    return tipoCodigo;
  }

  /**
   * Asigna el Id de un operativo de tipo elegible DENTRO de la transacción del alta: el número
   * sale del contador atómico, así dos registros simultáneos no comparten número.
   */
  async asignar(
    clave: {
      formularioId: number;
      tipoCodigo: string;
      fechaJornada: Date;
      cuadroId: number;
    },
    cliente: Prisma.TransactionClient,
  ): Promise<IdAsignado> {
    const secuencial = await this.repositorio.siguienteNumeroDelContador(
      {
        formularioId: clave.formularioId,
        prefijo: clave.tipoCodigo,
        fechaJornada: clave.fechaJornada,
        cuadroId: clave.cuadroId,
      },
      cliente,
    );
    return {
      prefijo: clave.tipoCodigo,
      secuencial,
      identificador: this.generador.componer(
        clave.tipoCodigo,
        secuencial,
        clave.fechaJornada,
      ),
    };
  }

  /**
   * El Id que se asignaría ahora, SIN reservarlo: la vista previa del registro. Es informativo;
   * el definitivo lo asigna `asignar` al crear.
   */
  async vistaPrevia(clave: {
    formularioId: number;
    tipoCodigo: string;
    fechaJornada: Date;
    cuadroId: number | null;
  }): Promise<IdAsignado> {
    const secuencial = await this.repositorio.proximoNumeroSinReservar({
      formularioId: clave.formularioId,
      prefijo: clave.tipoCodigo,
      fechaJornada: clave.fechaJornada,
      cuadroId: clave.cuadroId,
    });
    return {
      prefijo: clave.tipoCodigo,
      secuencial,
      identificador: this.generador.componer(
        clave.tipoCodigo,
        secuencial,
        clave.fechaJornada,
      ),
    };
  }
}
