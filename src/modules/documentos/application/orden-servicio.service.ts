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
import { FirmaDigitalClient } from '../infrastructure/firma-digital.client';
import {
  OrdenServicioRepository,
  type OperativoParaOrden,
  type OrdenConOperativo,
} from '../infrastructure/orden-servicio.repository';
import {
  APARTADOS_POR_DEFECTO,
  exportarOrdenMemorando,
  HUECO,
  type Apartado,
  type DatosOrdenMemorando,
} from './exportador-orden-memorando';
import { comoHoraInstitucional, enLenguajeNatural } from './reglas-matriz';

/**
 * Los HUECOS que el editor por-orden completa. Todos opcionales: lo que no venga conserva
 * el hueco `XXXX`. Los TEXTOS LEGALES ya no están aquí: viven en la PLANTILLA (compartida),
 * que se edita aparte. Los operativos y el nombre se re-derivan del servidor (RN-51).
 */
export interface EditablesMemorando {
  numeroMemorando?: string;
  numeroOrden?: string;
  nut?: string;
  paraCargo?: string;
  paraDependencia?: string;
  direccionResponsable?: string;
  firmanteNombre?: string;
  firmanteCargo?: string;
  firmanteDependencia?: string;
  elaboradoPor?: string;
  siglasUnidad?: string;
}

/** Sustituye los tokens `{{clave}}` de un texto por sus valores. Lo desconocido queda igual. */
function resolverTokens(texto: string, tokens: Record<string, string>): string {
  return texto.replace(/\{\{\s*(\w+)\s*\}\}/g, (coincidencia, clave: string) =>
    clave in tokens ? tokens[clave] : coincidencia,
  );
}

/** Los apartados guardados deben ser una lista con la forma esperada; si no, se usa la de omisión. */
function apartadosValidos(valor: unknown): valor is Apartado[] {
  return (
    Array.isArray(valor) &&
    valor.every(
      (a) =>
        a !== null &&
        typeof a === 'object' &&
        typeof (a as Apartado).titulo === 'string' &&
        typeof (a as Apartado).tipo === 'string' &&
        typeof (a as Apartado).contenido === 'string',
    )
  );
}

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
    private readonly firma: FirmaDigitalClient,
  ) {}

  /**
   * El memorando de una orden: sus operativos en la jornada, en el formato oficial.
   *
   * A DIFERENCIA DE LA TARJETA CORTA, aquí sí se enumeran los operativos de la persona
   * (sigue siendo solo de ESA persona, RN-51). Lo que el sistema no conoce —número de
   * memorando, firmante, NUT…— sale como hueco `XXXX` para completarse después. MEMORANDO
   * U OFICIO y MOTIVO quedan en blanco (decisión del negocio, 2026-09-15).
   */
  async componerMemorando(
    codigo: string,
    editables?: EditablesMemorando,
  ): Promise<Buffer> {
    const pdf = await exportarOrdenMemorando(
      await this.datosDeMemorando(codigo, editables),
    );

    // FIRMA DIGITAL (2026-09-22). Si está configurada (variables FIRMA_*), devuelve el memorando
    // firmado; si no, lo devuelve tal cual. Ver `firma-digital.client.ts`.
    return this.firma.firmar(pdf);
  }

  /**
   * El PDF de la plantilla que se está editando, con DATOS DE MUESTRA (2026-09-22).
   *
   * Es la vista previa REAL del editor de plantilla: renderiza el memorando con los apartados que
   * la Dirección tiene en pantalla —aún sin guardar— y datos de ejemplo, para que vea cómo saldrá.
   * Los `{{tokens}}` se resuelven a valores de muestra; los huecos del sistema quedan como `XXXX`.
   * NO se firma (es una vista previa, no un documento emitido).
   */
  async previsualizarPlantilla(apartados: Apartado[]): Promise<Buffer> {
    const hoy = new Date();
    const ciudadFecha = `Quito, D.M., ${enLenguajeNatural(hoy)}`;
    const [anio, mes, dia] = hoy.toISOString().slice(0, 10).split('-');
    const fechaEmision = `${dia}/${mes}/${anio}`;
    const nombre = 'APELLIDOS NOMBRES (ejemplo)';
    const direccionResponsable = 'Dirección Metropolitana de Inspección';
    const cargo = 'Agente de control metropolitano';

    const tokens: Record<string, string> = {
      nombre,
      cargo,
      dependencia: direccionResponsable,
      fechaEmision,
      ciudadFecha,
      direccionResponsable,
      numeroMemorando: HUECO,
      numeroOrden: HUECO,
      nut: HUECO,
      firmante: HUECO,
      elaboradoPor: HUECO,
      siglasUnidad: HUECO,
    };

    return exportarOrdenMemorando({
      numeroMemorando: HUECO,
      ciudadFecha,
      para: { nombre, cargo, dependencia: HUECO },
      numeroOrden: HUECO,
      fechaEmision,
      direccionResponsable,
      operativos: [
        {
          identificador: 'IG-001-EJEMPLO',
          horario: '08H00 A 16H30',
          zonal: 'DMQ',
        },
        {
          identificador: 'IT-002-EJEMPLO',
          horario: '08H00 A 16H30',
          zonal: 'DMQ',
        },
      ],
      firmante: { nombre: HUECO, cargo: HUECO, dependencia: HUECO },
      nut: HUECO,
      elaboradoPor: HUECO,
      siglasUnidad: HUECO,
      apartados: apartados.map((apartado) => ({
        ...apartado,
        contenido: resolverTokens(apartado.contenido, tokens),
      })),
    });
  }

  /**
   * Los datos base del memorando: lo que el sistema conoce + los valores por omisión.
   *
   * Es lo que el editor de la Dirección precarga para completar. Los operativos y el nombre
   * salen del servidor y no se aceptan del cliente.
   */
  async datosDeMemorando(
    codigo: string,
    editables: EditablesMemorando = {},
  ): Promise<DatosOrdenMemorando> {
    const orden = await this.repositorio.buscarPorCodigo(codigo);

    if (!orden) {
      throw new RecursoNoEncontradoError(
        `No existe una orden de servicio con el código ${codigo}.`,
        { codigo },
      );
    }

    const fecha = orden.operativo.cuadro.fecha;
    const asignaciones = await this.repositorio.operativosDeFuncionarioEnFecha(
      orden.funcionarioId,
      fecha,
    );

    // `@db.Date` no tiene hora ni huso: los diez primeros caracteres del ISO son el día.
    const [anio, mes, dia] = fecha.toISOString().slice(0, 10).split('-');
    const con = (valor: string | undefined): string =>
      valor !== undefined && valor.trim() !== '' ? valor.trim() : HUECO;

    const nombre = `${orden.funcionario.apellidos} ${orden.funcionario.nombres}`;
    const ciudadFecha = `Quito, D.M., ${enLenguajeNatural(fecha)}`;
    const fechaEmision = `${dia}/${mes}/${anio}`;

    // La tramoya del documento, con lo que el editor por-orden haya completado.
    const chrome = {
      numeroMemorando: con(editables.numeroMemorando),
      numeroOrden: con(editables.numeroOrden),
      nut: con(editables.nut),
      direccionResponsable: con(editables.direccionResponsable),
      elaboradoPor: con(editables.elaboradoPor),
      siglasUnidad: con(editables.siglasUnidad),
      para: {
        // El nombre NO se toma del cliente: se re-deriva del servidor (RN-51).
        nombre,
        cargo: editables.paraCargo?.trim() || orden.funcionario.cargo || HUECO,
        dependencia: con(editables.paraDependencia),
      },
      firmante: {
        nombre: con(editables.firmanteNombre),
        cargo: con(editables.firmanteCargo),
        dependencia: con(editables.firmanteDependencia),
      },
    };

    const tokens: Record<string, string> = {
      nombre,
      cargo: chrome.para.cargo,
      dependencia: chrome.para.dependencia,
      fechaEmision,
      ciudadFecha,
      direccionResponsable: chrome.direccionResponsable,
      numeroMemorando: chrome.numeroMemorando,
      numeroOrden: chrome.numeroOrden,
      nut: chrome.nut,
      firmante: chrome.firmante.nombre,
      elaboradoPor: chrome.elaboradoPor,
      siglasUnidad: chrome.siglasUnidad,
    };

    // La PLANTILLA (compartida) da el cuerpo; aquí se sustituyen sus tokens.
    const plantilla = await this.obtenerPlantilla();
    const apartados = plantilla.map((apartado) => ({
      ...apartado,
      titulo: resolverTokens(apartado.titulo, tokens),
      contenido: resolverTokens(apartado.contenido, tokens),
    }));

    return {
      ...chrome,
      ciudadFecha,
      fechaEmision,
      operativos: asignaciones.map((asignacion) => ({
        identificador: asignacion.operativo.identificador,
        horario: `${comoHoraInstitucional(
          asignacion.horaInicio ?? asignacion.operativo.horaInicio,
        )} A ${comoHoraInstitucional(
          asignacion.horaFin ?? asignacion.operativo.horaFin,
        )}`,
        zonal:
          asignacion.operativo.zonales
            .map((fila) => fila.zonal.nombre)
            .join(', ') || '—',
      })),
      apartados,
    };
  }

  /** La plantilla global. Si aún no se ha guardado ninguna, la de omisión. */
  async obtenerPlantilla(): Promise<Apartado[]> {
    const guardada = await this.repositorio.obtenerApartadosPlantilla();
    return apartadosValidos(guardada) ? guardada : APARTADOS_POR_DEFECTO;
  }

  /** Guarda la plantilla global. Solo la Dirección (lo hace cumplir el controlador). */
  async guardarPlantilla(
    apartados: Apartado[],
    usuarioId: number,
  ): Promise<Apartado[]> {
    await this.repositorio.guardarApartadosPlantilla(
      apartados as unknown as Prisma.InputJsonValue,
      usuarioId,
    );

    return apartados;
  }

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
