/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Órdenes de servicio
 * Archivo: orden-servicio.repository.ts
 * Responsabilidad: Leer el operativo a emitir y escribir las órdenes.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-08-06
 *
 * INV-23 e INV-25 SE SOSTIENEN EN LA BASE, no en una comprobación previa. El índice
 * `uq_orden_vigente` es único y PARCIAL —solo sobre las filas vigentes—, de modo que:
 *
 *   · no puede haber dos órdenes vigentes para el mismo operativo y funcionario;
 *   · sí puede haber todas las anuladas que hagan falta, que es lo que INV-25 exige
 *     cuando una corrección genera una reemisión.
 *
 * Por eso `anularVigentes` y `crear` ocurren **con el mismo cliente de transacción**:
 * entre marcar la anterior como no vigente y escribir la nueva no puede quedar un hueco
 * en el que otra emisión se cuele.
 *
 * LEE `t_operativo` con la licencia que ya declararon M-11, M-12, M-13 y M-19: una
 * lectura, sin importar el repositorio de otro submódulo. Trae el personal, el conductor
 * y el vehículo porque son de donde salen los cuatro campos del dato aislado.
 */

import { Injectable } from '@nestjs/common';
import type { OrdenServicio, Prisma, RolDepartamental } from '@prisma/client';

import { RepositorioPrisma } from '../../../common/persistencia/repositorio-prisma';
import { PrismaService } from '../../../prisma/prisma.service';

/** Operativo con lo que el dato aislado necesita, y nada más de lo que ya trae. */
export type OperativoParaOrden = Prisma.OperativoGetPayload<{
  include: {
    personal: { include: { funcionario: true } };
    conductor: true;
    vehiculo: true;
    cuadro: true;
  };
}>;

/**
 * Lo que se carga con cada orden: su operativo, la persona y el FORMATO (departamento de su
 * plantilla, 2026-10-27). Una orden de antes de los formatos lleva `departamento: null`.
 */
const INCLUDE_ORDEN = {
  operativo: { include: { cuadro: true, formulario: true } },
  funcionario: true,
  plantilla: { select: { departamento: true } },
  // La firma electrónica (2026-11-10), SIN el PDF: los listados no cargan el archivo.
  firma: { select: { certificado: true, firmadaEn: true, firmadaPor: true } },
} as const satisfies Prisma.OrdenServicioInclude;

/** Orden con la persona a la que se entregó, para la consulta propia. */
export type OrdenConOperativo = Prisma.OrdenServicioGetPayload<{
  include: typeof INCLUDE_ORDEN;
}>;

/** Asignación de una persona con su operativo, zonales e instituciones, para el memorando. */
export type AsignacionParaMemorando = Prisma.AsignacionPersonalGetPayload<{
  include: {
    operativo: {
      include: {
        zonales: { include: { zonal: true } };
        instituciones: { include: { institucion: true } };
        cuadro: true;
        puntoEncuentro: { select: { nombre: true } };
        tipoControl: { select: { nombre: true } };
        tiposControl: { include: { tipo: { select: { nombre: true } } } };
        conductor: { select: { nombreCompleto: true } };
        vehiculo: { select: { placa: true } };
        formulario: { select: { tramitePorIdentificador: true } };
      };
    };
    tramiteInspeccion: true;
  };
}>;

export interface DatosOrden {
  operativoId: number;
  funcionarioId: number;
  codigo: string;
  datoAislado: Prisma.InputJsonValue;
  emitidaPor: number;
  /** Copia del firmante (Director) al emitir. Siempre se guarda (F, 2026-10-02). */
  firmante: Prisma.InputJsonValue;
  /** Editables heredados de la vigente anterior (reemisión conserva los datos). */
  editables?: Prisma.InputJsonValue;
  /** Número heredado de la vigente anterior (la reemisión conserva el número, G). */
  numeroSecuencial?: number | null;
  numeroAnio?: number | null;
  /** Plantilla por Director (2026-10-05): quién la generó y con qué plantilla y versión. */
  directorId: number;
  plantillaId: number;
  plantillaVersion: number;
}

/** Lo que se copia de la orden vigente anterior al reemitir: datos, firmante y número. */
export interface VigenteAnterior {
  editables: Prisma.JsonValue;
  firmante: Prisma.JsonValue;
  numeroSecuencial: number | null;
  numeroAnio: number | null;
}

/**
 * La config del memorando de una jornada (D13, 2026-10-02): NULL = sin configurar. SOLO RESPALDO
 * desde el 2026-10-08: se lee «elaborado por» para las órdenes resueltas con una versión de plantilla
 * anterior a la tabla de control. Ya no se escribe. Las columnas `ocuc_numero_memorando` y `ocuc_nut`
 * permanecen en la tabla, sin uso, para no hacer una migración destructiva.
 */
export interface ConfigCuadroFila {
  elaboradoPor: string | null;
}

/** Un borrador candidato a numerarse (al guardar el formato con que se resuelve). */
export interface BorradorDeCuadro {
  id: number;
  codigo: string;
  /** Plantilla con la que se resuelve ESTE borrador (2026-10-05). */
  directorId: number | null;
  plantillaId: number | null;
  plantillaVersion: number | null;
  firmante: Prisma.JsonValue;
  editables: Prisma.JsonValue;
  numeroSecuencial: number | null;
  numeroAnio: number | null;
  emitidaEn: Date;
  funcionario: {
    nombres: string;
    apellidos: string;
    cargo: string | null;
    direccion: RolDepartamental;
  };
}

/**
 * Un borrador de CUALQUIER jornada, candidato a numerarse al guardar SU formato: lleva además la
 * fecha de su cuadro, para agrupar la config por día.
 */
export interface BorradorGlobal extends BorradorDeCuadro {
  operativo: { cuadro: { fecha: Date } };
}

/** Lo que se lee de una plantilla: su identidad, versión vigente y contenido. */
const SELECCION_PLANTILLA = {
  id: true,
  directorId: true,
  departamento: true,
  version: true,
  apartados: true,
  datosGenerales: true,
  configuracion: true,
} as const;

/** Una plantilla (un formato de departamento, o la base) en su versión vigente. */
export interface PlantillaFila {
  id: number;
  directorId: number | null;
  departamento: RolDepartamental | null;
  version: number;
  apartados: Prisma.JsonValue;
  datosGenerales: Prisma.JsonValue | null;
  /** Armado del documento (2026-11-11); nula = el PDF de antes. */
  configuracion: Prisma.JsonValue | null;
}

/** Una versión del historial de una plantilla (con la que se resuelve una orden). */
export interface VersionPlantillaFila {
  plantillaId: number;
  version: number;
  apartados: Prisma.JsonValue;
  datosGenerales: Prisma.JsonValue | null;
  configuracion: Prisma.JsonValue | null;
}

@Injectable()
export class OrdenServicioRepository extends RepositorioPrisma {
  constructor(prisma: PrismaService) {
    super(prisma);
  }

  // ─────────────────────────── Lectura ───────────────────────────

  async buscarOperativo(id: number): Promise<OperativoParaOrden | null> {
    return this.prisma.operativo.findFirst({
      where: { id, activo: true },
      include: {
        personal: {
          include: { funcionario: true },
          orderBy: [{ esResponsable: 'desc' }, { id: 'asc' }],
        },
        conductor: true,
        vehiculo: true,
        cuadro: true,
      },
    });
  }

  /** Las órdenes vigentes de un operativo, para mostrar lo ya emitido. */
  async listarDeOperativo(operativoId: number): Promise<OrdenConOperativo[]> {
    return this.prisma.ordenServicio.findMany({
      where: { operativoId, vigente: true },
      include: INCLUDE_ORDEN,
      orderBy: { id: 'asc' },
    });
  }

  /**
   * Persiste los datos editables del memorando de una orden (D13, 2026-10-01). Son los campos que
   * la Dirección completa tras emitir (número de memorando, NUT, firmante…); se guardan para
   * reproducir el documento y para saber qué requeridos faltan.
   */
  async guardarEditables(
    codigo: string,
    editables: Prisma.InputJsonValue,
  ): Promise<void> {
    await this.prisma.ordenServicio.update({
      where: { codigo },
      data: { editables },
    });
  }

  /**
   * RN-49. Las órdenes de una persona. `idx_orden_funcionario` es exactamente este orden.
   *
   * Solo las vigentes: una orden anulada por reemisión ya no es lo que se comunicó.
   */
  async listarDeFuncionario(
    funcionarioId: number,
    desde?: Date,
  ): Promise<OrdenConOperativo[]> {
    return this.prisma.ordenServicio.findMany({
      where: {
        funcionarioId,
        vigente: true,
        operativo: desde ? { cuadro: { fecha: { gte: desde } } } : undefined,
      },
      include: INCLUDE_ORDEN,
      orderBy: { emitidaEn: 'desc' },
    });
  }

  // ─────────────────── Formatos de la orden, por departamento ───────────────────
  // Desde el 2026-10-27 hay UN formato por departamento (DMIT · Instrucción, DMIP · Unidad de
  // Operativos, DMIP · Inspecciones), administrado por la Dirección. Cada versión queda en el historial
  // inmutable `t_plantilla_orden_version`, con el que se resuelve cada orden. Las plantillas por
  // Director (2026-10-05) quedan sin uso; la BASE sigue de respaldo de las órdenes sin versión.

  /** El formato de un departamento (su versión vigente), o `null` si no está configurado. */
  async plantillaDeDepartamento(
    departamento: RolDepartamental,
    cliente?: Prisma.TransactionClient,
  ): Promise<PlantillaFila | null> {
    const db = cliente ?? this.prisma;
    // Único por el índice PARCIAL uq_plantilla_departamento (no declarable en Prisma).
    return db.plantillaOrden.findFirst({
      where: { departamento },
      select: SELECCION_PLANTILLA,
    });
  }

  /** Los formatos configurados de una lista de departamentos, en UNA consulta. */
  async plantillasDeDepartamentos(
    departamentos: readonly RolDepartamental[],
  ): Promise<PlantillaFila[]> {
    if (departamentos.length === 0) return [];
    return this.prisma.plantillaOrden.findMany({
      where: { departamento: { in: [...departamentos] } },
      select: SELECCION_PLANTILLA,
    });
  }

  /** La plantilla BASE institucional (solo apartados), o `null` si no existe. */
  async plantillaBase(
    cliente?: Prisma.TransactionClient,
  ): Promise<PlantillaFila | null> {
    const db = cliente ?? this.prisma;
    return db.plantillaOrden.findFirst({
      where: { esBase: true },
      select: SELECCION_PLANTILLA,
    });
  }

  /**
   * Crea el formato de un departamento (versión 1) y lo registra en el historial: el primer «Guardar»
   * de un departamento sin formato. Va en la transacción del llamador; si dos peticiones lo crean a la
   * vez, `uq_plantilla_departamento` rechaza la segunda.
   */
  async crearPlantillaDepartamento(
    datos: {
      departamento: RolDepartamental;
      apartados: Prisma.InputJsonValue;
      datosGenerales: Prisma.InputJsonValue;
      configuracion: Prisma.InputJsonValue;
      usuarioId: number;
    },
    cliente: Prisma.TransactionClient,
  ): Promise<PlantillaFila> {
    const creada = await cliente.plantillaOrden.create({
      data: {
        clave: `departamento-${datos.departamento.toLowerCase()}`,
        departamento: datos.departamento,
        apartados: datos.apartados,
        datosGenerales: datos.datosGenerales,
        configuracion: datos.configuracion,
        version: 1,
        actualizadoPor: datos.usuarioId,
      },
      select: SELECCION_PLANTILLA,
    });
    await cliente.plantillaOrdenVersion.create({
      data: {
        plantillaId: creada.id,
        version: 1,
        apartados: datos.apartados,
        datosGenerales: datos.datosGenerales,
        configuracion: datos.configuracion,
        creadoPor: datos.usuarioId,
      },
    });
    return creada;
  }

  /**
   * Guarda una NUEVA versión de un formato: incrementa `plor_version` (atómico, en
   * la misma sentencia) y deja la versión en el historial. Devuelve la versión resultante.
   */
  async guardarNuevaVersion(
    plantillaId: number,
    apartados: Prisma.InputJsonValue,
    datosGenerales: Prisma.InputJsonValue,
    configuracion: Prisma.InputJsonValue,
    usuarioId: number,
    cliente: Prisma.TransactionClient,
  ): Promise<number> {
    const fila = await cliente.plantillaOrden.update({
      where: { id: plantillaId },
      data: {
        apartados,
        datosGenerales,
        configuracion,
        actualizadoPor: usuarioId,
        version: { increment: 1 },
      },
      select: { version: true },
    });
    await cliente.plantillaOrdenVersion.create({
      data: {
        plantillaId,
        version: fila.version,
        apartados,
        datosGenerales,
        configuracion,
        creadoPor: usuarioId,
      },
    });
    return fila.version;
  }

  /**
   * Las versiones de plantilla pedidas, en UNA consulta (sin N+1): con ellas se resuelve cada orden
   * con la plantilla y versión con las que se generó.
   */
  async versionesDePlantilla(
    pares: { plantillaId: number; version: number }[],
    cliente?: Prisma.TransactionClient,
  ): Promise<VersionPlantillaFila[]> {
    if (pares.length === 0) return [];
    const db = cliente ?? this.prisma;
    return db.plantillaOrdenVersion.findMany({
      where: {
        OR: pares.map((par) => ({
          plantillaId: par.plantillaId,
          version: par.version,
        })),
      },
      select: {
        plantillaId: true,
        version: true,
        apartados: true,
        datosGenerales: true,
        configuracion: true,
      },
    });
  }

  /** Guarda la foto del Apartado Cuarto de una orden al firmarla (2026-11-11). */
  async guardarFotoOperativos(
    ordenId: number,
    foto: Prisma.InputJsonValue,
    cliente: Prisma.TransactionClient,
  ): Promise<void> {
    await cliente.ordenServicio.update({
      where: { id: ordenId },
      data: { operativosFoto: foto },
    });
  }

  /** El nombre de varios usuarios (los directores de una lista de órdenes), en UNA consulta. */
  async nombresDeUsuarios(ids: number[]): Promise<Map<number, string>> {
    if (ids.length === 0) return new Map();
    const filas = await this.prisma.usuario.findMany({
      where: { id: { in: ids } },
      select: { id: true, nombre: true },
    });
    return new Map(filas.map((fila) => [fila.id, fila.nombre]));
  }

  /** Mueve un borrador a la nueva versión de la plantilla de su Director (al guardarla). */
  async actualizarVersionPlantilla(
    ordenId: number,
    plantillaId: number,
    version: number,
    cliente: Prisma.TransactionClient,
  ): Promise<void> {
    await cliente.ordenServicio.update({
      where: { id: ordenId },
      data: { plantillaId, plantillaVersion: version },
    });
  }

  /** El PDF firmado (cifrado) de una orden, o `null` si no está firmada. */
  async pdfFirmado(ordenId: number): Promise<Buffer | null> {
    const fila = await this.prisma.ordenFirma.findUnique({
      where: { ordenId },
      select: { pdfCifrado: true },
    });
    return fila ? Buffer.from(fila.pdfCifrado) : null;
  }

  /** Guarda (o reemplaza) la firma de una orden. */
  async guardarFirma(
    datos: {
      ordenId: number;
      pdfCifrado: Buffer;
      bytes: number;
      certificado: string;
      firmadaPor: number;
      /** El lote del que sale (2026-11-11); `null` si se firma desde el cajón. */
      loteId?: string | null;
    },
    cliente: Prisma.TransactionClient,
  ): Promise<void> {
    const { ordenId, ...resto } = datos;
    const contenido = {
      ...resto,
      pdfCifrado: new Uint8Array(datos.pdfCifrado),
      firmadaEn: new Date(),
    };
    await cliente.ordenFirma.upsert({
      where: { ordenId },
      create: { ordenId, ...contenido },
      update: contenido,
    });
  }

  /** Borra la firma de una orden (se editó): vuelve a «Pendiente de firma». Cuántas borró. */
  async borrarFirma(
    ordenId: number,
    cliente: Prisma.TransactionClient,
  ): Promise<number> {
    const { count } = await cliente.ordenFirma.deleteMany({
      where: { ordenId },
    });
    return count;
  }

  async buscarPorCodigo(codigo: string): Promise<OrdenConOperativo | null> {
    return this.prisma.ordenServicio.findUnique({
      where: { codigo },
      include: INCLUDE_ORDEN,
    });
  }

  /** Varias órdenes por su id (las de un lote de firma), en UNA consulta. */
  async buscarPorIds(ids: number[]): Promise<OrdenConOperativo[]> {
    if (ids.length === 0) return [];
    return this.prisma.ordenServicio.findMany({
      where: { id: { in: ids } },
      include: INCLUDE_ORDEN,
    });
  }

  /**
   * Las órdenes vigentes, numeradas y sin firmar de una jornada (firma en lote, 2026-11-11), por
   * operativo y número. Quién puede firmarlas lo decide el servicio.
   */
  /**
   * Para el modal «Firmar órdenes» (2026-11-23): horario, conductor, placa y el turno de cada persona
   * de esos operativos, en UNA consulta.
   */
  async datosParaFirma(operativoIds: readonly number[]): Promise<
    Map<
      number,
      {
        horaInicio: string;
        horaFin: string;
        conductor: string | null;
        placa: string | null;
        turnos: Map<
          number,
          { horaInicio: string | null; horaFin: string | null }
        >;
      }
    >
  > {
    if (operativoIds.length === 0) return new Map();
    const filas = await this.prisma.operativo.findMany({
      where: { id: { in: [...new Set(operativoIds)] } },
      select: {
        id: true,
        horaInicio: true,
        horaFin: true,
        conductor: { select: { nombreCompleto: true } },
        vehiculo: { select: { placa: true } },
        personal: {
          select: { funcionarioId: true, horaInicio: true, horaFin: true },
        },
      },
    });
    return new Map(
      filas.map((fila) => [
        fila.id,
        {
          horaInicio: fila.horaInicio,
          horaFin: fila.horaFin,
          conductor: fila.conductor?.nombreCompleto ?? null,
          placa: fila.vehiculo?.placa ?? null,
          turnos: new Map(
            fila.personal.map((p) => [
              p.funcionarioId,
              { horaInicio: p.horaInicio, horaFin: p.horaFin },
            ]),
          ),
        },
      ]),
    );
  }

  async vigentesSinFirmaEnFecha(fecha: Date): Promise<OrdenConOperativo[]> {
    return this.prisma.ordenServicio.findMany({
      where: {
        vigente: true,
        numeroSecuencial: { not: null },
        firma: { is: null },
        operativo: { activo: true, cuadro: { fecha } },
      },
      include: INCLUDE_ORDEN,
      orderBy: [
        { operativo: { identificador: 'asc' } },
        { numeroSecuencial: 'asc' },
      ],
    });
  }

  /**
   * Los operativos de UNA persona en una fecha, para el memorando (apartado cuarto).
   *
   * Se parte de `AsignacionPersonal` (el índice `idx_asignacion_funcionario` es este orden)
   * porque el horario que interesa es el de la persona, no el del operativo. Solo la
   * jornada de ESA fecha y operativos activos: es el mismo aislamiento por persona que rige
   * la orden, solo que enumerado.
   */
  async operativosDeFuncionarioEnFecha(
    funcionarioId: number,
    fecha: Date,
    cliente?: Prisma.TransactionClient,
  ): Promise<AsignacionParaMemorando[]> {
    return (cliente ?? this.prisma).asignacionPersonal.findMany({
      where: {
        funcionarioId,
        operativo: { activo: true, cuadro: { fecha } },
      },
      include: {
        operativo: {
          include: {
            zonales: { include: { zonal: true } },
            instituciones: { include: { institucion: true } },
            cuadro: true,
            // Columnas del Apartado Cuarto (2026-11-11): control, punto, conductor y placa.
            puntoEncuentro: { select: { nombre: true } },
            tipoControl: { select: { nombre: true } },
            tiposControl: { include: { tipo: { select: { nombre: true } } } },
            conductor: { select: { nombreCompleto: true } },
            vehiculo: { select: { placa: true } },
            // Trámite por identificador (2026-12-10): MEMORANDO U OFICIO y MOTIVO.
            formulario: { select: { tramitePorIdentificador: true } },
          },
        },
        // Trámite de Inspección copiado a la persona en cada operativo (2026-10-07).
        tramiteInspeccion: true,
      },
      orderBy: { operativo: { identificador: 'asc' } },
    });
  }

  /**
   * Cuántas emisiones lleva esa persona en ese operativo, vigentes o no.
   *
   * Se cuenta **con el cliente de la transacción**: el número forma parte del código
   * único, y contar desde fuera vería un estado anterior al de la emisión en curso.
   */
  async contarEmisiones(
    operativoId: number,
    funcionarioId: number,
    cliente: Prisma.TransactionClient,
  ): Promise<number> {
    return cliente.ordenServicio.count({
      where: { operativoId, funcionarioId },
    });
  }

  /** El funcionario al que corresponde una cuenta de acceso. M-20. */
  /**
   * La ficha mínima del funcionario EN SESIÓN para sugerir el firmante de la plantilla (2026-10-05):
   * solo nombre, cargo y dirección. Una sola lectura; `null` si la ficha no existe.
   */
  async fichaFirmante(funcionarioId: number): Promise<{
    nombres: string;
    apellidos: string;
    cargo: string | null;
    direccion: RolDepartamental;
  } | null> {
    return this.prisma.funcionario.findUnique({
      where: { id: funcionarioId },
      select: { nombres: true, apellidos: true, cargo: true, direccion: true },
    });
  }

  async funcionarioDeUsuario(usuarioId: number): Promise<number | null> {
    const usuario = await this.prisma.usuario.findUnique({
      where: { id: usuarioId },
      select: { funcionarioId: true },
    });

    return usuario?.funcionarioId ?? null;
  }

  // ─────────────────────────── Escritura ───────────────────────────

  /**
   * INV-25. Deja sin vigencia lo emitido antes para esa persona en ese operativo.
   *
   * **No borra nada.** La orden anterior sigue en la tabla como evidencia de lo que se
   * comunicó: es la diferencia entre corregir y hacer desaparecer.
   */
  async anularVigentes(
    operativoId: number,
    funcionarioId: number,
    cliente: Prisma.TransactionClient,
  ): Promise<number> {
    const anuladas = await cliente.ordenServicio.updateMany({
      where: { operativoId, funcionarioId, vigente: true },
      data: { vigente: false },
    });

    return anuladas.count;
  }

  /** La orden vigente actual (si la hay) para copiar sus datos/firmante/número al reemitir. */
  async vigenteAnterior(
    operativoId: number,
    funcionarioId: number,
    cliente: Prisma.TransactionClient,
  ): Promise<VigenteAnterior | null> {
    return cliente.ordenServicio.findFirst({
      where: { operativoId, funcionarioId, vigente: true },
      select: {
        editables: true,
        firmante: true,
        numeroSecuencial: true,
        numeroAnio: true,
      },
    });
  }

  async crear(
    datos: DatosOrden,
    cliente: Prisma.TransactionClient,
  ): Promise<OrdenServicio> {
    return cliente.ordenServicio.create({ data: datos });
  }

  /**
   * SECUENCIAL ANUAL ATÓMICO (G, 2026-10-02). Incrementa el contador del año y devuelve el nuevo
   * número en UNA sentencia: el `ON CONFLICT DO UPDATE` toma el bloqueo de la fila, así que dos
   * emisiones simultáneas obtienen números distintos sin colisión. Año nuevo sin fila → arranca en 1.
   * Parametrizado (tagged template de `$queryRaw`); nunca `$queryRawUnsafe`.
   */
  async siguienteSecuencial(
    anio: number,
    cliente: Prisma.TransactionClient,
  ): Promise<number> {
    const filas = await cliente.$queryRaw<{ seor_ultimo_secuencial: number }[]>`
      INSERT INTO "t_secuencia_orden" ("seor_anio", "seor_ultimo_secuencial")
      VALUES (${anio}, 1)
      ON CONFLICT ("seor_anio") DO UPDATE
        SET "seor_ultimo_secuencial" = "t_secuencia_orden"."seor_ultimo_secuencial" + 1
      RETURNING "seor_ultimo_secuencial"
    `;
    return filas[0].seor_ultimo_secuencial;
  }

  /** Fija el número AMC-OS en la orden (al quedar Vigente). */
  async asignarNumero(
    ordenId: number,
    anio: number,
    secuencial: number,
    cliente: Prisma.TransactionClient,
  ): Promise<void> {
    await cliente.ordenServicio.update({
      where: { id: ordenId },
      data: { numeroAnio: anio, numeroSecuencial: secuencial },
    });
  }

  /**
   * La orden por código con lo necesario para completar sus editables y decidir si numera, dentro de
   * una transacción. Trae el funcionario, la fecha de la jornada y el número para construir la fuente
   * de tokens (D12) con la que se calculan los faltantes al guardar.
   */
  async paraCompletar(
    codigo: string,
    cliente: Prisma.TransactionClient,
  ): Promise<{
    id: number;
    vigente: boolean;
    firmante: Prisma.JsonValue;
    directorId: number | null;
    plantillaId: number | null;
    plantillaVersion: number | null;
    numeroSecuencial: number | null;
    numeroAnio: number | null;
    emitidaEn: Date;
    funcionario: {
      nombres: string;
      apellidos: string;
      cargo: string | null;
      direccion: RolDepartamental;
    };
    operativo: { cuadro: { fecha: Date } };
  } | null> {
    return cliente.ordenServicio.findUnique({
      where: { codigo },
      select: {
        id: true,
        vigente: true,
        firmante: true,
        directorId: true,
        plantillaId: true,
        plantillaVersion: true,
        numeroSecuencial: true,
        numeroAnio: true,
        emitidaEn: true,
        funcionario: {
          select: {
            nombres: true,
            apellidos: true,
            cargo: true,
            direccion: true,
          },
        },
        operativo: { select: { cuadro: { select: { fecha: true } } } },
      },
    });
  }

  // ──────────── Config del memorando por cuadro (D13): solo lectura de respaldo ────────────

  /**
   * El «elaborado por» de una jornada (respaldo de las versiones de plantilla anteriores), o `null` si
   * aún no se ha configurado. Acepta el cliente de transacción para leerse dentro del completado.
   */
  async obtenerConfigCuadro(
    fecha: Date,
    cliente?: Prisma.TransactionClient,
  ): Promise<ConfigCuadroFila | null> {
    const db = cliente ?? this.prisma;
    return db.ordenConfigCuadro.findUnique({
      where: { fecha },
      select: { elaboradoPor: true },
    });
  }

  /**
   * Los borradores VIGENTES sin número de UN formato (de cualquier jornada y de cualquier Director),
   * para regenerarlos al guardarlo: el formato es del departamento, no de quien emitió (2026-10-27).
   * Lleva la fecha del cuadro para leer el respaldo de «elaborado por» de cada jornada por separado.
   */
  async borradoresDePlantilla(
    plantillaId: number,
    cliente: Prisma.TransactionClient,
  ): Promise<BorradorGlobal[]> {
    return cliente.ordenServicio.findMany({
      where: { vigente: true, numeroSecuencial: null, plantillaId },
      select: {
        id: true,
        codigo: true,
        firmante: true,
        directorId: true,
        plantillaId: true,
        plantillaVersion: true,
        editables: true,
        numeroSecuencial: true,
        numeroAnio: true,
        emitidaEn: true,
        funcionario: {
          select: {
            nombres: true,
            apellidos: true,
            cargo: true,
            direccion: true,
          },
        },
        operativo: { select: { cuadro: { select: { fecha: true } } } },
      },
      orderBy: { id: 'asc' },
    });
  }

  /** Persiste los editables dentro de una transacción (para el flujo de completar). */
  async actualizarEditables(
    codigo: string,
    editables: Prisma.InputJsonValue,
    cliente: Prisma.TransactionClient,
  ): Promise<void> {
    await cliente.ordenServicio.update({
      where: { codigo },
      data: { editables },
    });
  }

  /**
   * Re-sella la copia del firmante de una orden (cargo/dependencia) al completar el perfil del
   * Director. Solo se usa sobre borradores con el firmante INCOMPLETO: completa un dato que faltaba,
   * no reescribe una firma ya válida (F20).
   */
  async actualizarFirmante(
    ordenId: number,
    firmante: Prisma.InputJsonValue,
    cliente: Prisma.TransactionClient,
  ): Promise<void> {
    await cliente.ordenServicio.update({
      where: { id: ordenId },
      data: { firmante },
    });
  }
}
