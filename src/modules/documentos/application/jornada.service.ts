/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Jornada del día (P-13)
 * Archivo: jornada.service.ts
 * Responsabilidad: Componer la jornada y decir qué secciones puede tocar quien consulta.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-08-26
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 * ESTO NO ES LA MATRIZ CONSOLIDADA, Y LA DIFERENCIA IMPORTA.
 *
 * P-04 es de la Dirección: los nueve formularios, exportable a PDF y con el cierre de la
 * jornada. Esto es la rejilla del día de los departamentos: los nueve formularios en
 * pantalla, y **ni exportación ni cierre**.
 *
 * CADA ROL VE SOLO SUS FORMULARIOS (2026-09-15). La jornada muestra a quien la consulta
 * únicamente los formularios que **escribe o aporta** (por `t_formulario_rol`); el resto no
 * aparece. `componer` descarta las secciones `LECTURA`, y los totales cuentan solo lo visible.
 *
 * ES UN GIRO RESPECTO DE 2026-08-26/09-01. Entonces se abrió la jornada a los tres roles
 * departamentales mostrando los NUEVE formularios «solo en lectura y sin el personal ajeno»,
 * para darles visibilidad del día. El 2026-09-15 el negocio revirtió esa apertura: pesa más el
 * aislamiento (RN-48 —el cuadro circulaba por WhatsApp y los intervenidos se anticipaban—) que
 * ver el volumen ajeno. Ya no hay «personal ajeno» que recortar porque la sección ajena no viaja.
 * `puedeEditarPersonal` sigue diciendo si P-13 es donde el rol asigna, o si usa P-01/P-02.
 * ═══════════════════════════════════════════════════════════════════════════════
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 * `acceso` DECIDE QUÉ SE PINTA. NO AUTORIZA NADA.
 *
 * La pantalla necesita saber en qué secciones ofrecer el botón de personal, y eso es lo
 * que este campo responde. **La autorización de verdad sigue estando en la escritura**:
 * `exigirParticipacion` de `operativos.service.ts`, contra la base y no contra lo que la
 * pantalla creyera. Si alguien falseara la respuesta de este servicio, lo único que
 * conseguiría es un botón que devuelve 403 al pulsarlo.
 *
 * Es la misma división que ya declara `accesoOperativo.util.ts` en el frontend: «esto no
 * autoriza nada».
 * ═══════════════════════════════════════════════════════════════════════════════
 */

import { Injectable } from '@nestjs/common';
import {
  RolDepartamental,
  type AreaPersonal,
  type CuadroDiario,
} from '@prisma/client';

import type { UsuarioAutenticado } from '../../../common/auth/interfaces/usuario-autenticado.interface';
import { ValidacionError } from '../../../common/errors/errores-dominio';
import { LoggerService } from '../../../common/logger/logger.service';
import {
  DEPARTAMENTOS_QUE_LLENAN,
  departamentosQueAprueba,
  departamentosQueLlena,
  esRolAprobador,
  NOMBRE_ROL,
  rolAprobadorDe,
} from '../../../common/roles/catalogo-roles';
import { esDelDepartamento } from '../../aprobacion/domain/atribucion';
import {
  contextoDe,
  type ContextoAprobacion,
} from '../../aprobacion/domain/estado-compartido';
import { VentanaJornadaService } from '../../../common/auth/application/ventana-jornada.service';
import { CuadroDiarioService } from '../../cuadro-diario/application/cuadro-diario.service';
import type { Alerta } from '../../operativos/application/politicas/alertas-operativo';
import {
  JornadaRepository,
  type FormularioDeJornada,
  type OperativoDeJornada,
} from '../infrastructure/jornada.repository';
import {
  AprobacionJornadaService,
  textoDeAprobacion,
  type EstadoAprobacionVista,
  type ResumenDepartamentoJornada,
} from '../../aprobacion/application/aprobacion-jornada.service';
import { exportarJornadaXlsx } from './exportador-jornada-xlsx';
import { sinAlertasDaf } from '../domain/alertas-daf';
import { filasDeJornada, operativosVisibles } from './filas-jornada';
import {
  comoHoraInstitucional,
  componerEvidencia,
  correspondeEvidencia,
  enLenguajeNatural,
  nombreDeDireccion,
  type FilaEvidencia,
} from './reglas-matriz';

/**
 * Qué puede hacer en esta sección quien la consulta.
 *
 * `ESCRITURA` y `APORTA` se distinguen aunque la pantalla haga lo mismo con las dos —en
 * ambas ofrece el personal— porque **el cupo solo existe en `APORTA`** y el servidor lo
 * aplica al asignar. Fundirlas en un booleano perdería el motivo del rechazo.
 */
export type AccesoSeccion = 'ESCRITURA' | 'APORTA' | 'LECTURA';

/** Una sección de la jornada: un formulario con sus filas o su evidencia. */
export interface SeccionJornada {
  formulario: FormularioDeJornada;
  responsable: string;
  acceso: AccesoSeccion;
  /**
   * QUÉ PERSONAL SE ESPERA DE QUIEN CONSULTA, en esta sección. Vacío en `LECTURA`.
   *
   * No es lo mismo que las áreas del formulario. La 6 · Patrulla Reacción Nocturna admite
   * tres —General, Técnico e Instrucción— y el DMIT solo pone la tercera: las otras dos
   * las pone DMIP Inspecciones, y contarlas como pendientes suyas le pediría al DMIT
   * gente que no puede asignar y que el servidor le rechazaría.
   */
  areasDelRol: AreaPersonal[];
  /**
   * ═══════════════════════════════════════════════════════════════════════════════
   * SI DESDE ESTA PANTALLA SE PUEDE ASIGNAR PERSONAL. 2026-09-01.
   *
   * ES OTRA PREGUNTA QUE `acceso`, y por eso es otro campo. `acceso` dice qué autoridad
   * tiene el rol sobre el formulario; esto dice si **P-13** es el sitio donde la ejerce.
   * Un departamento con ESCRITURA la ejerce en P-01 y P-02, que son sus pantallas, y aquí
   * solo mira: es lo que el negocio pidió al abrir esta rejilla a los tres —«solo en
   * lectura»— y lo que no se implementó entonces.
   *
   * SALE DE `t_formulario_rol`, COMO `acceso`. La pantalla no comprueba ningún rol, y el
   * día que el negocio conceda o retire este camino es un `UPDATE`, no un despliegue.
   * ═══════════════════════════════════════════════════════════════════════════════
   */
  puedeEditarPersonal: boolean;
  operativos: OperativoDeJornada[];
  /** RN-53. Presente solo si el formulario quedó vacío y su ventana venció. */
  evidencia: FilaEvidencia | null;
}

/**
 * Bajo qué departamento y con qué roles se compone la jornada de un usuario (2026-11-13).
 *
 * `comoAprobador`: la mira como Aprobador de `departamento`, sin llenarlo: solo lectura, solo
 * los formularios de ese departamento y, en los compartidos, solo sus operativos.
 */
export interface PerspectivaJornada {
  departamento: RolDepartamental | null;
  roles: RolDepartamental[];
  soloLectura: boolean;
  comoAprobador: boolean;
  /**
   * Los departamentos entre los que elige: los que aprueba y los que llena (2026-11-18: también
   * los que llena sin Aprobador, para que sus formularios no desaparezcan de la Jornada).
   */
  departamentos: RolDepartamental[];
  /** ¿El departamento elegido tiene Aprobador? Sin él no hay barra de aprobación. */
  conAprobador: boolean;
}

/** La jornada completa, tal como la pinta P-13. */
export interface JornadaCompuesta {
  cuadro: CuadroDiario;
  fechaNatural: string;
  secciones: SeccionJornada[];
  /** Quién tiene Aprobador y el estado de cada jornada: el estado de cada registro (2026-11-19). */
  contexto?: ContextoAprobacion;
  /** Todas las áreas aprobaron su parte: recién entonces la DAF asigna (2026-12-09). */
  jornadaAprobada: boolean;
  totales: {
    operativos: number;
    alertas: number;
    formulariosSinCarga: number;
  };
}

@Injectable()
export class JornadaService {
  constructor(
    private readonly repositorio: JornadaRepository,
    private readonly cuadros: CuadroDiarioService,
    private readonly ventanaJornada: VentanaJornadaService,
    private readonly logger: LoggerService,
    private readonly aprobaciones: AprobacionJornadaService,
  ) {}

  /**
   * Bajo qué departamento y con qué roles se compone la jornada de este usuario, y si la ve SOLO
   * EN LECTURA (2026-11-12; por departamento desde el 2026-11-13).
   *
   * El Aprobador la ve con el alcance de SU departamento (RN-48) y no edita nada. Quien aprueba dos
   * departamentos elige cuál con `pedido` (`?departamento=`): son dos aprobaciones independientes.
   * Si además LLENA el departamento elegido, la ve y la edita como quien llena.
   *
   * MULTIROL: TODO SIGUE AL DEPARTAMENTO ELEGIDO (2026-11-18). Quien llena varios departamentos
   * recibía la UNIÓN de sus roles —y con DIRECTOR, los nueve formularios— aunque eligiera
   * «DMIT · Instrucción»: la barra decía Instrucción y la tabla mostraba el 1 y el 2 editables.
   * Ahora la jornada se compone con ESE departamento: sus formularios propios y aquellos a los que
   * aporta. La Dirección pura, sin roles que llenan, sigue viendo los nueve en lectura.
   */
  async perspectivaDe(
    usuario: Pick<UsuarioAutenticado, 'roles'>,
    pedido?: RolDepartamental | null,
  ): Promise<PerspectivaJornada> {
    const alcance = await this.aprobaciones.alcance();
    const aprueba = departamentosQueAprueba(usuario.roles);
    const llena = departamentosQueLlena(usuario.roles);
    const departamentos = [...new Set([...aprueba, ...llena])];
    // Un pedido ajeno nunca amplía el alcance: se ignora y decide el orden de siempre.
    const departamento =
      pedido && departamentos.includes(pedido)
        ? pedido
        : (aprueba.find((d) => alcance.has(d)) ??
          llena.find((d) => alcance.has(d)) ??
          llena[0] ??
          null);
    const base = {
      departamento,
      departamentos,
      conAprobador: departamento !== null && alcance.has(departamento),
    };

    if (
      departamento &&
      aprueba.includes(departamento) &&
      !llena.includes(departamento)
    ) {
      return {
        ...base,
        roles: [departamento],
        soloLectura: true,
        comoAprobador: true,
      };
    }
    if (departamento && llena.includes(departamento)) {
      return {
        ...base,
        roles: [departamento],
        soloLectura: false,
        comoAprobador: false,
      };
    }
    const propios = usuario.roles.filter(
      (rol) => !esRolAprobador(rol) && rol !== RolDepartamental.APROBADOR,
    );
    // Solo Aprobador, y ningún departamento suyo sujeto al flujo: mira lo suyo, sin editar.
    if (propios.length === 0) {
      return {
        ...base,
        roles: aprueba,
        soloLectura: true,
        comoAprobador: false,
      };
    }
    // Sin departamento que llene (la Dirección o la DAF «puras»): sus roles, como siempre.
    return {
      ...base,
      roles: propios,
      soloLectura: false,
      comoAprobador: false,
    };
  }

  /**
   * La jornada de P-13 para este usuario, con el estado de aprobación de su departamento.
   *
   * EN REVISIÓN o APROBADA —y para el Aprobador, siempre— nada es editable desde aquí: el
   * servidor lo rechazaría igual (`exigirEditable`), y la pantalla no ofrece lo que daría 409.
   */
  async componerPara(
    fecha: Date,
    usuario: Pick<UsuarioAutenticado, 'roles'>,
    pedido?: RolDepartamental | null,
  ): Promise<{
    jornada: JornadaCompuesta;
    aprobacion: EstadoAprobacionVista | null;
    perspectiva: PerspectivaJornada;
    /** Las pestañas: cada departamento con el estado de su jornada (2026-11-18). */
    departamentos: ResumenDepartamentoJornada[];
    /** Las tarjetas: los tres departamentos que llenan, con su estado (2026-11-19). */
    jornadasDelDia: ResumenDepartamentoJornada[];
  }> {
    const perspectiva = await this.perspectivaDe(usuario, pedido);
    const compuesta = await this.componer(fecha, perspectiva.roles);
    const jornada =
      perspectiva.comoAprobador && perspectiva.departamento
        ? soloDelDepartamento(compuesta, perspectiva.departamento)
        : compuesta;
    const [aprobacion, departamentos, jornadasDelDia] = await Promise.all([
      perspectiva.departamento && perspectiva.conAprobador
        ? this.aprobaciones.vista(fecha, perspectiva.departamento)
        : null,
      this.aprobaciones.resumenes(fecha, perspectiva.departamentos),
      this.aprobaciones.resumenes(fecha, DEPARTAMENTOS_QUE_LLENAN),
    ]);

    if (!perspectiva.soloLectura && !aprobacion?.motivoBloqueo) {
      return {
        jornada,
        aprobacion,
        perspectiva,
        departamentos,
        jornadasDelDia,
      };
    }
    return {
      jornada: {
        ...jornada,
        secciones: jornada.secciones.map((seccion) => ({
          ...seccion,
          puedeEditarPersonal: false,
        })),
      },
      aprobacion,
      perspectiva,
      departamentos,
      jornadasDelDia,
    };
  }

  /**
   * Compone la jornada para un rol.
   *
   * Exige que el cuadro exista: la jornada **de un día que nadie abrió** no es una
   * jornada vacía, es una fecha equivocada, y confundirlas ocultaría el error. Mismo
   * criterio que M-19.
   */
  async componer(
    fecha: Date,
    roles: readonly RolDepartamental[],
  ): Promise<JornadaCompuesta> {
    const inicio = Date.now();
    const cuadro = await this.cuadros.obtenerPorFecha(fecha);

    const [formularios, guardados, estados, jornadaAprobada] =
      await Promise.all([
        this.repositorio.listarFormularios(),
        this.repositorio.listarOperativos(fecha),
        this.aprobaciones.estadosDelCuadro(fecha),
        this.aprobaciones.jornadaAprobada(fecha),
      ]);
    // Sin la jornada aprobada por todas las áreas, la DAF no tiene nada pendiente (2026-12-09).
    const operativos = sinAlertasDaf(guardados, jornadaAprobada);

    const porFormulario = agruparPorFormulario(operativos);
    const secciones: SeccionJornada[] = [];

    for (const formulario of formularios) {
      const suyos = porFormulario.get(formulario.id) ?? [];

      const acceso = accesoDe(formulario, roles);

      // SOLO LOS FORMULARIOS A LOS QUE EL ROL TIENE ACCESO (2026-09-15). Hasta ahora la jornada
      // mostraba los NUEVE en solo lectura —para dar visibilidad del día completo—, y el personal
      // ajeno se recortaba. El negocio revirtió esa apertura: cada rol ve ÚNICAMENTE los
      // formularios que escribe o aporta (por `t_formulario_rol`); el resto ni siquiera aparece.
      // Es más aislamiento (RN-48), a costa de ver el volumen ajeno.
      // La DIRECCIÓN (2026-11-13) es la excepción: ve los nueve formularios, en lectura (no tiene
      // `frol_edita_desde_jornada`, así que `puedeEditarPersonal` sale falso).
      if (acceso === 'LECTURA' && !roles.includes(RolDepartamental.DIRECTOR)) {
        continue;
      }

      secciones.push({
        formulario,
        responsable: responsableDe(formulario),
        acceso,
        areasDelRol: areasQueLeTocanAlRol(formulario, acceso),
        puedeEditarPersonal: puedeEditarPersonalDesdeLaJornada(
          formulario,
          roles,
        ),
        operativos: suyos,
        evidencia: await this.evidenciaDe(
          formulario,
          suyos.length > 0,
          comoFecha(fecha),
        ),
      });
    }

    // Los totales cuentan SOLO lo visible (los formularios del rol), no el día entero: ver un
    // conteo que incluyera lo ajeno filtraría por la puerta de atrás lo que la sección oculta.
    const operativosVisibles = secciones.flatMap(
      (seccion) => seccion.operativos,
    );

    const jornada: JornadaCompuesta = {
      cuadro,
      fechaNatural: enLenguajeNatural(cuadro.fecha),
      secciones,
      contexto: contextoDe(estados),
      jornadaAprobada,
      totales: {
        operativos: operativosVisibles.length,
        alertas: contarAlertas(operativosVisibles),
        formulariosSinCarga: secciones.filter(
          (seccion) => seccion.evidencia !== null,
        ).length,
      },
    };

    this.logger.log('Jornada del día compuesta', {
      fecha: comoFecha(fecha),
      roles,
      operativos: jornada.totales.operativos,
      // CUENTA LO QUE LA PANTALLA OFRECE, no lo que el rol podría hacer en otro sitio.
      // Contaba `acceso !== 'LECTURA'`, que desde el 2026-09-01 es otra cosa: hay roles
      // con ESCRITURA que aquí solo miran, y la traza los daba por editables.
      seccionesEditables: secciones.filter(
        (seccion) => seccion.puedeEditarPersonal,
      ).length,
      duracionMs: Date.now() - inicio,
    });

    return jornada;
  }

  /**
   * La jornada en Excel (2026-11-12): el libro de la Matriz con el alcance del rol.
   *
   * Lo compone con `componer`, así que lleva EXACTAMENTE las secciones que P-13 muestra a esos
   * roles (RN-48), y con `formulario` (código) solo la del filtro de la pantalla. Un código que no
   * está en su jornada es un 400 que no dice si el formulario existe: no se confirma lo ajeno.
   *
   * Las COMPARTIDAS se ocultan contra TODA la jornada del rol, no contra la sección filtrada: filtrar
   * no debe esconder un operativo que la pantalla sí deja nombrar.
   */
  async exportar(
    fecha: Date,
    usuario: Pick<UsuarioAutenticado, 'nombre' | 'rol' | 'roles'>,
    formulario?: string,
    exportadoEn: Date = new Date(),
    pedido?: RolDepartamental | null,
  ): Promise<{ contenido: Buffer; nombre: string; tipo: string }> {
    const { jornada, aprobacion, perspectiva } = await this.componerPara(
      fecha,
      usuario,
      pedido,
    );
    const visibles = operativosVisibles(jornada);

    const filtradas = formulario
      ? jornada.secciones.filter(
          (seccion) => seccion.formulario.codigo === formulario,
        )
      : jornada.secciones;
    if (formulario && filtradas.length === 0) {
      throw new ValidacionError(
        `El formulario «${formulario}» no está en su Jornada del Día.`,
        { formulario },
      );
    }

    const participa = (rol: RolDepartamental) =>
      jornada.secciones.some((seccion) =>
        seccion.formulario.roles.some((fila) => fila.rol === rol),
      );
    const suyos = perspectiva.roles.filter(participa);
    // El Aprobador se presenta como tal: «Aprobador · DMIP · Unidad de Operativos».
    const rolAprobador =
      perspectiva.comoAprobador && perspectiva.departamento
        ? rolAprobadorDe(perspectiva.departamento)
        : null;
    const perfil = rolAprobador
      ? NOMBRE_ROL[rolAprobador]
      : (suyos.length > 0 ? suyos : [usuario.rol])
          .map((rol) => NOMBRE_ROL[rol])
          .join(' + ');

    const contenido = await exportarJornadaXlsx(
      jornada,
      filtradas.map((seccion) => ({
        seccion,
        filas: filasDeJornada(seccion, visibles, jornada.contexto),
      })),
      {
        perfil,
        aprobacion: aprobacion ? textoDeAprobacion(aprobacion) : null,
        ventana:
          suyos.length > 0
            ? await this.textoDeVentana(suyos[0], comoFecha(fecha))
            : null,
        editables: jornada.secciones.filter((s) => s.puedeEditarPersonal)
          .length,
        visibles: jornada.secciones.length,
        nombre: usuario.nombre,
        exportadoEn,
      },
    );

    this.logger.log('Jornada del día exportada', {
      fecha: comoFecha(fecha),
      ordenTrabajo: jornada.cuadro.ordenTrabajo,
      roles: usuario.roles,
      formulario: formulario ?? null,
      bytes: contenido.byteLength,
    });

    return {
      contenido,
      nombre: `Jornada_del_Dia_${jornada.cuadro.ordenTrabajo}.xlsx`,
      tipo: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    };
  }

  // ─────────────────────────── Apoyo ───────────────────────────

  /**
   * El registro de ESA jornada para el encabezado: «ventana activa hasta 14H21» (RN-56 por
   * jornada, 2026-12-01: la hora es la del día anterior a la fecha).
   */
  private async textoDeVentana(
    rol: RolDepartamental,
    fecha: string,
  ): Promise<string> {
    const estado = await this.ventanaJornada.estado(rol, fecha);
    if (estado.horaCierre === null) return 'sin ventana de carga';
    return estado.abierta
      ? `ventana activa hasta ${comoHoraInstitucional(estado.horaCierre)}`
      : 'ventana cerrada';
  }

  /**
   * RN-53. Decide si al formulario vacío le corresponde fila de evidencia.
   *
   * Se pregunta a M-08 **solo por los formularios vacíos**: consultar la ventana de los
   * nueve cuando ocho tienen carga sería trabajo que nadie mira.
   */
  private async evidenciaDe(
    formulario: FormularioDeJornada,
    tieneOperativos: boolean,
    fecha: string,
  ): Promise<FilaEvidencia | null> {
    if (tieneOperativos) return null;

    // El registro de ESA jornada (RN-56 por jornada, 2026-12-01), no la hora del día.
    const estado = await this.ventanaJornada.estado(formulario.rolDueno, fecha);
    const ventana = {
      activo: estado.horaCierre !== null,
      abierta: estado.abierta,
      horaCierre: estado.horaCierre,
    };

    if (!correspondeEvidencia(false, ventana)) return null;

    return componerEvidencia(responsableDe(formulario), ventana);
  }
}

/**
 * Qué acceso tienen los roles del usuario sobre ese formulario, según `t_formulario_rol`.
 *
 * Se calcula sobre la UNIÓN de sus roles (2026-09-14), igual que P-01 y P-02 (que leen y
 * escriben con `usuario.roles`): un usuario con varios roles tiene, en cada formulario, el
 * acceso MÁS FUERTE de todos ellos —`ESCRITURA` gana a `APORTA`, y cualquiera a `LECTURA`—.
 * Antes se usaba un solo rol (`usuario.rol`, el primero que estrecha `RolesGuard`), y quien
 * tenía varios veía «No se publica» en los formularios que escriben sus OTROS roles.
 *
 * Sin ninguna fila para esos roles, `LECTURA`: es el caso de los formularios que el usuario no
 * toca, y de la Dirección/DAF «puras». La tabla es la única fuente; no se deduce del `rolDueno`.
 */
function accesoDe(
  formulario: FormularioDeJornada,
  roles: readonly RolDepartamental[],
): AccesoSeccion {
  const participaciones = formulario.roles.filter((fila) =>
    roles.includes(fila.rol),
  );

  if (participaciones.length === 0) return 'LECTURA';

  return participaciones.some((fila) => fila.acceso === 'ESCRITURA')
    ? 'ESCRITURA'
    : 'APORTA';
}

/**
 * Si ese rol asigna personal a ese formulario **desde esta pantalla**.
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 * SIN FILA, NO. Es el mismo criterio que `accesoDe`, y por el mismo motivo: la tabla es
 * la única fuente. Quien no participa en el formulario no lo edita por ningún camino.
 *
 * Y CON FILA, LO QUE DIGA LA COLUMNA. No se deduce del acceso: un rol con ESCRITURA tiene
 * P-01 y P-02 para lo suyo, y que además pueda hacerlo aquí es una decisión del negocio
 * —la del DMIT, tomada al construir P-13— y no una consecuencia de tener autoridad.
 *
 * NO APARECE NINGÚN ROL EN ESTA FUNCIÓN, y es el punto. La instrucción que la originó
 * nombraba uno; escribirlo aquí habría creado la segunda fuente de verdad sobre permisos
 * que este módulo lleva evitando desde el 2026-08-25.
 * ═══════════════════════════════════════════════════════════════════════════════
 */
function puedeEditarPersonalDesdeLaJornada(
  formulario: FormularioDeJornada,
  roles: readonly RolDepartamental[],
): boolean {
  // Con varios roles, basta con que ALGUNO tenga el camino concedido (unión, 2026-09-14).
  return formulario.roles.some(
    (fila) => roles.includes(fila.rol) && fila.editaDesdeJornada,
  );
}

/**
 * De qué áreas se espera personal de quien consulta, en este formulario.
 *
 * Son las mismas que `reglaCupoCompartido` le admitiría al asignar, y por eso se derivan
 * del mismo dato —`t_formulario_area`— y no de una lista aparte:
 *
 * | Acceso | Áreas |
 * |---|---|
 * | `ESCRITURA` | todas las que el formulario admite: registra el operativo entero |
 * | `APORTA` | solo las marcadas `esCompartida`. Es literalmente lo que ese rol puede asignar |
 * | `LECTURA` | ninguna. No participa, y no se le pide nada |
 *
 * **Si un formulario de aporte no tiene ninguna área compartida, aquí sale vacío y es
 * correcto que salga vacío**: ese rol no podría asignar a nadie —el servidor rechazaría
 * cada intento con «participa con personal de: ninguna área»—, y anunciarle trabajo
 * pendiente sería mandarlo a una puerta cerrada.
 */
function areasQueLeTocanAlRol(
  formulario: FormularioDeJornada,
  acceso: AccesoSeccion,
): AreaPersonal[] {
  if (acceso === 'LECTURA') return [];

  return formulario.areas
    .filter((fila) => acceso === 'ESCRITURA' || fila.esCompartida)
    .map((fila) => fila.area);
}

/**
 * Quién responde por esta sección.
 *
 * Pueden ser varios desde el 2026-08-25: la patrulla ECU la registran dos departamentos.
 * Se enumeran los que **escriben** y detrás los que **aportan personal**; el responsable
 * declarado va primero aunque el orden alfabético diga otra cosa.
 */
function responsableDe(formulario: FormularioDeJornada): string {
  const escriben = formulario.roles
    .filter((fila) => fila.acceso === 'ESCRITURA')
    .map((fila) => fila.rol)
    .sort((uno, otro) =>
      uno === formulario.rolDueno ? -1 : otro === formulario.rolDueno ? 1 : 0,
    );

  const aportan = formulario.roles
    .filter((fila) => fila.acceso === 'APORTA')
    .map((fila) => fila.rol);

  return [...escriben, ...aportan].map(nombreDeDireccion).join(' + ');
}

/**
 * La jornada que ve el Aprobador de un departamento (2026-11-13): en los formularios compartidos,
 * los operativos con personal de ese departamento (`esDelDepartamento`; por persona desde el
 * 2026-11-19, antes por quien lo registró). Cada persona dice de quién es. Los totales se cuentan
 * sobre lo que queda, como en `componer`: un conteo con lo ajeno lo filtraría por detrás.
 */
export function soloDelDepartamento(
  jornada: JornadaCompuesta,
  departamento: RolDepartamental,
): JornadaCompuesta {
  const secciones = jornada.secciones.map((seccion) => {
    // Por REGISTRO: en la patrulla del 6 el Aprobador ve la patrulla entera, con cada persona
    // marcada con su departamento, aunque solo apruebe a la suya.
    const registros = new Set(
      seccion.operativos
        .filter((operativo) =>
          esDelDepartamento(operativo, departamento, seccion.formulario.roles),
        )
        .map((operativo) => operativo.grupoRegistro),
    );
    return {
      ...seccion,
      operativos: seccion.operativos.filter((operativo) =>
        registros.has(operativo.grupoRegistro),
      ),
    };
  });
  const visibles = secciones.flatMap((seccion) => seccion.operativos);
  return {
    ...jornada,
    secciones,
    totales: {
      ...jornada.totales,
      operativos: visibles.length,
      alertas: contarAlertas(visibles),
    },
  };
}

/** Agrupa en memoria lo que ya se trajo: sin una consulta por formulario. */
function agruparPorFormulario(
  operativos: OperativoDeJornada[],
): Map<number, OperativoDeJornada[]> {
  const porFormulario = new Map<number, OperativoDeJornada[]>();

  for (const operativo of operativos) {
    const suyos = porFormulario.get(operativo.formularioId) ?? [];
    suyos.push(operativo);
    porFormulario.set(operativo.formularioId, suyos);
  }

  return porFormulario;
}

/**
 * Cuántas alertas hay en la jornada.
 *
 * Se cuentan las guardadas, no se recalculan: `oper_alertas` es la proyección que M-15
 * mantiene coherente, y volver a derivarlas aquí daría un segundo cálculo que podría
 * discrepar del que ve el departamento en su propia pantalla.
 */
function contarAlertas(operativos: OperativoDeJornada[]): number {
  return operativos.reduce((suma, operativo) => {
    const alertas = (operativo.alertas as unknown as Alerta[] | null) ?? [];
    return suma + alertas.length;
  }, 0);
}

function comoFecha(fecha: Date): string {
  return fecha.toISOString().slice(0, 10);
}
