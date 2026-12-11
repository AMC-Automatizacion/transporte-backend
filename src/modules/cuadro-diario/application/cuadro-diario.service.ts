/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Cuadro diario
 * Archivo: cuadro-diario.service.ts
 * Responsabilidad: Gobernar el ciclo de vida de la jornada.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-08-06
 *
 * ES EL RELOJ DEL SISTEMA. Todo lo demás pregunta aquí si todavía se puede escribir.
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 * CÓMO AVANZA EL ESTADO, QUE ES LA DECISIÓN DE DISEÑO DEL MÓDULO.
 *
 * INV-03 exige pasar por los cuatro estados en orden, y CU-10 dice que el Director
 * cierra cuando **«las ventanas de carga y de transporte han vencido»**. Esas dos
 * frases juntas describen un estado que no lo mueve nadie a mano: lo mueve el reloj.
 *
 * Por eso `sincronizarConVentanas()` lleva el estado guardado hasta donde dicen las
 * ventanas de M-08, **un escalón a la vez**, y el cierre exige llegar a `APROBADO`.
 *
 * FLUJO SECUENCIAL (2026-12-11, plan `PLAN-flujo-jornada-secuencial.md`, D4 y D6). El reloj solo
 * lleva el cuadro hasta `EN_TRANSPORTE`: a `APROBADO` («Listo para aprobar») lo pasa la DAF con
 * «Finalizar transporte» (`finalizarTransporte`), y si una corrección deja un operativo sin
 * conductor o vehículo vuelve a `EN_TRANSPORTE`.
 * Así el sistema no necesita un planificador —que sería una dependencia nueva— ni un
 * endpoint de «avanzar» que el plan no contempla, y el Director no puede cerrar un
 * cuadro que la DAF todavía está completando.
 * ═══════════════════════════════════════════════════════════════════════════════
 *
 * LOS EVENTOS SE EMITEN DESPUÉS DE CONFIRMAR LA TRANSACCIÓN, nunca dentro (regla 6 de
 * CLAUDE.md). Mientras no haya bus —incorporarlo sería una dependencia nueva—, el
 * único consumidor es la proyección de M-11, que se invoca directamente al terminar.
 * Si el cierre se confirmó y la consolidación falla, el cuadro queda cerrado y el
 * historial se puede rehacer: `consolidarJornada` es idempotente. Al revés no: meter
 * la consolidación dentro de la transacción del cierre haría que un fallo en una
 * proyección derivada impidiera cerrar la jornada.
 */

import { Injectable } from '@nestjs/common';
import {
  AccionAuditoria,
  EstadoCuadro,
  RolDepartamental,
  type CuadroDiario,
  type CuadroFirma,
  type Prisma,
} from '@prisma/client';

import {
  AuditoriaService,
  type CambioCampo,
} from '../../../common/auditoria/auditoria.service';
import {
  RecursoNoEncontradoError,
  ReglaNegocioError,
  ValidacionError,
} from '../../../common/errors/errores-dominio';
import { CODIGOS_ERROR } from '../../../common/errors/codigos-error';
import { LoggerService } from '../../../common/logger/logger.service';
import { marcaDeTiempo } from '../../../common/utilidades/marca-tiempo';
import { VentanaJornadaService } from '../../../common/auth/application/ventana-jornada.service';
import { HistorialJornadaService } from '../../talento-operativo/application/historial-jornada.service';
import {
  admiteEscritura,
  DESCRIPCION_ESTADO,
  ESTADO_TRAS_REAPERTURA,
  puedeAvanzarA,
  puedeReabrirse,
} from '../domain/estado-cuadro';
import { semanaIso } from '../domain/semana-iso';
import { CuadroDiarioRepository } from '../infrastructure/cuadro-diario.repository';
import {
  AprobacionJornadaService,
  type EstadoDepartamento,
  type ResumenDepartamentoJornada,
} from '../../aprobacion/application/aprobacion-jornada.service';
import { DEPARTAMENTOS_QUE_LLENAN } from '../../../common/roles/catalogo-roles';

/** Roles cuya ventana marca el fin de la carga departamental. */
const ROLES_DEPARTAMENTALES: RolDepartamental[] = [
  RolDepartamental.DMIP_OPERATIVOS,
  RolDepartamental.DMIP_INSPECCIONES,
  RolDepartamental.DMIT_INSTRUCTOR,
];

@Injectable()
export class CuadroDiarioService {
  constructor(
    private readonly repositorio: CuadroDiarioRepository,
    private readonly historial: HistorialJornadaService,
    private readonly auditoria: AuditoriaService,
    private readonly logger: LoggerService,
    private readonly aprobaciones: AprobacionJornadaService,
    private readonly ventanaJornada: VentanaJornadaService,
  ) {}

  // ─────────────────────────── Consulta ───────────────────────────

  async obtenerPorFecha(fecha: Date): Promise<CuadroDiario> {
    const cuadro = await this.repositorio.buscarPorFecha(fecha);

    if (!cuadro) {
      throw new RecursoNoEncontradoError(
        `No hay un cuadro abierto para el ${comoFecha(fecha)}.`,
        { fecha: comoFecha(fecha) },
      );
    }
    return cuadro;
  }

  /**
   * RN-58. Si la jornada admite modificaciones.
   *
   * Lo consultará `operativos` (M-14) antes de cada escritura. Un cuadro inexistente
   * **no admite escritura**: no se puede registrar en una jornada que nadie abrió.
   */
  async puedeEscribir(fecha: Date): Promise<boolean> {
    const cuadro = await this.repositorio.buscarPorFecha(fecha);
    return cuadro ? admiteEscritura(cuadro.estado) : false;
  }

  /**
   * Igual que el anterior, pero lanza con el motivo. Es lo que M-14 usará para que el
   * funcionario lea por qué no puede guardar.
   */
  async exigirEscritura(
    fecha: Date,
    opciones: { adicional?: boolean } = {},
  ): Promise<CuadroDiario> {
    return this.exigirQueAdmitaEscritura(
      await this.obtenerPorFecha(fecha),
      opciones.adicional ?? false,
    );
  }

  /**
   * La jornada de esa fecha, **abriéndola si todavía no existe**.
   *
   * ═══════════════════════════════════════════════════════════════════════════════
   * REGLA DEL 2026-08-11 · LA JORNADA SE ABRE SOLA AL REGISTRAR EL PRIMER OPERATIVO.
   *
   * Hasta esta fecha la apertura era un acto explícito del `ADMINISTRADOR`, y sin ella
   * los tres departamentos no podían registrar nada. Esa precondición no venía del
   * negocio: `FASE2` §5.3 declara «Cuadro creado» como precondición de PROC-02 y
   * «Apertura del cuadro del día siguiente» como su disparador, pero **no define ningún
   * proceso ni actor que la ejecute**. Era un requisito sin dueño, y en la práctica
   * dejaba a la jornada entera esperando a que alguien se acordara.
   *
   * DECISIÓN DE DESARROLLO, PENDIENTE DE CONFIRMACIÓN DEL PRODUCT OWNER. Se anota como
   * tal a propósito: este proyecto distingue lo acordado de lo supuesto, y mientras
   * nadie del negocio la ratifique, esta regla es lo segundo.
   *
   * POR QUÉ AQUÍ Y NO EN LA PANTALLA. Este es el único punto por el que pasa todo
   * registro, venga de P-01 o de una petición directa. Hacerlo en el cliente obligaría
   * a abrir `POST /cuadros` a los tres roles departamentales, y la jornada nacería por
   * el mero hecho de abrir la pantalla.
   *
   * LA HORA SE ACOTA AQUÍ DESDE EL 2026-12-01 (RN-56 por jornada). La jornada D admite registro
   * hasta el día D − 1 a la hora de cierre del departamento (`VentanaJornadaService`); pasada esa
   * hora no nace ni se escribe, y las demás fechas siguen abiertas. Antes lo cortaba
   * `VentanaCargaGuard` con la hora del día, para todas las fechas a la vez.
   *
   * LO ÚNICO QUE SE PROHÍBE ES EL PASADO. Una jornada de ayer no se arma: los operativos
   * ya ocurrieron o no ocurrieron, y abrirla solo produciría una matriz que nadie pidió.
   * La apertura manual del administrador se conserva para todo lo demás.
   * ═══════════════════════════════════════════════════════════════════════════════
   */
  async asegurarParaRegistro(
    fecha: Date,
    usuarioId: number,
  ): Promise<CuadroDiario> {
    const existente = await this.repositorio.buscarPorFecha(fecha);
    if (existente) return this.exigirQueAdmitaEscritura(existente);

    const dia = comoFecha(fecha);

    // RN-56 por jornada: sin cuadro no hay jornada devuelta que la reabra.
    const cerrada = await this.ventanaJornada.cerradaParaLaPeticion(dia);
    if (cerrada) throw this.ventanaJornada.error(cerrada);

    // La fecha de calendario de HOY en Quito, no en la zona del proceso. Se comparan
    // cadenas `AAAA-MM-DD`, donde el orden alfabético es el cronológico.
    const hoy = marcaDeTiempo().slice(0, 10);

    if (dia < hoy) {
      throw new ValidacionError(
        `La jornada del ${dia} ya pasó y no puede abrirse. El cuadro se arma para el día siguiente.`,
        { fecha: dia, hoy },
      );
    }

    return this.abrir(fecha, usuarioId);
  }

  /** RN-58, sobre un cuadro que ya se tiene: evita volver a consultarlo. */
  private async exigirQueAdmitaEscritura(
    cuadro: CuadroDiario,
    adicional = false,
  ): Promise<CuadroDiario> {
    if (!admiteEscritura(cuadro.estado)) {
      throw new ReglaNegocioError(
        CODIGOS_ERROR.CUADRO_CERRADO,
        `El cuadro del ${comoFecha(cuadro.fecha)} fue cerrado por la Dirección y no admite modificaciones.`,
        { fecha: comoFecha(cuadro.fecha), estado: cuadro.estado },
      );
    }

    // RN-56 POR JORNADA (2026-12-01): el registro de esta fecha cierra el día anterior a la hora
    // del departamento. El adicional queda fuera (regla 9) y la jornada DEVUELTA por el Aprobador
    // se sigue corrigiendo aunque haya cerrado.
    if (!adicional) {
      const cerrada = await this.ventanaJornada.cerradaParaLaPeticion(
        comoFecha(cuadro.fecha),
      );
      if (cerrada && !(await this.aprobaciones.estaDevuelta(cuadro.id))) {
        throw this.ventanaJornada.error(cerrada);
      }
    }

    // APROBACIÓN DE LA JORNADA (2026-11-12): EN REVISIÓN o APROBADA no admite cambios del
    // departamento que escribe. El adicional queda fuera, como queda fuera de la ventana
    // (regla 11): es la escritura de urgencia del día y no reabre la jornada aprobada.
    if (!adicional) await this.aprobaciones.exigirEditable(cuadro.id);

    return cuadro;
  }

  // ─────────────────────────── Apertura ───────────────────────────

  /**
   * RN-05. Un solo cuadro por fecha.
   *
   * ═══════════════════════════════════════════════════════════════════════════════
   * PV-28 RESUELTO EL 2026-08-07 · LA ORDEN DE TRABAJO LA GENERA EL SISTEMA.
   *
   * Hasta esa fecha llegaba como dato de entrada, porque ninguna fuente definía su
   * formato y componerlo por nuestra cuenta habría puesto un código inventado en la
   * matriz. El Product Owner lo resolvió: **`AMC-AAAA-MM-DD`**, y su único uso es
   * exponer el día en la matriz consolidada.
   *
   * Al ser un dato de presentación derivado de la fecha, generarlo es lo correcto por el
   * mismo motivo que el identificador del operativo: **escribir a mano un código que ya
   * está determinado solo agrega la posibilidad de equivocarse**.
   *
   * Ya no se comprueba que la orden esté repetida, y no es un descuido: se deriva de la
   * fecha, y la fecha es única. Dos jornadas distintas no pueden producir el mismo
   * código, y la misma jornada la detiene la comprobación de arriba.
   * ═══════════════════════════════════════════════════════════════════════════════
   */
  async abrir(fecha: Date, usuarioId: number): Promise<CuadroDiario> {
    const existente = await this.repositorio.buscarPorFecha(fecha);
    if (existente) {
      throw new ValidacionError(
        `Ya existe un cuadro para el ${comoFecha(fecha)}, con la orden de trabajo ${existente.ordenTrabajo}.`,
        { fecha: comoFecha(fecha), ordenTrabajo: existente.ordenTrabajo },
      );
    }

    const orden = componerOrdenTrabajo(fecha);

    // RN-06. La semana se deriva de la fecha; lo que venga del cliente se descarta
    // porque el contrato de entrada no lo contempla.
    const semana = semanaIso(fecha);

    const cuadro = await this.repositorio.ejecutarEnTransaccion(
      async (cliente) => {
        const creado = await this.repositorio.crear(
          {
            fecha,
            ordenTrabajo: orden,
            nroSemana: semana.numero,
            anioSemana: semana.anio,
          },
          cliente,
        );

        await this.auditoria.registrar(
          {
            entidad: 't_cuadro_diario',
            entidadId: creado.id,
            accion: AccionAuditoria.CREAR,
            usuario: usuarioId,
          },
          cliente,
        );

        return creado;
      },
    );

    // Evento `CuadroDiarioAbierto`, después de confirmar. Sin consumidores todavía.
    this.logger.log('Cuadro diario abierto', {
      fecha: comoFecha(fecha),
      ordenTrabajo: orden,
      semana: `${semana.numero}/${semana.anio}`,
    });

    return cuadro;
  }

  // ─────────────────────────── Avance ───────────────────────────

  /**
   * Lleva el estado guardado hasta donde dicen las ventanas de carga.
   *
   * Avanza un escalón, respetando INV-03, y no retrocede salvo por D6 (abajo): si la ventana
   * departamental sigue abierta el cuadro se queda en borrador, y si ya cerró pasa a
   * transporte. Un cuadro cerrado no se toca.
   *
   * LA DEPARTAMENTAL SE MIDE POR JORNADA (2026-12-01): el cuadro de la fecha D sigue en borrador
   * hasta su propio cierre (D − 1 a la hora del departamento), no hasta el cierre de hoy.
   *
   * LA HORA DE LA DAF YA NO AVANZA EL CUADRO (2026-12-11, D4): de `EN_TRANSPORTE` a `APROBADO` solo
   * se pasa con «Finalizar transporte». Y la única marcha atrás además de la reapertura (D6): un
   * cuadro `APROBADO` con transporte pendiente vuelve a `EN_TRANSPORTE`.
   */
  async sincronizarConVentanas(
    fecha: Date,
    momento: Date = new Date(),
  ): Promise<CuadroDiario> {
    let cuadro = await this.obtenerPorFecha(fecha);
    if (cuadro.estado === EstadoCuadro.CERRADO) return cuadro;

    if (
      cuadro.estado === EstadoCuadro.BORRADOR &&
      !(await this.algunaJornadaRetiene(comoFecha(fecha), momento))
    ) {
      cuadro = await this.avanzar(fecha, EstadoCuadro.EN_TRANSPORTE);
    }

    if (
      cuadro.estado === EstadoCuadro.APROBADO &&
      (await this.transportePendiente(fecha)).length > 0
    ) {
      cuadro = await this.cambiarEstado(cuadro, EstadoCuadro.EN_TRANSPORTE);
    }

    return cuadro;
  }

  /**
   * «Finalizar transporte» (2026-12-11, D4/D5): la DAF da por cargado el transporte y el cuadro pasa
   * a `APROBADO` («Listo para aprobar»). Exige que la DAF ya pueda asignar (`DAF_ESPERA_JORNADA`) y
   * que nada que pida vehículo siga sin conductor y placa (`TRANSPORTE_PENDIENTE`); lo marcado
   * «Sin cubrir» con su motivo no cuenta. Finalizar dos veces no es un error.
   */
  async finalizarTransporte(fecha: Date): Promise<CuadroDiario> {
    const cuadro = await this.sincronizarConVentanas(fecha);
    if (cuadro.estado === EstadoCuadro.APROBADO) return cuadro;
    if (cuadro.estado === EstadoCuadro.CERRADO) {
      throw new ReglaNegocioError(
        CODIGOS_ERROR.CUADRO_CERRADO,
        'El cuadro ya está aprobado y firmado: el transporte no se puede finalizar de nuevo.',
        { estado: cuadro.estado },
      );
    }

    await this.exigirTransporteHabilitado(fecha);
    await this.exigirTransporteCompleto(fecha, 'finalizar el transporte');
    return this.cambiarEstado(cuadro, EstadoCuadro.APROBADO);
  }

  /** Si la DAF ya finalizó el transporte de la jornada (`APROBADO` o `CERRADO`), con el estado al día. */
  async transporteFinalizado(fecha: Date): Promise<boolean> {
    if (!(await this.repositorio.buscarPorFecha(fecha))) return false;
    const cuadro = await this.sincronizarConVentanas(fecha);
    return (
      cuadro.estado === EstadoCuadro.APROBADO ||
      cuadro.estado === EstadoCuadro.CERRADO
    );
  }

  /** Escribe el estado nuevo con su traza, en una transacción. */
  private async cambiarEstado(
    cuadro: CuadroDiario,
    destino: EstadoCuadro,
  ): Promise<CuadroDiario> {
    return this.repositorio.ejecutarEnTransaccion(async (cliente) => {
      const actualizado = await this.repositorio.actualizarEstado(
        cuadro.fecha,
        { estado: destino },
        cliente,
      );
      await this.auditoria.registrar(
        {
          entidad: 't_cuadro_diario',
          entidadId: cuadro.id,
          accion: AccionAuditoria.ACTUALIZAR,
          cambios: [
            {
              campo: 'cuad_estado',
              valorAnterior: cuadro.estado,
              valorNuevo: destino,
            },
          ],
        },
        cliente,
      );
      return actualizado;
    });
  }

  /**
   * Avanza un escalón. Publicado para que M-17 pueda adelantar el estado cuando la DAF
   * termina antes de que venza su ventana.
   */
  async avanzar(fecha: Date, destino: EstadoCuadro): Promise<CuadroDiario> {
    const cuadro = await this.obtenerPorFecha(fecha);

    if (!puedeAvanzarA(cuadro.estado, destino)) {
      throw new ReglaNegocioError(
        CODIGOS_ERROR.CUADRO_CERRADO,
        `El cuadro está ${DESCRIPCION_ESTADO[cuadro.estado]} y no puede pasar directamente a ${DESCRIPCION_ESTADO[destino]}.`,
        { desde: cuadro.estado, hacia: destino },
      );
    }

    return this.repositorio.ejecutarEnTransaccion((cliente) =>
      this.repositorio.actualizarEstado(fecha, { estado: destino }, cliente),
    );
  }

  // ─────────────────────────── Cierre ───────────────────────────

  /**
   * CU-10. La Dirección congela la jornada.
   *
   * Cuatro comprobaciones antes de escribir nada: que las ventanas hayan vencido, que el
   * cuadro no estuviera ya cerrado, que **ningún operativo con condicionante nocturno
   * siga sin conductor** (INV-11) y que **ninguna patrulla compartida se quede sin el
   * personal que aporta el otro departamento** (desde el 2026-08-25).
   *
   * Las dos últimas son de la misma clase y por eso van juntas: exigen al cerrar algo
   * que **llega después del registro** —el conductor lo pone la DAF, el aporte lo pone
   * el departamento compartido—, así que comprobarlas al escribir rechazaría lo normal.
   */
  async cerrar(
    fecha: Date,
    usuarioId: number,
    motivo: string | null = null,
    /**
     * Lo que se guarda en la MISMA transacción del cierre (2026-11-14): la firma del cuadro. Lo
     * pasa `AprobacionCuadroService` después de firmar; devuelve los campos de la auditoría.
     */
    dentroDelCierre?: (
      cliente: Prisma.TransactionClient,
      cuadro: CuadroDiario,
    ) => Promise<CambioCampo[]>,
  ): Promise<CuadroDiario> {
    const {
      cuadro,
      pendientes,
      motivo: motivoLimpio,
    } = await this.prepararCierre(fecha, motivo);

    const cerrado = await this.repositorio.ejecutarEnTransaccion(
      async (cliente) => {
        const actualizado = await this.repositorio.actualizarEstado(
          fecha,
          {
            estado: EstadoCuadro.CERRADO,
            cerradoPor: usuarioId,
            cerradoEn: new Date(),
          },
          cliente,
        );
        const extra = dentroDelCierre
          ? await dentroDelCierre(cliente, cuadro)
          : [];

        await this.auditoria.registrar(
          {
            entidad: 't_cuadro_diario',
            entidadId: cuadro.id,
            accion: AccionAuditoria.CERRAR,
            cambios: [
              {
                campo: 'cuad_estado',
                valorAnterior: cuadro.estado,
                valorNuevo: EstadoCuadro.CERRADO,
              },
              ...(pendientes.length > 0
                ? [
                    {
                      campo: 'aprobacion_pendiente',
                      valorNuevo: pendientes
                        .map((f) => `${f.departamentoNombre}: ${f.texto}`)
                        .join('; '),
                    },
                    { campo: 'motivo_cierre', valorNuevo: motivoLimpio ?? '' },
                  ]
                : []),
              ...extra,
            ],
            usuario: usuarioId,
          },
          cliente,
        );

        return actualizado;
      },
    );

    // Evento `CuadroCerrado`, DESPUÉS de confirmar. Su consumidor es la proyección de
    // historial, que alimenta las reglas de descanso del día siguiente.
    await this.historial.consolidarJornada(fecha);

    this.logger.log('Cuadro diario cerrado', {
      fecha: comoFecha(fecha),
      operativos: await this.repositorio.contarOperativos(fecha),
    });

    return cerrado;
  }

  /**
   * Las comprobaciones del cierre, sin escribir nada (2026-11-14). Las usa `cerrar` y, ANTES de
   * pedir la firma, `AprobacionCuadroService`: así un cuadro que no se puede cerrar no llega a
   * firmarse. Devuelve el cuadro, los departamentos sin aprobar y el motivo limpio.
   */
  async prepararCierre(
    fecha: Date,
    motivo: string | null = null,
  ): Promise<{
    cuadro: CuadroDiario;
    pendientes: EstadoDepartamento[];
    motivo: string | null;
  }> {
    const cuadro = await this.sincronizarConVentanas(fecha);

    if (cuadro.estado === EstadoCuadro.CERRADO) {
      throw new ReglaNegocioError(
        CODIGOS_ERROR.CUADRO_CERRADO,
        `El cuadro del ${comoFecha(fecha)} ya fue cerrado.`,
        { fecha: comoFecha(fecha) },
      );
    }

    // Flujo secuencial (2026-12-11): en transporte, primero lo que le falta a la DAF y, si ya cargó
    // todo, que todavía no finaliza.
    if (cuadro.estado === EstadoCuadro.EN_TRANSPORTE) {
      await this.exigirTransporteCompleto(fecha, 'aprobar y firmar el cuadro');
      throw new ReglaNegocioError(
        CODIGOS_ERROR.TRANSPORTE_PENDIENTE,
        'No se puede aprobar y firmar el cuadro: la DAF todavía no finaliza el transporte de esta jornada.',
        { operativos: [] },
      );
    }

    if (cuadro.estado !== EstadoCuadro.APROBADO) {
      throw new ReglaNegocioError(
        CODIGOS_ERROR.CUADRO_CERRADO,
        `El cuadro todavía está ${DESCRIPCION_ESTADO[cuadro.estado]}. No se puede cerrar mientras la ventana correspondiente siga abierta.`,
        { estado: cuadro.estado },
      );
    }

    await this.exigirCondicionanteResuelto(fecha);
    await this.exigirTransporteCompleto(fecha, 'aprobar y firmar el cuadro');
    await this.exigirAporteCompartido(fecha);

    // APROBACIÓN DE LA JORNADA. Desde el 2026-11-17 la matriz solo se firma con TODOS los
    // departamentos que tienen operativos aprobados: ya no se cierra «con motivo» (decisión del
    // negocio). El motivo, si llega, queda en la auditoría como antes.
    const pendientes = await this.aprobaciones.pendientesDeCierre(fecha);
    const motivoLimpio = motivo?.trim() || null;
    if (pendientes.length > 0) {
      throw new ReglaNegocioError(
        CODIGOS_ERROR.CIERRE_CON_PENDIENTES,
        `No se puede aprobar y firmar el cuadro: ${pendientes.length === 1 ? 'un departamento con operativos no está aprobado' : `${pendientes.length} departamentos con operativos no están aprobados`} (${pendientes.map((fila) => `${fila.departamentoNombre}: ${fila.texto}`).join('; ')}).`,
        {
          pendientes: pendientes.map((fila) => ({
            departamento: fila.departamento,
            nombre: fila.departamentoNombre,
            estado: fila.texto,
          })),
        },
      );
    }

    return { cuadro, pendientes, motivo: motivoLimpio };
  }

  /**
   * FLUJO SECUENCIAL (2026-12-11, plan `PLAN-flujo-jornada-secuencial.md`, D3). La DAF asigna
   * conductor y vehículo cuando los operativos ya están TODOS creados y aprobados: cerró el registro
   * de cada departamento para esa jornada (`algunaJornadaRetiene`) y ningún departamento con
   * operativos sigue sin aprobar (`pendientesDeCierre`, la vara de la firma). Si una jornada se
   * reabre, la DAF vuelve a esperar.
   */
  async estadoTransporte(
    fecha: Date,
    momento: Date = new Date(),
  ): Promise<EstadoTransporteDaf> {
    const [registroAbierto, pendientes] = await Promise.all([
      this.algunaJornadaRetiene(comoFecha(fecha), momento),
      this.aprobaciones.pendientesDeCierre(fecha),
    ]);
    const departamentosPendientes = pendientes.map(
      (fila) => fila.departamentoNombre,
    );
    return {
      habilitado: !registroAbierto && departamentosPendientes.length === 0,
      registroAbierto,
      departamentosPendientes,
    };
  }

  /** 409 `DAF_ESPERA_JORNADA` si la DAF todavía no puede asignar transporte para esa jornada. */
  async exigirTransporteHabilitado(fecha: Date): Promise<void> {
    const estado = await this.estadoTransporte(fecha);
    if (estado.habilitado) return;
    throw new ReglaNegocioError(
      CODIGOS_ERROR.DAF_ESPERA_JORNADA,
      `Todavía no se puede asignar transporte para el ${comoFecha(fecha)}: ${motivoEsperaDaf(estado)}.`,
      {
        registroAbierto: estado.registroAbierto,
        departamentos: estado.departamentosPendientes,
      },
    );
  }

  /**
   * Los departamentos con operativos que no están aprobados: la MISMA regla del 409
   * `CIERRE_CON_PENDIENTES` (2026-11-23, modal «Aprobar cuadro»). Los sin Aprobador no cuentan.
   */
  async pendientesDeCierre(fecha: Date): Promise<EstadoDepartamento[]> {
    return this.aprobaciones.pendientesDeCierre(fecha);
  }

  /**
   * El estado de la jornada de cada departamento que llena (2026-11-23): Aprobadores, quién aprobó
   * y cuándo, quién devolvió. Lo usa el modal «Aprobar cuadro».
   */
  async jornadasDelCuadro(fecha: Date): Promise<ResumenDepartamentoJornada[]> {
    return this.aprobaciones.resumenes(fecha, DEPARTAMENTOS_QUE_LLENAN);
  }

  /** La firma vigente del cuadro de esa fecha (2026-11-14), o `null`. */
  async firmaVigente(fecha: Date): Promise<CuadroFirma | null> {
    return this.repositorio.firmaVigente(fecha);
  }

  /** Guarda la firma del cuadro, dentro de la transacción de `cerrar` (`dentroDelCierre`). */
  async guardarFirma(
    datos: Parameters<CuadroDiarioRepository['crearFirma']>[0],
    cliente: Prisma.TransactionClient,
  ): Promise<CuadroFirma> {
    return this.repositorio.crearFirma(datos, cliente);
  }

  /**
   * PV-11. La reapertura es un endpoint con verificación de rol, **sin flujo de
   * autorización adicional**: las fuentes no definen quién la autoriza más allá de la
   * Dirección. El contador de reaperturas queda como evidencia de cuántas veces se hizo.
   */
  async reabrir(fecha: Date, usuarioId: number): Promise<CuadroDiario> {
    const cuadro = await this.obtenerPorFecha(fecha);

    if (!puedeReabrirse(cuadro.estado)) {
      throw new ReglaNegocioError(
        CODIGOS_ERROR.CUADRO_CERRADO,
        `El cuadro del ${comoFecha(fecha)} no está cerrado: está ${DESCRIPCION_ESTADO[cuadro.estado]}.`,
        { estado: cuadro.estado },
      );
    }

    const reabierto = await this.repositorio.ejecutarEnTransaccion(
      async (cliente) => {
        const actualizado = await this.repositorio.actualizarEstado(
          fecha,
          {
            estado: ESTADO_TRAS_REAPERTURA,
            cerradoPor: null,
            cerradoEn: null,
            reaperturas: cuadro.reaperturas + 1,
          },
          cliente,
        );

        // REABRIR ANULA LA FIRMA (2026-11-14): el documento firmado ya no describe un cuadro que se
        // puede editar. Queda de historia en t_cuadro_firma; hay que aprobar y firmar otra vez.
        const firmasAnuladas = await this.repositorio.anularFirmas(
          cuadro.id,
          usuarioId,
          cliente,
        );

        // El historial del día se rehace al volver a cerrarlo (2026-10-30): mientras está abierto,
        // lo que ya se consolidó no debe contar (una salida de sábado que aún no ocurrió, o las
        // horas de un operativo que se retire).
        await this.historial.descartarJornada(fecha, cliente);

        await this.auditoria.registrar(
          {
            entidad: 't_cuadro_diario',
            entidadId: cuadro.id,
            accion: AccionAuditoria.REABRIR,
            cambios: [
              {
                campo: 'cuad_estado',
                valorAnterior: EstadoCuadro.CERRADO,
                valorNuevo: ESTADO_TRAS_REAPERTURA,
              },
              ...(firmasAnuladas > 0
                ? [{ campo: 'firma', valorNuevo: 'anulada al reabrir' }]
                : []),
            ],
            usuario: usuarioId,
          },
          cliente,
        );

        return actualizado;
      },
    );

    this.logger.warn('Cuadro diario reabierto', {
      fecha: comoFecha(fecha),
      reaperturas: reabierto.reaperturas,
    });

    return reabierto;
  }

  // ─────────────────────────── Apoyo ───────────────────────────

  /**
   * Los operativos que piden vehículo a la DAF y siguen sin conductor y placa (flujo secuencial,
   * 2026-12-11). Lo usa el resumen del modal «Aprobar cuadro» con la misma regla del 409. Los que
   * la DAF marcó «Sin cubrir» no cuentan: van en `sinCubrir`.
   */
  async transportePendiente(fecha: Date): Promise<string[]> {
    const pendientes =
      await this.repositorio.operativosConTransportePendiente(fecha);
    return pendientes.map((operativo) => operativo.identificador);
  }

  /** Los operativos que la DAF marcó «Sin cubrir», con su motivo (2026-12-11). Informativo. */
  async sinCubrir(
    fecha: Date,
  ): Promise<{ identificador: string; motivo: string }[]> {
    return this.repositorio.operativosSinCubrir(fecha);
  }

  /**
   * FLUJO SECUENCIAL (2026-12-11). Primero los operativos, después la DAF, después la matriz:
   * no se firma mientras la DAF no haya cargado conductor y vehículo en todo lo que lo pide.
   * Va después del condicionante nocturno, que conserva su mensaje propio.
   */
  private async exigirTransporteCompleto(
    fecha: Date,
    accion: string,
  ): Promise<void> {
    const operativos = await this.transportePendiente(fecha);
    if (operativos.length === 0) return;

    const muestra = operativos.slice(0, 5).join(', ');
    const resto =
      operativos.length > 5 ? ` y ${operativos.length - 5} más` : '';
    throw new ReglaNegocioError(
      CODIGOS_ERROR.TRANSPORTE_PENDIENTE,
      `No se puede ${accion}: ${operativos.length === 1 ? 'un operativo sigue' : `${operativos.length} operativos siguen`} sin conductor o vehículo de la DAF (${muestra}${resto}).`,
      { operativos },
    );
  }

  /**
   * INV-11. Ningún operativo con condicionante nocturno puede seguir con transporte
   * pendiente al cerrar.
   *
   * PV-05: la verificación se hace **al cerrar y no al registrar**, porque el conductor
   * lo asigna la DAF después. Registrar el operativo nocturno sin conductor es normal;
   * cerrar la jornada dejándolo así, no.
   */
  private async exigirCondicionanteResuelto(fecha: Date): Promise<void> {
    const pendientes =
      await this.repositorio.operativosConCondicionantePendiente(fecha);

    if (pendientes.length === 0) return;

    const listado = pendientes
      .map(
        (operativo) =>
          `${operativo.identificador} (${operativo.horaInicio} a ${operativo.horaFin})`,
      )
      .join(', ');

    throw new ReglaNegocioError(
      CODIGOS_ERROR.CONDICIONANTE_NOCTURNO,
      `No se puede cerrar el cuadro: ${pendientes.length} operativo${pendientes.length === 1 ? '' : 's'} con horario nocturno sigue${pendientes.length === 1 ? '' : 'n'} sin conductor asignado. ${listado}.`,
      { operativos: pendientes.map((operativo) => operativo.identificador) },
    );
  }

  /**
   * ═══════════════════════════════════════════════════════════════════════════════
   * EL MÍNIMO DEL CUPO COMPARTIDO. 2026-08-25, por decisión del negocio.
   *
   * En la patrulla ECU el DMIT aporta **de una a dos** personas de Instrucción. El
   * máximo lo aplica `composicion-personal.ts` en cada asignación; el mínimo **no puede
   * aplicarse ahí**, y no es una comodidad: rechazaría siempre a la primera persona, que
   * por definición deja la composición incompleta. Es el mismo razonamiento que dejó
   * RN-31 y RN-32 sin bloquear, escrito en PV-29.
   *
   * ASÍ QUE SE COMPRUEBA AL CERRAR, junto a INV-11 y por el motivo que ya declaraba
   * PV-05: lo que llega después del registro se exige cuando la jornada se congela, no
   * cuando se escribe.
   *
   * ═══════════════════════════════════════════════════════════════════════════════
   * ESTO PUEDE DEJAR UNA JORNADA SIN PODER CERRARSE, Y HAY QUE SABERLO.
   *
   * Si no queda nadie del área que aporta —de baja, ausente, o ya asignado a otro
   * operativo que se cruza—, el cierre se queda bloqueado y **no hay excepción**. Es la
   * consecuencia de convertir el mínimo en un bloqueo, que es lo que el negocio pidió.
   * Por eso el mensaje nombra el operativo, el formulario y el departamento: lo tiene
   * que resolver alguien, y la Dirección no puede hacerlo por su cuenta.
   *
   * La salida, si un día hiciera falta, es de datos y no de código: retirar el rol
   * compartido del formulario lo saca de esta comprobación.
   * ═══════════════════════════════════════════════════════════════════════════════
   */
  private async exigirAporteCompartido(fecha: Date): Promise<void> {
    const pendientes =
      await this.repositorio.operativosSinAporteCompartido(fecha);

    if (pendientes.length === 0) return;

    const listado = pendientes
      .map(
        (operativo) =>
          `${operativo.identificador} (${operativo.formularioNombre}, falta ${operativo.rolCompartido})`,
      )
      .join(', ');

    const uno = pendientes.length === 1;

    throw new ReglaNegocioError(
      CODIGOS_ERROR.APORTE_COMPARTIDO_PENDIENTE,
      `No se puede cerrar el cuadro: ${pendientes.length} operativo${uno ? '' : 's'} de formulario compartido sigue${uno ? '' : 'n'} sin el personal que aporta el otro departamento. ${listado}.`,
      { operativos: pendientes.map((operativo) => operativo.identificador) },
    );
  }

  /**
   * Si algún departamento todavía puede registrar para esa fecha. Un departamento sin hora de
   * cierre deja escribir siempre pero no retiene la jornada: si la retuviera, el cuadro quedaría
   * atrapado en borrador y la Dirección no podría firmarlo nunca.
   */
  private async algunaJornadaRetiene(
    fecha: string,
    momento: Date,
  ): Promise<boolean> {
    const estados = await Promise.all(
      ROLES_DEPARTAMENTALES.map((rol) =>
        this.ventanaJornada.estado(rol, fecha, momento),
      ),
    );
    return estados.some((estado) => estado.cierre !== null && estado.abierta);
  }
}

/** ¿Puede asignar la DAF? Y, si no, qué falta (flujo secuencial, 2026-12-11). */
export interface EstadoTransporteDaf {
  habilitado: boolean;
  /** Algún departamento todavía puede registrar operativos para esa jornada. */
  registroAbierto: boolean;
  /** Los departamentos con operativos sin aprobar («DMIP · Unidad de Operativos»). */
  departamentosPendientes: string[];
}

/** «el registro de operativos sigue abierto y falta la aprobación de A y B». */
export function motivoEsperaDaf(
  estado: Pick<
    EstadoTransporteDaf,
    'registroAbierto' | 'departamentosPendientes'
  >,
): string {
  const partes: string[] = [];
  if (estado.registroAbierto)
    partes.push('el registro de operativos sigue abierto');
  const deps = estado.departamentosPendientes;
  if (deps.length > 0) {
    const lista =
      deps.length === 1
        ? deps[0]
        : `${deps.slice(0, -1).join(', ')} y ${deps[deps.length - 1]}`;
    partes.push(`falta la aprobación de ${lista}`);
  }
  return partes.join(' y ');
}

function comoFecha(fecha: Date): string {
  return fecha.toISOString().slice(0, 10);
}

/**
 * PV-28. La orden de trabajo de la jornada: `AMC-AAAA-MM-DD`.
 *
 * Se compone sobre `comoFecha`, que lee la fecha **en UTC**, igual que el resto del
 * sistema. `cuad_fecha` es `@db.Date` —una fecha de calendario— y leerla con los
 * captadores locales imprimiría el día anterior en Quito, que está en UTC−5. El código
 * encabeza la matriz consolidada, así que un desfase de un día se vería en el documento
 * que firma la Dirección.
 */
function componerOrdenTrabajo(fecha: Date): string {
  return `AMC-${comoFecha(fecha)}`;
}
