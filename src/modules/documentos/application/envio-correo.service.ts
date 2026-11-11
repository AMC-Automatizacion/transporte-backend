/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Órdenes de servicio · envío por correo
 * Archivo: envio-correo.service.ts
 * Responsabilidad: Enviar las órdenes firmadas al correo de su funcionario y dejar constancia de cada envío.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-12
 *
 * REGLAS (decididas con el usuario el 2026-11-12):
 *   · solo se envían órdenes VIGENTES y FIRMADAS, con el PDF firmado que guarda `t_orden_firma`;
 *   · el Director elige a qué correos va cada una, pero SOLO entre los de la ficha del funcionario
 *     (institucional y personal): el servidor rechaza cualquier otra dirección. Así nadie puede usar el
 *     envío para sacar una orden a un correo ajeno (RN-49: cada orden es solo de su funcionario);
 *   · el asunto y el cuerpo los arma el servidor; no viaja texto libre.
 *
 * Cada envío se guarda en `t_orden_envio_correo` con su traza `ENVIAR_CORREO` en la misma transacción.
 * La traza no lleva las direcciones (datos personales): solo cuántas, el estado y el id del mensaje.
 *
 * SI EL SERVICIO NO RESPONDE, el lote se detiene: las que faltan vuelven como «No se intentó» sin
 * esperar otro tiempo agotado por cada una.
 */

import { createHash } from 'node:crypto';

import { Injectable } from '@nestjs/common';
import {
  AccionAuditoria,
  type EstadoEnvioCorreo,
  type RolDepartamental,
} from '@prisma/client';

import { AuditoriaService } from '../../../common/auditoria/auditoria.service';
import { descifrarArchivo } from '../../../common/cifrado/cifrado-archivos';
import { ValidacionError } from '../../../common/errors/errores-dominio';
import { LoggerService } from '../../../common/logger/logger.service';
import {
  CorreoNoDisponibleError,
  CorreoNotificacionesClient,
} from '../infrastructure/correo-notificaciones.client';
import {
  EnvioCorreoRepository,
  type OrdenParaCorreo,
} from '../infrastructure/envio-correo.repository';
import { OrdenServicioRepository } from '../infrastructure/orden-servicio.repository';
import { formatearNumeroOrden } from './estado-orden';
import { enLenguajeNatural } from './reglas-matriz';

/** Por petición. El frontend envía de a 10 para no pasar el minuto del proxy. */
export const MAXIMO_ENVIOS_POR_PEDIDO = 20;

export const MOTIVO_NO_INTENTADO =
  'No se intentó: el servicio de correo no respondió. Vuelva a enviarla.';

export type TipoCorreo = 'INSTITUCIONAL' | 'PERSONAL';

export interface CorreoDelFuncionario {
  direccion: string;
  tipo: TipoCorreo;
}

export interface UltimoEnvio {
  estado: EstadoEnvioCorreo;
  destinatarios: string[];
  aceptados: string[];
  rechazados: string[];
  motivo: string | null;
  simulado: boolean;
  enviadoEn: string;
}

/** Una orden firmada de la jornada, con a dónde se puede enviar y su último envío. */
export interface OrdenFirmadaParaCorreo {
  ordenId: number;
  codigo: string;
  numeroOrden: string | null;
  funcionario: string;
  operativoId: number;
  operativo: string;
  correos: CorreoDelFuncionario[];
  ultimoEnvio: UltimoEnvio | null;
}

/** Quién envía: va explícito a la traza, sin depender del contexto de la petición. */
export interface AutorEnvio {
  usuarioId: number;
  rol: RolDepartamental;
}

export interface EnvioPedido {
  ordenId: number;
  correos: string[];
}

export type EstadoResultadoEnvio = EstadoEnvioCorreo | 'NO_ENVIADA';

export interface ResultadoEnvioOrden {
  ordenId: number;
  codigo: string | null;
  funcionario: string | null;
  estado: EstadoResultadoEnvio;
  aceptados: string[];
  rechazados: string[];
  motivo: string | null;
}

export interface ResultadoEnvioCorreo {
  enviadas: number;
  fallidas: number;
  simulado: boolean;
  resultados: ResultadoEnvioOrden[];
}

const nombreDe = (persona: { apellidos: string; nombres: string }) =>
  `${persona.apellidos} ${persona.nombres}`;

const normalizar = (direccion: string) => direccion.trim().toLowerCase();

/** Los correos de la ficha, sin vacíos ni repetidos; el institucional primero. */
export function correosDelFuncionario(funcionario: {
  correoInstitucional: string | null;
  correoPersonal: string | null;
}): CorreoDelFuncionario[] {
  const lista: CorreoDelFuncionario[] = [];
  const institucional = funcionario.correoInstitucional?.trim();
  const personal = funcionario.correoPersonal?.trim();
  if (institucional)
    lista.push({ direccion: institucional, tipo: 'INSTITUCIONAL' });
  if (personal && normalizar(personal) !== normalizar(institucional ?? '')) {
    lista.push({ direccion: personal, tipo: 'PERSONAL' });
  }
  return lista;
}

/** ENVIADO si aceptó todas, RECHAZADO si ninguna, PARCIAL si algunas. */
export function estadoDelEnvio(
  aceptados: string[],
  rechazados: string[],
): EstadoEnvioCorreo {
  if (aceptados.length === 0) return 'RECHAZADO';
  return rechazados.length > 0 ? 'PARCIAL' : 'ENVIADO';
}

/**
 * `X-Idempotency-Key` del envío: la orden, cuántos envíos YA ENTREGADOS al servicio tiene antes y una
 * huella de los destinatarios. Si un envío quedó FALLIDO por un tiempo agotado pero el servicio sí lo
 * encoló, reintentarlo a los mismos correos repite la clave y Notificaciones no crea otro correo. Un
 * reenvío después de uno entregado, o a otros correos, lleva clave nueva.
 */
export function claveDeEnvio(
  ordenId: number,
  entregadosAntes: number,
  destinatarios: readonly string[],
): string {
  const huella = createHash('sha256')
    .update(
      [...destinatarios]
        .map((d) => d.toLowerCase())
        .sort()
        .join(','),
    )
    .digest('hex')
    .slice(0, 12);
  return `transporte:orden:${ordenId}:envio:${entregadosAntes + 1}:${huella}`;
}

const escaparHtml = (texto: string) =>
  texto
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

@Injectable()
export class EnvioCorreoService {
  constructor(
    private readonly envios: EnvioCorreoRepository,
    private readonly ordenes: OrdenServicioRepository,
    private readonly correo: CorreoNotificacionesClient,
    private readonly auditoria: AuditoriaService,
    private readonly logger: LoggerService,
  ) {}

  /** ¿Se puede enviar desde este servidor? */
  estado(): { habilitado: boolean; motivo: string | null; simulado: boolean } {
    return this.correo.disponible();
  }

  /** Las órdenes firmadas de la jornada, con los correos de su funcionario y su último envío. */
  async firmadas(fecha: Date): Promise<OrdenFirmadaParaCorreo[]> {
    const ordenes = await this.envios.firmadasEnFecha(fecha);
    return ordenes.map((orden) => ({
      ordenId: orden.id,
      codigo: orden.codigo,
      numeroOrden: formatearNumeroOrden(
        orden.numeroAnio,
        orden.numeroSecuencial,
      ),
      funcionario: nombreDe(orden.funcionario),
      operativoId: orden.operativoId,
      operativo: orden.operativo.identificador,
      correos: correosDelFuncionario(orden.funcionario),
      ultimoEnvio: this.ultimoEnvio(orden),
    }));
  }

  async enviar(
    pedidos: EnvioPedido[],
    autor: AutorEnvio,
  ): Promise<ResultadoEnvioCorreo> {
    const ids = pedidos.map((pedido) => pedido.ordenId);
    if (new Set(ids).size !== ids.length) {
      throw new ValidacionError('Una orden aparece dos veces en el envío.');
    }
    // Sin servicio no se lee ni se descifra nada: se avisa de una vez.
    const disponible = this.correo.disponible();
    if (!disponible.habilitado) {
      throw new CorreoNoDisponibleError(disponible.motivo ?? '');
    }

    const ordenes = new Map(
      (await this.envios.buscarPorIds(ids)).map((orden) => [orden.id, orden]),
    );
    const resultados: ResultadoEnvioOrden[] = [];
    let detenido = false;

    for (const pedido of pedidos) {
      const orden = ordenes.get(pedido.ordenId);
      if (detenido) {
        resultados.push(
          this.noEnviada(pedido.ordenId, orden, MOTIVO_NO_INTENTADO),
        );
        continue;
      }
      const resultado = await this.enviarUna(pedido, orden, autor);
      resultados.push(resultado.resultado);
      detenido = resultado.detener;
    }

    const enviadas = resultados.filter(
      (r) => r.estado === 'ENVIADO' || r.estado === 'PARCIAL',
    ).length;
    return {
      enviadas,
      fallidas: resultados.length - enviadas,
      simulado: disponible.simulado,
      resultados,
    };
  }

  private async enviarUna(
    pedido: EnvioPedido,
    orden: OrdenParaCorreo | undefined,
    autor: AutorEnvio,
  ): Promise<{ resultado: ResultadoEnvioOrden; detener: boolean }> {
    if (!orden) {
      return {
        resultado: this.noEnviada(
          pedido.ordenId,
          orden,
          'No existe esa orden de servicio.',
        ),
        detener: false,
      };
    }
    if (!orden.vigente || !orden.firma) {
      return {
        resultado: this.noEnviada(
          pedido.ordenId,
          orden,
          'Solo se envían órdenes vigentes y firmadas.',
        ),
        detener: false,
      };
    }

    // RN-49: solo a los correos de la ficha de ESTE funcionario, sin repetir.
    const permitidos = new Map(
      correosDelFuncionario(orden.funcionario).map((c) => [
        normalizar(c.direccion),
        c.direccion,
      ]),
    );
    const destinatarios = [...new Set(pedido.correos.map(normalizar))];
    if (destinatarios.length === 0) {
      return {
        resultado: this.noEnviada(
          pedido.ordenId,
          orden,
          'Elija al menos un correo.',
        ),
        detener: false,
      };
    }
    if (destinatarios.some((direccion) => !permitidos.has(direccion))) {
      return {
        resultado: this.noEnviada(
          pedido.ordenId,
          orden,
          'Solo se envía a los correos registrados en la ficha del funcionario.',
        ),
        detener: false,
      };
    }
    const para = destinatarios.map(
      (direccion) => permitidos.get(direccion) ?? direccion,
    );

    const cifrado = await this.ordenes.pdfFirmado(orden.id);
    if (!cifrado) {
      return {
        resultado: this.noEnviada(
          pedido.ordenId,
          orden,
          'Solo se envían órdenes vigentes y firmadas.',
        ),
        detener: false,
      };
    }

    const numero = formatearNumeroOrden(
      orden.numeroAnio,
      orden.numeroSecuencial,
    );
    let estado: EstadoEnvioCorreo;
    let aceptados: string[] = [];
    let rechazados: string[] = [];
    let mensajeId: string | null = null;
    let motivo: string | null = null;
    let simulado = false;
    let detener = false;

    try {
      const respuesta = await this.correo.enviar({
        para,
        asunto: this.asunto(orden, numero),
        cuerpo: this.cuerpo(orden, numero),
        adjunto: {
          nombre: `orden-${numero ?? orden.codigo}.pdf`,
          contenido: descifrarArchivo(cifrado),
        },
        claveIdempotencia: claveDeEnvio(
          orden.id,
          orden._count.enviosCorreo,
          para,
        ),
      });
      aceptados = respuesta.aceptados;
      rechazados = respuesta.rechazados;
      mensajeId = respuesta.mensajeId;
      simulado = respuesta.simulado;
      estado = estadoDelEnvio(aceptados, rechazados);
      if (estado === 'RECHAZADO') {
        motivo = 'El servicio de correo rechazó todas las direcciones.';
      } else if (estado === 'PARCIAL') {
        motivo = `No se entregó a ${rechazados.length} de ${para.length} correos.`;
      }
    } catch (fallo) {
      estado = 'FALLIDO';
      motivo =
        fallo instanceof CorreoNoDisponibleError
          ? fallo.message
          : 'No se pudo enviar el correo.';
      detener = true;
      if (!(fallo instanceof CorreoNoDisponibleError)) {
        this.logger.error('Falló el envío de una orden por correo.', {
          ordenId: orden.id,
          error: fallo instanceof Error ? fallo.name : 'error',
        });
      }
    }

    await this.envios.ejecutarEnTransaccion(async (cliente) => {
      await this.envios.guardar(
        {
          ordenId: orden.id,
          destinatarios: para,
          aceptados,
          rechazados,
          estado,
          mensajeId,
          motivo,
          simulado,
          usuarioId: autor.usuarioId,
        },
        cliente,
      );
      await this.auditoria.registrar(
        {
          entidad: 't_orden_servicio',
          entidadId: orden.id,
          accion: AccionAuditoria.ENVIAR_CORREO,
          operativoId: orden.operativoId,
          usuario: autor.usuarioId,
          rol: autor.rol,
          cambios: [
            { campo: 'codigo', valorNuevo: orden.codigo },
            { campo: 'estado', valorNuevo: estado },
            { campo: 'destinatarios', valorNuevo: String(para.length) },
            { campo: 'aceptados', valorNuevo: String(aceptados.length) },
            ...(mensajeId ? [{ campo: 'mensaje', valorNuevo: mensajeId }] : []),
            ...(simulado ? [{ campo: 'simulado', valorNuevo: 'SI' }] : []),
          ],
        },
        cliente,
      );
    });

    return {
      resultado: {
        ordenId: orden.id,
        codigo: orden.codigo,
        funcionario: nombreDe(orden.funcionario),
        estado,
        aceptados,
        rechazados,
        motivo,
      },
      detener,
    };
  }

  private noEnviada(
    ordenId: number,
    orden: OrdenParaCorreo | undefined,
    motivo: string,
  ): ResultadoEnvioOrden {
    return {
      ordenId,
      codigo: orden?.codigo ?? null,
      funcionario: orden ? nombreDe(orden.funcionario) : null,
      estado: 'NO_ENVIADA',
      aceptados: [],
      rechazados: [],
      motivo,
    };
  }

  private ultimoEnvio(orden: OrdenParaCorreo): UltimoEnvio | null {
    const ultimo = orden.enviosCorreo[0];
    if (!ultimo) return null;
    return {
      estado: ultimo.estado,
      destinatarios: ultimo.destinatarios,
      aceptados: ultimo.aceptados,
      rechazados: ultimo.rechazados,
      motivo: ultimo.motivo,
      simulado: ultimo.simulado,
      enviadoEn: ultimo.enviadoEn.toISOString(),
    };
  }

  private asunto(orden: OrdenParaCorreo, numero: string | null): string {
    return `Orden de servicio ${numero ?? orden.codigo} · ${enLenguajeNatural(
      orden.operativo.cuadro.fecha,
    )}`;
  }

  private cuerpo(orden: OrdenParaCorreo, numero: string | null): string {
    const nombre = escaparHtml(nombreDe(orden.funcionario));
    const fecha = escaparHtml(enLenguajeNatural(orden.operativo.cuadro.fecha));
    const firmante = escaparHtml(orden.firma?.certificado ?? 'la Dirección');
    return [
      `<p>Estimado/a ${nombre}:</p>`,
      `<p>Se adjunta su orden de servicio <strong>${escaparHtml(
        numero ?? orden.codigo,
      )}</strong> para la jornada del ${fecha}, firmada electrónicamente por ${firmante}.</p>`,
      '<p>La orden es personal: contiene solo su asignación. No la reenvíe.</p>',
      '<p>Agencia Metropolitana de Control · Cuadro de Colores. Este mensaje se generó automáticamente; no responda a este correo.</p>',
    ].join('');
  }
}
