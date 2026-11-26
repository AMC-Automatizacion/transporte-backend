/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Formularios y catálogos
 * Archivo: formularios.repository.ts
 * Responsabilidad: Leer la definición completa de los nueve formularios.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-08-05
 *
 * NO DUPLICA a `common/auth/infrastructure/formulario-autorizacion.repository.ts`.
 * Aquel lee cinco columnas —las que deciden la propiedad departamental— y existe para
 * que la cadena de autorización no dependa de un submódulo de negocio. Este lee la
 * definición completa: colores, política de vehículo, áreas admitidas y delimitación
 * de catálogos. Son dos lecturas distintas de la misma tabla, con dueños distintos.
 *
 * SIN ÍNDICES NUEVOS, y es una decisión, no un olvido. `t_formulario` tiene nueve
 * filas: `idx_formulario_orden` e `idx_formulario_rol_dueno` ya existen y el filtro
 * por `form_rol_compartido` recorre la tabla entera en menos tiempo del que costaría
 * consultar un índice. Ver M07_FORMULARIOS_CATALOGOS.md §3.
 */

import { Injectable } from '@nestjs/common';
import {
  AccesoFormulario,
  EstadoCuadro,
  type CriterioTipoDefecto,
  type ModoIdOperativo,
  type AreaPersonal,
  type FormularioPrefijo,
  type PoliticaVehiculo,
  type TipoTransporte,
  type Prisma,
  type RolDepartamental,
} from '@prisma/client';

import { PrismaService } from '../../../prisma/prisma.service';

/** Formulario con las áreas de personal que admite. */
export type FormularioConAreas = Prisma.FormularioGetPayload<{
  include: { areas: true; roles: true };
}>;

/**
 * La configuración del Id Operativo (2026-11-18): tipos elegibles y regla del tipo por defecto con
 * sus instituciones. Se incluye en la misma consulta del formulario, sin una por fila.
 */
const INCLUIR_CONFIGURACION_ID = {
  tiposOperativo: true,
  reglaTipo: { include: { instituciones: true } },
} as const satisfies Prisma.FormularioInclude;

/** Formulario con áreas y prefijos: lo que la pantalla de administración necesita para editar. */
export type FormularioCompleto = Prisma.FormularioGetPayload<{
  include: {
    areas: true;
    prefijos: true;
    tiposOperativo: true;
    reglaTipo: { include: { instituciones: true } };
  };
}>;

/** Lo que el Id Operativo necesita del formulario (2026-11-18). */
export type FormularioConConfiguracionId = Prisma.FormularioGetPayload<{
  select: {
    modoIdOperativo: true;
    tiposOperativo: true;
    reglaTipo: { include: { instituciones: true } };
  };
}>;

/** Los datos de una configuración del Id ya validada, listos para escribir. */
export interface DatosConfiguracionId {
  modo: ModoIdOperativo;
  tipos: { codigo: string; nombre: string; orden: number; activo: boolean }[];
  regla: {
    criterio: CriterioTipoDefecto;
    institucionIds: number[];
    tipoSiCumple: string;
    tipoEnOtroCaso: string;
  } | null;
}

/** Una asignación que impide retirar un área: dice a quién y en qué operativo. */
export interface AsignacionQueEstorba {
  identificador: string;
  area: AreaPersonal;
  persona: string;
}

/** Las columnas escalares de un formulario nuevo (el rol y el prefijo van aparte; nace sin áreas). */
export interface DatosNuevoFormulario {
  numero: number;
  codigo: string;
  nombre: string;
  colorFondo: string;
  colorAcento: string;
  colorNombre: string;
  rolDueno: RolDepartamental;
  politicaVehiculo: PoliticaVehiculo;
  tipoTransporteDefecto: TipoTransporte;
  transportesPermitidos: TipoTransporte[];
  nombreCorto: string | null;
  condicionanteNoct: boolean;
  esPatrulla: boolean;
  capturaLibrePunto: boolean;
  capturaLibreTipo: boolean;
  puntoManual: boolean;
  filtraPersonalPorRol: boolean;
  tipoControlMultiple: boolean;
  variosPorPersona: boolean;
  cantidadPorPersona: boolean;
  maxPersonas: number | null;
  elegirUnaArea: boolean;
  cantidadPorZona: boolean;
  orden: number;
}

@Injectable()
export class FormulariosRepository {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Todos los formularios vigentes, en el orden de presentación del cuadro.
   *
   * Los dados de baja no se devuelven nunca: `FormularioRolGuard` tampoco los admite,
   * y ofrecer en la interfaz un formulario que la guarda rechazará al guardar es una
   * contradicción que el funcionario paga.
   */
  async listarActivos(): Promise<FormularioConAreas[]> {
    return this.prisma.formulario.findMany({
      where: { activo: true },
      include: { areas: true, roles: true },
      orderBy: { orden: 'asc' },
    });
  }

  async buscarPorCodigo(codigo: string): Promise<FormularioConAreas | null> {
    return this.prisma.formulario.findFirst({
      where: { codigo, activo: true },
      include: { areas: true, roles: true },
    });
  }

  /**
   * Prefijos de identificador del formulario. Agregado en M-14.
   *
   * `uq_formulario_prefijo_area` admite un prefijo por área, más uno sin área. El
   * predeterminado va primero para que quien elige no tenga que ordenarlos.
   */
  async prefijosDe(formularioId: number): Promise<FormularioPrefijo[]> {
    return this.prisma.formularioPrefijo.findMany({
      where: { formularioId },
      orderBy: [{ esPredeterminado: 'desc' }, { id: 'asc' }],
    });
  }

  /** Comprueba qué identificadores de la lista existen. Para validar la delimitación. */
  async filtrarExistentes(formularioIds: number[]): Promise<number[]> {
    if (formularioIds.length === 0) return [];

    const filas = await this.prisma.formulario.findMany({
      where: { id: { in: formularioIds } },
      select: { id: true },
    });
    return filas.map((fila) => fila.id);
  }

  // ──────────────────── Escritura de áreas admitidas ────────────────────

  /**
   * Quién quedaría descolgado si se retiran esas áreas del formulario.
   *
   * ═══════════════════════════════════════════════════════════════════════════════
   * SE MIRA LA JORNADA VIVA, NO EL HISTÓRICO. Un cuadro `CERRADO` ya se firmó y se
   * distribuyó: sus asignaciones son constancia de lo que ocurrió, y retirar un área hoy
   * no puede cambiar lo que pasó ayer. Lo que sí importa es la jornada que todavía se
   * está armando, porque ahí la asignación seguiría en pie mientras la regla que la
   * admitió deja de existir.
   * ═══════════════════════════════════════════════════════════════════════════════
   *
   * Devuelve las asignaciones, no un booleano: el rechazo tiene que **nombrar** los
   * operativos afectados, que es lo que permite ir a arreglarlos.
   */
  async asignacionesEnAreas(
    formularioId: number,
    areas: AreaPersonal[],
  ): Promise<AsignacionQueEstorba[]> {
    if (areas.length === 0) return [];

    const filas = await this.prisma.asignacionPersonal.findMany({
      where: {
        funcionario: { area: { in: areas } },
        operativo: {
          formularioId,
          activo: true,
          cuadro: { estado: { not: EstadoCuadro.CERRADO } },
        },
      },
      select: {
        operativo: { select: { identificador: true } },
        funcionario: {
          select: { apellidos: true, nombres: true, area: true },
        },
      },
      orderBy: { id: 'asc' },
    });

    return filas.map((fila) => ({
      identificador: fila.operativo.identificador,
      area: fila.funcionario.area,
      persona: `${fila.funcionario.apellidos} ${fila.funcionario.nombres}`,
    }));
  }

  /**
   * Deja el formulario con exactamente esas áreas.
   *
   * ═══════════════════════════════════════════════════════════════════════════════
   * SE IGUALA EL CONJUNTO, NO SE OPERA FILA A FILA. Y `farea_es_compartida` SE CONSERVA.
   *
   * Borrar todas y volver a crearlas sería más corto y perdería la marca de compartida,
   * que es de donde un rol con acceso `APORTA` saca su personal (PER-06). En REACN eso
   * dejaría al DMIT sin poder asignar a nadie, con el mensaje «participa con personal de:
   * ninguna área», y el cambio parecería aplicado.
   *
   * Por eso se calcula la diferencia: se borran las que sobran y se crean las que
   * faltan. Las que siguen no se tocan, y conservan su marca.
   * ═══════════════════════════════════════════════════════════════════════════════
   */
  async igualarAreas(
    formularioId: number,
    areas: AreaPersonal[],
    cliente: Prisma.TransactionClient,
  ): Promise<void> {
    await cliente.formularioArea.deleteMany({
      where: { formularioId, area: { notIn: areas } },
    });

    await cliente.formularioArea.createMany({
      data: areas.map((area) => ({ formularioId, area })),
      skipDuplicates: true,
    });
  }

  // ──────────────── Alta y edición del formulario por pantalla (2026-09-29) ────────────────

  /**
   * Todos los formularios, INCLUIDOS los dados de baja, para la pantalla de administración.
   * A diferencia de `listarActivos`, aquí sí se ven los inactivos: la pantalla los muestra
   * apagados y con la acción de reactivar.
   */
  async listarTodos(): Promise<FormularioCompleto[]> {
    return this.prisma.formulario.findMany({
      include: { areas: true, prefijos: true, ...INCLUIR_CONFIGURACION_ID },
      orderBy: { orden: 'asc' },
    });
  }

  /** Números y códigos ya usados (activos o no): la unicidad es sobre toda la tabla. */
  async numerosYCodigosUsados(): Promise<{ numero: number; codigo: string }[]> {
    return this.prisma.formulario.findMany({
      select: { numero: true, codigo: true },
    });
  }

  /** El formulario por su código SIN filtrar por activo: para editar uno dado de baja. */
  async buscarPorCodigoIncluidosInactivos(
    codigo: string,
  ): Promise<FormularioCompleto | null> {
    return this.prisma.formulario.findFirst({
      where: { codigo },
      include: { areas: true, prefijos: true, ...INCLUIR_CONFIGURACION_ID },
    });
  }

  async crearFormulario(
    datos: DatosNuevoFormulario,
    cliente: Prisma.TransactionClient,
  ): Promise<FormularioConAreas> {
    return cliente.formulario.create({
      data: datos,
      include: { areas: true, roles: true },
    });
  }

  async actualizarFormulario(
    id: number,
    cambios: Prisma.FormularioUncheckedUpdateInput,
    cliente: Prisma.TransactionClient,
  ): Promise<void> {
    await cliente.formulario.update({ where: { id }, data: cambios });
  }

  /**
   * Deja al `rolNuevo` como ÚNICO rol con acceso ESCRITURA (el dueño). CONSERVA las filas
   * `APORTA` (los departamentos invitados, p. ej. la ECU): solo mueve la de ESCRITURA, para
   * que `reglas-formulario.ts`/`FormularioRolGuard` sigan viendo un único dueño.
   */
  async sincronizarRolDueno(
    formularioId: number,
    rolNuevo: RolDepartamental,
    cliente: Prisma.TransactionClient,
  ): Promise<void> {
    await cliente.formularioRol.deleteMany({
      where: { formularioId, acceso: AccesoFormulario.ESCRITURA },
    });
    await cliente.formularioRol.create({
      data: { formularioId, rol: rolNuevo, acceso: AccesoFormulario.ESCRITURA },
    });
  }

  /** El prefijo general de un formulario recién creado: sin área, ordinario y predeterminado. */
  async crearPrefijoGeneral(
    formularioId: number,
    prefijo: string,
    cliente: Prisma.TransactionClient,
  ): Promise<void> {
    await cliente.formularioPrefijo.create({
      data: {
        formularioId,
        prefijo,
        esPredeterminado: true,
        esAdicional: false,
      },
    });
  }

  /**
   * Cambia el texto de UNA fila de prefijo, por su id. Antes se buscaba «la» fila sin área con
   * `findFirst`, y en un formulario con varias (el 7) podía tocar la que no era; la elige
   * `prefijoGeneral` en la política (2026-10-13).
   */
  async actualizarPrefijo(
    id: number,
    prefijo: string,
    cliente: Prisma.TransactionClient,
  ): Promise<void> {
    await cliente.formularioPrefijo.update({
      where: { id },
      data: { prefijo },
    });
  }

  /**
   * Todos los prefijos de todos los formularios, activos o no: la unicidad es entre formularios.
   * Desde el 2026-11-18 suma los códigos de los tipos elegibles, que también son prefijos.
   */
  async prefijosEnUso(): Promise<{ formularioId: number; prefijo: string }[]> {
    const [prefijos, tipos] = await Promise.all([
      this.prisma.formularioPrefijo.findMany({
        select: { formularioId: true, prefijo: true },
      }),
      this.prisma.formularioTipoOperativo.findMany({
        select: { formularioId: true, codigo: true },
      }),
    ]);
    return [
      ...prefijos,
      ...tipos.map((tipo) => ({
        formularioId: tipo.formularioId,
        prefijo: tipo.codigo,
      })),
    ];
  }

  /** La configuración del Id Operativo de un formulario (2026-11-18). */
  async configuracionIdDe(
    formularioId: number,
  ): Promise<FormularioConConfiguracionId | null> {
    return this.prisma.formulario.findUnique({
      where: { id: formularioId },
      select: {
        modoIdOperativo: true,
        tiposOperativo: true,
        reglaTipo: { include: { instituciones: true } },
      },
    });
  }

  /** Ids de las instituciones del catálogo del formulario, activas o no. */
  async institucionesDe(formularioId: number): Promise<number[]> {
    const filas = await this.prisma.institucion.findMany({
      where: { formularioId },
      select: { id: true },
    });
    return filas.map((fila) => fila.id);
  }

  /** Códigos de tipo que ya llevan operativos del formulario: no se pueden quitar de la lista. */
  async codigosDeTipoEnUso(formularioId: number): Promise<string[]> {
    const filas = await this.prisma.operativo.findMany({
      where: { formularioId, tipoCodigo: { not: null } },
      select: { tipoCodigo: true },
      distinct: ['tipoCodigo'],
    });
    return filas.flatMap((fila) => (fila.tipoCodigo ? [fila.tipoCodigo] : []));
  }

  /**
   * Escribe la configuración del Id (2026-11-18) dentro de la transacción del servicio: el modo,
   * los tipos (los que ya no vienen se borran; el servicio ya comprobó que no estén en uso) y la
   * regla, que se reemplaza entera.
   */
  async guardarConfiguracionId(
    formularioId: number,
    datos: DatosConfiguracionId,
    cliente: Prisma.TransactionClient,
  ): Promise<void> {
    await cliente.formulario.update({
      where: { id: formularioId },
      data: { modoIdOperativo: datos.modo },
    });
    await cliente.formularioTipoOperativo.deleteMany({
      where: {
        formularioId,
        codigo: { notIn: datos.tipos.map((tipo) => tipo.codigo) },
      },
    });
    for (const tipo of datos.tipos) {
      await cliente.formularioTipoOperativo.upsert({
        where: {
          formularioId_codigo: { formularioId, codigo: tipo.codigo },
        },
        create: { formularioId, ...tipo },
        update: { nombre: tipo.nombre, orden: tipo.orden, activo: tipo.activo },
      });
    }
    await cliente.formularioReglaTipo.deleteMany({ where: { formularioId } });
    if (datos.regla) {
      await cliente.formularioReglaTipo.create({
        data: {
          formularioId,
          criterio: datos.regla.criterio,
          tipoSiCumple: datos.regla.tipoSiCumple,
          tipoEnOtroCaso: datos.regla.tipoEnOtroCaso,
          instituciones: {
            create: datos.regla.institucionIds.map((institucionId) => ({
              institucionId,
            })),
          },
        },
      });
    }
  }

  /** Cuántos operativos referencian el formulario. Para el aviso de la baja. */
  async contarOperativos(formularioId: number): Promise<number> {
    return this.prisma.operativo.count({ where: { formularioId } });
  }

  /** Una transacción propia, para que el servicio escriba y audite en el mismo hueco. */
  async ejecutarEnTransaccion<T>(
    operacion: (cliente: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    return this.prisma.$transaction(operacion);
  }
}
