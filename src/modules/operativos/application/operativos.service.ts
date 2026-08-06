/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Operativos
 * Archivo: operativos.service.ts
 * Responsabilidad: Registrar, editar, retirar y consultar operativos del cuadro.
 * Desarrollador: Steven Matute
 * Fecha: 2026-08-06
 *
 * ES EL NÚCLEO DEL SISTEMA. Todo lo anterior existe para que esta operación sea posible
 * y todo lo posterior parte de lo que aquí se guarda.
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 * EL ORDEN DE LAS COMPROBACIONES NO ES ARBITRARIO. Sigue §11.1 de la guía:
 *
 *   Identidad → Rol → Formulario → Ventana → DTO → Coherencia → Persistencia
 *      401       403     403        423      400      400/409      409
 *
 * Las cuatro primeras las resuelven las guardas antes de llegar aquí. Este servicio
 * empieza por la jornada —¿existe el cuadro y admite escritura?— porque es lo que
 * invalida todo lo demás: validar catálogos de un cuadro cerrado es trabajo perdido y,
 * peor, un mensaje que habla del punto de encuentro cuando el problema es otro.
 * ═══════════════════════════════════════════════════════════════════════════════
 *
 * EL SECUENCIAL SE OBTIENE DENTRO DE LA TRANSACCIÓN Y SE REINTENTA (RN-12, VAL-32).
 * Contar y crear ocurren con el mismo cliente; si aun así dos peticiones coinciden, la
 * restricción única rechaza a una y **se reintenta hasta tres veces**. El funcionario no
 * ve nada: es el caso 5 del plan.
 *
 * NO CONTIENE REGLAS DE DESCANSO. Viven en `talento-operativo` y llegan en M-15, con la
 * asignación de personal. Si alguna aparece aquí, es un defecto (regla 1 de CLAUDE.md).
 */

import { Injectable } from '@nestjs/common';
import {
  AccionAuditoria,
  Prisma,
  RolDepartamental,
  type Operativo,
} from '@prisma/client';

import { AuditoriaService } from '../../../common/auditoria/auditoria.service';
import { CODIGOS_ERROR } from '../../../common/errors/codigos-error';
import {
  AutorizacionError,
  ConflictoConcurrenciaError,
  RecursoNoEncontradoError,
  ValidacionError,
} from '../../../common/errors/errores-dominio';
import { LoggerService } from '../../../common/logger/logger.service';
import {
  CatalogosService,
  type CatalogosDeFormulario,
} from '../../configuracion/application/catalogos.service';
import { FormulariosService } from '../../configuracion/application/formularios.service';
import { ParametroPoliticaService } from '../../configuracion/application/parametro-politica.service';
import { CuadroDiarioService } from '../../cuadro-diario/application/cuadro-diario.service';
import { ClasificacionControl } from '../domain/clasificacion-control';
import { RangoHorario } from '../domain/rango-horario';
import { UbicacionOperativa } from '../domain/ubicacion-operativa';
import {
  OperativosRepository,
  type CambiosOperativo,
  type FiltroOperativos,
  type OperativoCompleto,
} from '../infrastructure/operativos.repository';
import { GeneradorIdentificadorService } from './generador-identificador.service';

/** Quién realiza la operación. Lo resuelve `IdentidadGuard`, nunca el cuerpo. */
export interface Autor {
  usuarioId: number;
  rol: RolDepartamental;
}

/** Datos de registro, ya validados por el DTO. */
export interface DatosRegistro {
  cuadroFecha: Date;
  formularioCodigo: string;
  horaInicio: string;
  horaFin: string;
  zonalesIds: number[];
  puntoEncuentroId?: number;
  puntoLibre?: string;
  tipoControlId?: number;
  tipoLibre?: string;
  institucionesIds: number[];
  observaciones?: string;
}

/** Datos de edición. Lo que no viene, no cambia. */
export interface DatosEdicion {
  version: number;
  horaInicio?: string;
  horaFin?: string;
  zonalesIds?: number[];
  puntoEncuentroId?: number;
  puntoLibre?: string;
  tipoControlId?: number;
  tipoLibre?: string;
  institucionesIds?: number[];
  observaciones?: string;
}

export interface CriteriosConsulta {
  fecha?: Date;
  formularioCodigo?: string;
  pagina: number;
  tamanio: number;
}

/** Roles que ven la jornada completa. Los demás ven lo suyo (PER-02). */
const VEN_TODO: RolDepartamental[] = [
  RolDepartamental.DIRECTOR,
  RolDepartamental.DAF,
];

const INTENTOS_SECUENCIAL = 3;

@Injectable()
export class OperativosService {
  constructor(
    private readonly repositorio: OperativosRepository,
    private readonly cuadros: CuadroDiarioService,
    private readonly formularios: FormulariosService,
    private readonly catalogos: CatalogosService,
    private readonly parametros: ParametroPoliticaService,
    private readonly generador: GeneradorIdentificadorService,
    private readonly auditoria: AuditoriaService,
    private readonly logger: LoggerService,
  ) {}

  // ─────────────────────────── Consulta ───────────────────────────

  async consultar(
    criterios: CriteriosConsulta,
    autor: Autor,
  ): Promise<{ datos: OperativoCompleto[]; total: number }> {
    const filtro: FiltroOperativos = {
      fecha: criterios.fecha,
      formularioCodigo: criterios.formularioCodigo,
      visiblesPara: VEN_TODO.includes(autor.rol) ? null : autor.rol,
      pagina: criterios.pagina,
      tamanio: criterios.tamanio,
    };

    return this.repositorio.listar(filtro);
  }

  /**
   * Un operativo concreto, si el rol puede verlo.
   *
   * La propiedad se comprueba aquí y no en `FormularioRolGuard`: la ruta lleva el
   * identificador del operativo, no el código del formulario, y la guarda solo sabe leer
   * un código de la petición. Ver `exigirPropiedad`.
   */
  async obtener(id: number, autor: Autor): Promise<OperativoCompleto> {
    const operativo = await this.exigirOperativo(id);

    if (!VEN_TODO.includes(autor.rol) && !leCorresponde(operativo, autor.rol)) {
      throw new AutorizacionError(
        CODIGOS_ERROR.FORMULARIO_NO_AUTORIZADO,
        `El operativo ${operativo.identificador} pertenece al formulario ${operativo.formulario.nombre}, que no corresponde a su departamento.`,
        { operativoId: id, rol: autor.rol },
      );
    }

    return operativo;
  }

  // ─────────────────────────── Registro ───────────────────────────

  /**
   * RN-09 a RN-20. Registra un operativo en la jornada.
   *
   * Escribe operativo, zonales, instituciones y auditoría **en una sola transacción**:
   * es el caso 13 del plan. Un fallo a mitad no deja un operativo sin zonales ni una
   * traza sin operativo.
   */
  async registrar(
    datos: DatosRegistro,
    autor: Autor,
  ): Promise<OperativoCompleto> {
    const cuadro = await this.cuadros.exigirEscritura(datos.cuadroFecha);
    const formulario = await this.formularios.obtenerDefinicion(
      datos.formularioCodigo,
    );

    // PER-01 y PER-06. `FormularioRolGuard` deja pasar al rol COMPARTIDO, porque para
    // la guarda compartir es una forma de acceso. Registrar, en cambio, es del dueño:
    // el DMIT tiene cupo de UNA PERSONA en el formulario 6, no la potestad de crear
    // operativos en él. El cupo se aplica en M-15, sobre un operativo que ya existe.
    if (formulario.rolDueno !== autor.rol) {
      throw new AutorizacionError(
        CODIGOS_ERROR.FORMULARIO_NO_AUTORIZADO,
        `El formulario ${formulario.nombre} no es de su departamento: usted participa en él con cupo de personal, pero no registra sus operativos.`,
        { formularioCodigo: formulario.codigo, rol: autor.rol },
      );
    }

    const rango = RangoHorario.de(datos.horaInicio, datos.horaFin);
    const ubicacion = UbicacionOperativa.de({
      zonalIds: datos.zonalesIds,
      puntoId: datos.puntoEncuentroId,
      puntoLibre: datos.puntoLibre,
    });

    const catalogos = await this.catalogos.obtenerCatalogos(formulario.codigo);
    const clasificacion = ClasificacionControl.de({
      tipoId: datos.tipoControlId,
      tipoLibre: datos.tipoLibre,
      permiteCapturaLibre: catalogos.permiteCapturaLibre,
    });

    this.exigirCatalogosDelFormulario(
      catalogos,
      formulario.nombre,
      ubicacion,
      clasificacion,
      datos.institucionesIds,
    );

    const esNocturno = rango.esNocturno(await this.franjaNocturna());
    const institucionIds = [...new Set(datos.institucionesIds)];

    const operativo = await this.registrarConSecuencial(
      {
        cuadroId: cuadro.id,
        formulario,
        fechaJornada: cuadro.fecha,
        rango,
        esNocturno,
        ubicacion,
        clasificacion,
        institucionIds,
        observaciones: datos.observaciones?.trim() || null,
      },
      autor,
    );

    // Evento `OperativoRegistrado`, después de confirmar (regla 6 de CLAUDE.md). Su
    // consumidor natural es el cálculo de alertas, que llega en M-15.
    this.logger.log('Operativo registrado', {
      identificador: operativo.identificador,
      formulario: formulario.codigo,
      fecha: comoFecha(cuadro.fecha),
      horario: rango.toString(),
    });

    return operativo;
  }

  // ─────────────────────────── Edición ───────────────────────────

  /**
   * RN-13. Reprogramar o corregir un operativo.
   *
   * El identificador **no cambia nunca**: ya está impreso en la matriz y puede estar en
   * una orden de servicio. Cambian el horario, la ubicación, el tipo, las instituciones
   * y las observaciones.
   */
  async editar(
    id: number,
    datos: DatosEdicion,
    autor: Autor,
  ): Promise<OperativoCompleto> {
    const actual = await this.exigirOperativo(id);
    this.exigirPropiedad(actual, autor.rol);
    await this.cuadros.exigirEscritura(actual.cuadro.fecha);

    const rango = RangoHorario.de(
      datos.horaInicio ?? actual.horaInicio,
      datos.horaFin ?? actual.horaFin,
    );

    const zonalIds = datos.zonalesIds ?? actual.zonales.map((f) => f.zonal.id);
    const ubicacion = UbicacionOperativa.de(
      componerPunto(actual, datos, zonalIds),
    );

    const catalogos = await this.catalogos.obtenerCatalogos(
      actual.formulario.codigo,
    );
    const clasificacion = ClasificacionControl.de({
      ...componerTipo(actual, datos),
      permiteCapturaLibre: catalogos.permiteCapturaLibre,
    });

    const institucionIds = [
      ...new Set(
        datos.institucionesIds ??
          actual.instituciones.map((fila) => fila.institucion.id),
      ),
    ];

    this.exigirCatalogosDelFormulario(
      catalogos,
      actual.formulario.nombre,
      ubicacion,
      clasificacion,
      institucionIds,
    );

    const cambios: CambiosOperativo = {
      horaInicio: rango.horaInicio,
      horaFin: rango.horaFin,
      esNocturno: rango.esNocturno(await this.franjaNocturna()),
      cruzaMedianoche: rango.cruzaMedianoche,
      duracionHoras: rango.duracionHoras,
      puntoEncuentroId: ubicacion.puntoId,
      puntoLibre: ubicacion.puntoLibre,
      tipoControlId: clasificacion.tipoId,
      tipoLibre: clasificacion.tipoLibre,
      observaciones:
        datos.observaciones === undefined
          ? actual.observaciones
          : datos.observaciones.trim() || null,
    };

    const traza = this.auditoria.compararCambios(
      comoColumnas(actual),
      comoColumnas({ ...actual, ...cambios }),
    );

    const editado = await this.repositorio.ejecutarEnTransaccion(
      async (cliente) => {
        const guardado = await this.repositorio.actualizar(
          id,
          datos.version,
          cambios,
          autor,
          cliente,
        );

        if (!guardado) {
          throw new ConflictoConcurrenciaError(
            `El operativo ${actual.identificador} fue modificado por otra persona mientras usted lo editaba. Vuelva a abrirlo para ver los cambios antes de guardar.`,
            { operativoId: id, versionEnviada: datos.version },
          );
        }

        if (
          cambiaronNumeros(
            zonalIds,
            actual.zonales.map((f) => f.zonal.id),
          )
        ) {
          await this.repositorio.reemplazarZonales(id, zonalIds, cliente);
        }

        if (
          cambiaronNumeros(
            institucionIds,
            actual.instituciones.map((fila) => fila.institucion.id),
          )
        ) {
          await this.repositorio.reemplazarInstituciones(
            id,
            institucionIds,
            cliente,
          );
        }

        await this.auditoria.registrar(
          {
            entidad: 't_operativo',
            entidadId: id,
            operativoId: id,
            accion: AccionAuditoria.ACTUALIZAR,
            cambios: traza,
            usuario: autor.usuarioId,
            rol: autor.rol,
          },
          cliente,
        );

        return guardado;
      },
    );

    // Evento `OperativoReprogramado`, después de confirmar.
    this.logger.log('Operativo modificado', {
      identificador: actual.identificador,
      campos: traza.map((cambio) => cambio.campo),
    });

    return (await this.repositorio.buscarPorId(id)) ?? editado;
  }

  // ─────────────────────────── Baja ───────────────────────────

  /**
   * PV-10. La baja es LÓGICA.
   *
   * El operativo sale del cuadro y conserva identificador, secuencial y traza. Borrarlo
   * dejaría un hueco permanente en la numeración del día —`uq_operativo_cuad_form_sec`
   * impide reutilizar el secuencial— y una auditoría sin el registro que explica.
   */
  async retirar(id: number, version: number, autor: Autor): Promise<Operativo> {
    const actual = await this.exigirOperativo(id);
    this.exigirPropiedad(actual, autor.rol);
    await this.cuadros.exigirEscritura(actual.cuadro.fecha);

    const retirado = await this.repositorio.ejecutarEnTransaccion(
      async (cliente) => {
        const guardado = await this.repositorio.desactivar(
          id,
          version,
          autor,
          cliente,
        );

        if (!guardado) {
          throw new ConflictoConcurrenciaError(
            `El operativo ${actual.identificador} fue modificado por otra persona. Vuelva a abrirlo antes de retirarlo.`,
            { operativoId: id, versionEnviada: version },
          );
        }

        await this.auditoria.registrar(
          {
            entidad: 't_operativo',
            entidadId: id,
            operativoId: id,
            accion: AccionAuditoria.ELIMINAR,
            cambios: [
              {
                campo: 'oper_activo',
                valorAnterior: 'true',
                valorNuevo: 'false',
              },
            ],
            usuario: autor.usuarioId,
            rol: autor.rol,
          },
          cliente,
        );

        return guardado;
      },
    );

    // Evento `OperativoRetirado`, después de confirmar.
    this.logger.warn('Operativo retirado del cuadro', {
      identificador: actual.identificador,
      fecha: comoFecha(actual.cuadro.fecha),
    });

    return retirado;
  }

  // ─────────────────────────── Apoyo ───────────────────────────

  /**
   * RN-12 y VAL-32. Cuenta e inserta dentro de la misma transacción, y reintenta.
   *
   * El reintento cubre las dos restricciones que pueden colisionar entre peticiones
   * simultáneas: `uq_operativo_cuad_form_sec` y `uq_operativo_cuad_ident`. Agotados los
   * intentos, el error sale tal cual: tres colisiones seguidas ya no son concurrencia
   * normal y ocultarlas sería peor.
   */
  private async registrarConSecuencial(
    contexto: ContextoRegistro,
    autor: Autor,
  ): Promise<OperativoCompleto> {
    let ultimoFallo: unknown;

    for (let intento = 1; intento <= INTENTOS_SECUENCIAL; intento += 1) {
      try {
        return await this.repositorio.ejecutarEnTransaccion(async (cliente) => {
          const registrados = await this.repositorio.contarDelFormulario(
            contexto.cuadroId,
            contexto.formulario.id,
            cliente,
          );
          const secuencial = registrados + 1;

          const identificador = await this.generador.generar(
            contexto.formulario,
            secuencial,
            contexto.fechaJornada,
          );

          const creado = await this.repositorio.crear(
            {
              cuadroId: contexto.cuadroId,
              formularioId: contexto.formulario.id,
              identificador,
              secuencial,
              horaInicio: contexto.rango.horaInicio,
              horaFin: contexto.rango.horaFin,
              esNocturno: contexto.esNocturno,
              cruzaMedianoche: contexto.rango.cruzaMedianoche,
              duracionHoras: contexto.rango.duracionHoras,
              puntoEncuentroId: contexto.ubicacion.puntoId,
              puntoLibre: contexto.ubicacion.puntoLibre,
              tipoControlId: contexto.clasificacion.tipoId,
              tipoLibre: contexto.clasificacion.tipoLibre,
              observaciones: contexto.observaciones,
              zonalIds: [...contexto.ubicacion.zonalIds],
              institucionIds: contexto.institucionIds,
              rol: autor.rol,
              usuarioId: autor.usuarioId,
            },
            cliente,
          );

          await this.auditoria.registrar(
            {
              entidad: 't_operativo',
              entidadId: creado.id,
              operativoId: creado.id,
              accion: AccionAuditoria.CREAR,
              usuario: autor.usuarioId,
              rol: autor.rol,
            },
            cliente,
          );

          return creado;
        });
      } catch (error: unknown) {
        if (!esColisionDeUnicidad(error)) throw error;

        ultimoFallo = error;
        this.logger.warn('Colisión de secuencial al registrar, reintentando', {
          formulario: contexto.formulario.codigo,
          intento,
        });
      }
    }

    throw ultimoFallo;
  }

  private async exigirOperativo(id: number): Promise<OperativoCompleto> {
    const operativo = await this.repositorio.buscarPorId(id);

    if (!operativo) {
      throw new RecursoNoEncontradoError(
        'El operativo indicado no existe o fue retirado del cuadro.',
        { operativoId: id },
      );
    }

    return operativo;
  }

  /**
   * PER-01 sobre un operativo ya registrado.
   *
   * `FormularioRolGuard` no puede resolverlo: la ruta lleva `:id`, no el código del
   * formulario, y la guarda solo sabe leer un código de la petición. Añadirle la lectura
   * del operativo pondría acceso a una tabla de negocio dentro de la cadena de
   * autorización —que `common/auth` evita a propósito— y consultaría el operativo dos
   * veces. La comprobación vive aquí y produce **el mismo 403** que la guarda.
   *
   * Escribir exige ser el DUEÑO del formulario. El rol compartido —el DMIT en el
   * formulario 6— tiene cupo de personal, no propiedad del operativo (PER-06, M-15).
   */
  private exigirPropiedad(
    operativo: OperativoCompleto,
    rol: RolDepartamental,
  ): void {
    if (operativo.formulario.rolDueno === rol) return;

    throw new AutorizacionError(
      CODIGOS_ERROR.FORMULARIO_NO_AUTORIZADO,
      `El operativo ${operativo.identificador} pertenece al formulario ${operativo.formulario.nombre}, que no corresponde a su departamento.`,
      { operativoId: operativo.id, rol },
    );
  }

  /**
   * INV-07, INV-08 y VAL-05 a VAL-09. Lo elegido pertenece al formulario.
   *
   * Se comprueba contra los catálogos **delimitados**, que es el mismo conjunto que la
   * pantalla ofrece: si la interfaz solo muestra lo permitido, un valor fuera de lista
   * llegó por otro camino.
   */
  private exigirCatalogosDelFormulario(
    catalogos: CatalogosDeFormulario,
    nombreFormulario: string,
    ubicacion: UbicacionOperativa,
    clasificacion: ClasificacionControl,
    institucionIds: number[],
  ): void {
    const zonalesValidas = new Set(catalogos.zonales.map((zonal) => zonal.id));
    const zonalAjena = ubicacion.zonalIds.find(
      (zonalId) => !zonalesValidas.has(zonalId),
    );

    if (zonalAjena !== undefined) {
      throw new ValidacionError(
        'Alguna de las zonales seleccionadas no está vigente. Vuelva a elegirla en la lista.',
        { zonalId: zonalAjena },
      );
    }

    if (ubicacion.puntoId !== null) {
      const punto = catalogos.puntos.find(
        (candidato) => candidato.id === ubicacion.puntoId,
      );

      if (!punto) {
        throw new ValidacionError(
          `El punto de encuentro seleccionado no pertenece al formulario ${nombreFormulario}.`,
          { puntoId: ubicacion.puntoId },
        );
      }

      // INV-07. El punto pertenece a alguna de las zonales del operativo.
      if (!ubicacion.incluyeZonal(punto.zonalId)) {
        throw new ValidacionError(
          `El punto ${punto.nombre} pertenece a la zonal ${punto.zonal.nombre}, que no está entre las seleccionadas.`,
          { puntoId: punto.id, zonalId: punto.zonalId },
        );
      }
    }

    // INV-08. El tipo pertenece al catálogo del formulario, salvo captura libre.
    if (clasificacion.tipoId !== null) {
      const tipo = catalogos.tiposControl.find(
        (candidato) => candidato.id === clasificacion.tipoId,
      );

      if (!tipo) {
        throw new ValidacionError(
          `El tipo de control seleccionado no pertenece al formulario ${nombreFormulario}.`,
          { tipoControlId: clasificacion.tipoId },
        );
      }
    }

    const institucionesValidas = new Set(
      catalogos.instituciones.map((institucion) => institucion.id),
    );
    const institucionAjena = institucionIds.find(
      (institucionId) => !institucionesValidas.has(institucionId),
    );

    if (institucionAjena !== undefined) {
      throw new ValidacionError(
        `Alguna de las instituciones seleccionadas no participa en el formulario ${nombreFormulario}.`,
        { institucionId: institucionAjena },
      );
    }
  }

  /**
   * RN-43. La franja que define qué es nocturno.
   *
   * Se lee de los parámetros, nunca de una constante: es el mismo criterio que usa
   * `talento-operativo` para las reglas de descanso, y una segunda definición haría que
   * un operativo fuera nocturno para una regla y diurno para otra.
   */
  private async franjaNocturna(): Promise<{ inicio: string; fin: string }> {
    const [inicio, fin] = await Promise.all([
      this.parametros.obtenerTexto('FRANJA_NOCTURNA_INICIO'),
      this.parametros.obtenerTexto('FRANJA_NOCTURNA_FIN'),
    ]);

    return { inicio, fin };
  }
}

/** Lo que `registrarConSecuencial` necesita, ya resuelto y validado. */
interface ContextoRegistro {
  cuadroId: number;
  formulario: { id: number; codigo: string; nombre: string };
  fechaJornada: Date;
  rango: RangoHorario;
  esNocturno: boolean;
  ubicacion: UbicacionOperativa;
  clasificacion: ClasificacionControl;
  institucionIds: number[];
  observaciones: string | null;
}

/** PER-02 sobre una fila concreta: la registró o el formulario es suyo. */
function leCorresponde(
  operativo: OperativoCompleto,
  rol: RolDepartamental,
): boolean {
  return (
    operativo.creadoPorRol === rol ||
    operativo.formulario.rolDueno === rol ||
    operativo.formulario.rolCompartido === rol
  );
}

/**
 * Combina el punto guardado con el que llega.
 *
 * Enviar uno de los dos **borra el otro**: son excluyentes por `ck_operativo_punto`, y
 * conservar el anterior dejaría los dos informados y el motor rechazaría la escritura
 * con un mensaje que el funcionario no puede interpretar.
 */
function componerPunto(
  actual: OperativoCompleto,
  datos: DatosEdicion,
  zonalIds: number[],
): { zonalIds: number[]; puntoId?: number | null; puntoLibre?: string | null } {
  if (datos.puntoEncuentroId !== undefined) {
    return { zonalIds, puntoId: datos.puntoEncuentroId, puntoLibre: null };
  }

  if (datos.puntoLibre !== undefined) {
    return { zonalIds, puntoId: null, puntoLibre: datos.puntoLibre };
  }

  return {
    zonalIds,
    puntoId: actual.puntoEncuentroId,
    puntoLibre: actual.puntoLibre,
  };
}

/** Mismo criterio que `componerPunto`, para `ck_operativo_tipo`. */
function componerTipo(
  actual: OperativoCompleto,
  datos: DatosEdicion,
): { tipoId?: number | null; tipoLibre?: string | null } {
  if (datos.tipoControlId !== undefined) {
    return { tipoId: datos.tipoControlId, tipoLibre: null };
  }

  if (datos.tipoLibre !== undefined) {
    return { tipoId: null, tipoLibre: datos.tipoLibre };
  }

  return { tipoId: actual.tipoControlId, tipoLibre: actual.tipoLibre };
}

/** La traza nombra columnas, no propiedades del modelo. */
function comoColumnas(operativo: {
  horaInicio: string;
  horaFin: string;
  esNocturno: boolean;
  cruzaMedianoche: boolean;
  duracionHoras: unknown;
  puntoEncuentroId: number | null;
  puntoLibre: string | null;
  tipoControlId: number | null;
  tipoLibre: string | null;
  observaciones: string | null;
}): Record<string, unknown> {
  return {
    oper_hora_inicio: operativo.horaInicio,
    oper_hora_fin: operativo.horaFin,
    oper_es_nocturno: operativo.esNocturno,
    oper_cruza_medianoche: operativo.cruzaMedianoche,
    oper_duracion_horas: Number(operativo.duracionHoras),
    pcto_id: operativo.puntoEncuentroId,
    oper_punto_libre: operativo.puntoLibre,
    tico_id: operativo.tipoControlId,
    oper_tipo_libre: operativo.tipoLibre,
    oper_observaciones: operativo.observaciones,
  };
}

/** Compara dos conjuntos de identificadores sin importar el orden de llegada. */
function cambiaronNumeros(nuevos: number[], anteriores: number[]): boolean {
  if (nuevos.length !== anteriores.length) return true;

  const ordenados = [...nuevos].sort((uno, otro) => uno - otro);
  const previos = [...anteriores].sort((uno, otro) => uno - otro);

  return ordenados.some((valor, indice) => valor !== previos[indice]);
}

/** P2002 es la violación de restricción única de Prisma. */
function esColisionDeUnicidad(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === 'P2002'
  );
}

function comoFecha(fecha: Date): string {
  return fecha.toISOString().slice(0, 10);
}
