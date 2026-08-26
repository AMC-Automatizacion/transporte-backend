/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Operativos
 * Archivo: operativo.dto.ts
 * Responsabilidad: Declarar el contrato de registro, edición, consulta y respuesta.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-08-06
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 * NO INCLUYE `conductorId` NI `vehiculoId`. RN-40: nacen nulos y **solo la DAF los
 * completa**, desde `ActualizarTransporteDto` (M-17), que tiene exactamente dos
 * propiedades. Con `whitelist` y `forbidNonWhitelisted`, enviarlos aquí produce
 * `400 CAMPOS_NO_PERMITIDOS` con el campo nombrado. Es el caso 3 del plan.
 *
 * Tampoco incluye campos calculados —identificador, secuencial, duración, si es
 * nocturno, alertas—: los deriva el servidor. Enviarlos produce el mismo 400.
 * ═══════════════════════════════════════════════════════════════════════════════
 *
 * `personalIds[]` SÍ VIAJA EN EL REGISTRO **desde el 2026-08-11**, y es opcional. Hasta
 * entonces no viajaba: cada asignación tiene su veredicto y su código de rechazo, y
 * enviarlas en bloque obligaba a decidir qué hacer con las tres que pasan cuando la
 * cuarta no. La decisión está tomada —no entra ninguna, ni el operativo— porque el
 * criterio anterior dejaba operativos vacíos en cuanto una persona era rechazada. El
 * detalle, sobre el propio campo.
 *
 * `cuadroFecha` y `formularioCodigo` NO SE PUEDEN EDITAR. Los dos componen el
 * identificador ya emitido —prefijo del formulario y día de la jornada—: cambiarlos
 * dejaría un código impreso en la matriz que ya no corresponde a lo que nombra. Mover un
 * operativo a otro día o a otro formulario es registrar otro y retirar este.
 */

import { Type } from 'class-transformer';
import {
  ArrayNotEmpty,
  IsArray,
  IsBoolean,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsPositive,
  Matches,
  MaxLength,
  Min,
} from 'class-validator';

import type { PoliticaVehiculo } from '@prisma/client';

import { PaginacionDto } from '../../../../common/dto/paginacion.dto';
import type { Alerta } from '../../application/politicas/alertas-operativo';
import { estadoDeComposicion } from '../../application/politicas/composicion-personal';
import type { OperativoCompleto } from '../../infrastructure/operativos.repository';

/** RN-07. Horas en punto o y media. Mismo patrón que `ck_operativo_hora_inicio`. */
const PATRON_HORA = /^([01][0-9]|2[0-3]):(00|30)$/;

const MENSAJE_HORA_INICIO =
  'La hora de inicio debe ser una hora en punto o y media, escrita como HH:MM.';
const MENSAJE_HORA_FIN =
  'La hora de fin debe ser una hora en punto o y media, escrita como HH:MM.';

export class CrearOperativoDto {
  @Matches(/^\d{4}-\d{2}-\d{2}$/, {
    message: 'La fecha de la jornada se escribe como AAAA-MM-DD.',
  })
  @IsNotEmpty({ message: 'Indique la fecha de la jornada del operativo.' })
  cuadroFecha: string;

  @MaxLength(40, { message: 'El código de formulario es demasiado largo.' })
  @IsNotEmpty({
    message: 'Indique el formulario en el que registra el operativo.',
  })
  formularioCodigo: string;

  @Matches(PATRON_HORA, { message: MENSAJE_HORA_INICIO })
  @IsNotEmpty({ message: 'Indique la hora de inicio del operativo.' })
  horaInicio: string;

  @Matches(PATRON_HORA, { message: MENSAJE_HORA_FIN })
  @IsNotEmpty({ message: 'Indique la hora de fin del operativo.' })
  horaFin: string;

  @IsInt({
    each: true,
    message: 'Alguna de las zonales indicadas no es válida.',
  })
  @ArrayNotEmpty({ message: 'Elija al menos una zonal.' })
  @IsArray({ message: 'Elija al menos una zonal.' })
  zonalesIds: number[];

  @IsPositive({ message: 'El punto de encuentro seleccionado no es válido.' })
  @IsInt({ message: 'El punto de encuentro seleccionado no es válido.' })
  @IsOptional()
  puntoEncuentroId?: number;

  @MaxLength(220, {
    message:
      'El punto de encuentro adicional no puede superar los 220 caracteres.',
  })
  @IsOptional()
  puntoLibre?: string;

  @IsPositive({ message: 'El tipo de control seleccionado no es válido.' })
  @IsInt({ message: 'El tipo de control seleccionado no es válido.' })
  @IsOptional()
  tipoControlId?: number;

  @MaxLength(220, {
    message:
      'El tipo de control adicional no puede superar los 220 caracteres.',
  })
  @IsOptional()
  tipoLibre?: string;

  @IsInt({
    each: true,
    message: 'Alguna de las instituciones indicadas no es válida.',
  })
  @ArrayNotEmpty({ message: 'Elija al menos una institución participante.' })
  @IsArray({ message: 'Elija al menos una institución participante.' })
  institucionesIds: number[];

  /**
   * Personal que se asigna junto con el registro. **Opcional.**
   *
   * ═══════════════════════════════════════════════════════════════════════════════
   * AGREGADO EL 2026-08-11 · EL OPERATIVO Y SU PERSONAL ENTRAN JUNTOS O NO ENTRAN.
   *
   * Hasta esta fecha `personal[]` no viajaba en el registro a propósito: cada asignación
   * tiene su veredicto y su código de rechazo, y enviarlas en bloque obligaba a decidir
   * qué se hace con las tres que pasan cuando la cuarta no. Se resolvió creando primero
   * el operativo y asignando después, una a una.
   *
   * En uso real eso dejaba **operativos vacíos**: al rechazarse una persona, el operativo
   * ya estaba creado y sin nadie dentro. La pregunta que quedaba abierta tiene ahora
   * respuesta: **no entra ninguna, y tampoco el operativo**. Quien captura corrige la
   * persona y reintenta, sin perder lo escrito.
   *
   * Sigue existiendo `POST /operativos/:id/personal` para agregar sobre un operativo ya
   * registrado, que es lo que hace la pantalla de edición: ahí sí tiene sentido que una
   * persona rechazada no afecte a las que ya están dentro.
   * ═══════════════════════════════════════════════════════════════════════════════
   */
  @IsInt({
    each: true,
    message: 'Alguna de las personas indicadas no es válida.',
  })
  @IsArray({ message: 'El personal se indica como una lista.' })
  @IsOptional()
  personalIds?: number[];

  @MaxLength(2000, {
    message: 'Las observaciones no pueden superar los 2000 caracteres.',
  })
  @IsOptional()
  observaciones?: string;
}

/**
 * Registro de un ADICIONAL. 2026-08-20.
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 * ES `CrearOperativoDto` MENOS DOS CAMPOS, y su ausencia es el contrato:
 *
 *   · `cuadroFecha` la pone el operativo del que nace. Un adicional en otra fecha no
 *     es un adicional: se dispone el mismo día que se ejecuta lo que lo motivó.
 *   · `formularioCodigo` también. En otro formulario llevaría un prefijo que no
 *     corresponde a su padre, y el identificador dejaría de significar lo que nombra.
 *
 * Con `whitelist` y `forbidNonWhitelisted`, enviarlos produce `400 CAMPOS_NO_PERMITIDOS`
 * con el campo nombrado. NO se hereda de `CrearOperativoDto` con `Omit`: `class-validator`
 * trabaja sobre metadatos de la clase, y omitir propiedades en el tipo no retira sus
 * decoradores. La lista se escribe entera, que es lo único que garantiza el rechazo.
 * ═══════════════════════════════════════════════════════════════════════════════
 *
 * TODO LO DEMÁS SÍ VIAJA, y puede diferir del padre: horario, zonales, punto, tipo,
 * instituciones y personal son del adicional. Si coincidiera en todo con el operativo del
 * que nace, no habría razón para crearlo.
 */
export class CrearAdicionalDto {
  @Matches(PATRON_HORA, { message: MENSAJE_HORA_INICIO })
  @IsNotEmpty({ message: 'Indique la hora de inicio del operativo adicional.' })
  horaInicio: string;

  @Matches(PATRON_HORA, { message: MENSAJE_HORA_FIN })
  @IsNotEmpty({ message: 'Indique la hora de fin del operativo adicional.' })
  horaFin: string;

  @IsInt({
    each: true,
    message: 'Alguna de las zonales indicadas no es válida.',
  })
  @ArrayNotEmpty({ message: 'Elija al menos una zonal.' })
  @IsArray({ message: 'Elija al menos una zonal.' })
  zonalesIds: number[];

  @IsPositive({ message: 'El punto de encuentro seleccionado no es válido.' })
  @IsInt({ message: 'El punto de encuentro seleccionado no es válido.' })
  @IsOptional()
  puntoEncuentroId?: number;

  @MaxLength(220, {
    message:
      'El punto de encuentro adicional no puede superar los 220 caracteres.',
  })
  @IsOptional()
  puntoLibre?: string;

  @IsPositive({ message: 'El tipo de control seleccionado no es válido.' })
  @IsInt({ message: 'El tipo de control seleccionado no es válido.' })
  @IsOptional()
  tipoControlId?: number;

  @MaxLength(220, {
    message:
      'El tipo de control adicional no puede superar los 220 caracteres.',
  })
  @IsOptional()
  tipoLibre?: string;

  @IsInt({
    each: true,
    message: 'Alguna de las instituciones indicadas no es válida.',
  })
  @ArrayNotEmpty({ message: 'Elija al menos una institución participante.' })
  @IsArray({ message: 'Elija al menos una institución participante.' })
  institucionesIds: number[];

  /** Todo o nada, igual que en el registro ordinario. Ver `CrearOperativoDto`. */
  @IsInt({
    each: true,
    message: 'Alguna de las personas indicadas no es válida.',
  })
  @IsArray({ message: 'El personal se indica como una lista.' })
  @IsOptional()
  personalIds?: number[];

  @MaxLength(2000, {
    message: 'Las observaciones no pueden superar los 2000 caracteres.',
  })
  @IsOptional()
  observaciones?: string;
}

/**
 * Edición. Todo opcional salvo `version`, que sostiene el bloqueo optimista.
 *
 * `version` es obligatoria a propósito: sin ella, dos asistentes editando el mismo
 * operativo se sobrescribirían en silencio y el último ganaría sin saberlo.
 */
export class ActualizarOperativoDto {
  @Min(1, { message: 'La versión del operativo no es válida.' })
  @IsInt({ message: 'La versión del operativo no es válida.' })
  @IsNotEmpty({
    message:
      'Falta la versión del operativo. Vuelva a abrirlo y guarde de nuevo para no sobrescribir el trabajo de otra persona.',
  })
  version: number;

  @Matches(PATRON_HORA, { message: MENSAJE_HORA_INICIO })
  @IsOptional()
  horaInicio?: string;

  @Matches(PATRON_HORA, { message: MENSAJE_HORA_FIN })
  @IsOptional()
  horaFin?: string;

  @IsInt({
    each: true,
    message: 'Alguna de las zonales indicadas no es válida.',
  })
  @ArrayNotEmpty({ message: 'Elija al menos una zonal.' })
  @IsArray({ message: 'Elija al menos una zonal.' })
  @IsOptional()
  zonalesIds?: number[];

  @IsPositive({ message: 'El punto de encuentro seleccionado no es válido.' })
  @IsInt({ message: 'El punto de encuentro seleccionado no es válido.' })
  @IsOptional()
  puntoEncuentroId?: number;

  @MaxLength(220, {
    message:
      'El punto de encuentro adicional no puede superar los 220 caracteres.',
  })
  @IsOptional()
  puntoLibre?: string;

  @IsPositive({ message: 'El tipo de control seleccionado no es válido.' })
  @IsInt({ message: 'El tipo de control seleccionado no es válido.' })
  @IsOptional()
  tipoControlId?: number;

  @MaxLength(220, {
    message:
      'El tipo de control adicional no puede superar los 220 caracteres.',
  })
  @IsOptional()
  tipoLibre?: string;

  @IsInt({
    each: true,
    message: 'Alguna de las instituciones indicadas no es válida.',
  })
  @ArrayNotEmpty({ message: 'Elija al menos una institución participante.' })
  @IsArray({ message: 'Elija al menos una institución participante.' })
  @IsOptional()
  institucionesIds?: number[];

  @MaxLength(2000, {
    message: 'Las observaciones no pueden superar los 2000 caracteres.',
  })
  @IsOptional()
  observaciones?: string;
}

/** Baja lógica. Exige la versión por el mismo motivo que la edición. */
export class RetirarOperativoDto {
  @Min(1, { message: 'La versión del operativo no es válida.' })
  @IsInt({ message: 'La versión del operativo no es válida.' })
  @Type(() => Number)
  @IsNotEmpty({
    message:
      'Falta la versión del operativo. Vuelva a abrirlo y reintente el retiro.',
  })
  version: number;
}

/**
 * Asignación de una persona. RN-34: **el teléfono no viaja en la petición**.
 *
 * Se resuelve desde el maestro al componer la respuesta. Si se pudiera enviar, el cuadro
 * acabaría con tres números distintos para la misma persona, que es exactamente lo que
 * hoy ocurre en el Excel.
 */
export class AsignacionPersonalDto {
  @IsPositive({ message: 'La persona seleccionada no es válida.' })
  @IsInt({ message: 'La persona seleccionada no es válida.' })
  @IsNotEmpty({ message: 'Indique la persona que desea asignar.' })
  funcionarioId: number;

  @IsBoolean({
    message: 'Indique con verdadero o falso si la persona es responsable.',
  })
  @IsOptional()
  esResponsable?: boolean;
}

export class FiltroOperativosDto extends PaginacionDto {
  @Matches(/^\d{4}-\d{2}-\d{2}$/, {
    message: 'La fecha se escribe como AAAA-MM-DD.',
  })
  @IsOptional()
  fecha?: string;

  @MaxLength(40, { message: 'El código de formulario es demasiado largo.' })
  @IsOptional()
  formulario?: string;
}

// ─────────────────────────── Respuesta ───────────────────────────

/**
 * Los colores viajan en la respuesta. FASE5 §10.2: el frontend **no** los define ni los
 * interpreta, son dato institucional del Excel aprobado.
 */
export interface FormularioDelOperativoDto {
  codigo: string;
  nombre: string;
  numero: number;
  colorFondo: string;
  colorAcento: string;
  colorNombre: string;
  esPatrulla: boolean;
  condicionanteNoct: boolean;
  /**
   * RN-41 y RN-42. Viaja desde el 2026-08-24, y sirve para que la fila **diga** lo que
   * hasta entonces callaba.
   *
   * Un operativo de formulario `NO_APLICA` no lleva conductor ni placa por definición, y
   * la celda de conductor quedaba en blanco: `alertasDeTransporte` no emite ninguna
   * alerta para esos formularios —correctamente, porque nadie podría resolverla—, así
   * que no había nada que pintar, y un guion es indistinguible de «todavía no asignado».
   */
  politicaVehiculo: PoliticaVehiculo;
  /**
   * RN-61. Si este formulario admite operativos adicionales. Desde el 2026-08-24.
   *
   * **No es una regla escrita en código: la dice el dato.** Un formulario los admite si
   * y solo si tiene un prefijo marcado con `fpre_es_adicional`, y hoy lo tiene uno solo:
   * `OCAPMO`, del formulario 2 · PMO. Las «A» de `ICA`, `OCA`, `IGA` e `ITA` son
   * ordinarias. Cambiarlo es un `UPDATE`, no un despliegue.
   */
  admiteAdicionales: boolean;
  /**
   * ═══════════════════════════════════════════════════════════════════════════════
   * QUIÉN MANDA SOBRE ESTE OPERATIVO Y QUIÉN SOLO APORTA. Desde el 2026-08-25.
   *
   * Hasta hoy la pantalla no necesitaba distinguirlo, y no era casualidad: el único
   * formulario compartido era el 6, y su rol compartido —el DMIT— **no veía ningún
   * operativo suyo en P-02**. Al abrir el formulario 4 al DMIT eso deja de ser cierto:
   * la patrulla ECU aparece en «Mis operativos» de un departamento que **no puede
   * editarla**, y sin estos dos campos la pantalla ofrecería «Editar» y «Retirar» para
   * que el servidor los rechazara con un 403, con el trabajo ya capturado.
   *
   * SON LOS DOS ROLES, NO UN «PUEDE EDITAR» YA RESUELTO. El veredicto depende de quién
   * mire, y `user.rolCodes` es plural desde el 19-AGO: la misma respuesta sirve a quien
   * es dueño y a quien solo aporta. Devolverlo masticado ataría la respuesta al
   * solicitante.
   * ═══════════════════════════════════════════════════════════════════════════════
   */
  rolDueno: string;
  /**
   * Qué puede hacer cada departamento en este formulario.
   *
   * SIN EL CUPO: la pantalla no lo usa —el tope lo aplica el servidor al asignar, y su
   * mensaje llega redactado— y publicarlo invitaría a que alguien lo comprobara en el
   * navegador, que es donde no debe comprobarse.
   */
  roles: { rol: string; acceso: string }[];
}

/**
 * Persona asignada, tal como la muestra la fila del cuadro.
 *
 * **Sin cédula.** El cuadro necesita nombre, área y teléfono; la cédula es un dato
 * personal que ninguna pantalla de este módulo usa, y M-10 ya estableció que no se
 * expone donde no hace falta. El teléfono sí, y sale del maestro (RN-34).
 */
export interface PersonaAsignadaDto {
  funcionarioId: number;
  nombre: string;
  area: string;
  telefono: string | null;
  esResponsable: boolean;
  /** RF-063. Qué departamento la asignó, para el cupo compartido. */
  asignadoPorRol: string;
}

/**
 * De qué operativo nació un adicional. `null` en un operativo ordinario.
 *
 * VIAJA EL IDENTIFICADOR Y NO SOLO EL NÚMERO DE FILA. La pantalla escribe «adicional de
 * OCPMO-004», y con el `id` a secas tendría que pedir el padre entero para poder
 * nombrarlo: una consulta por fila del cuadro para pintar cinco caracteres.
 */
export interface OrigenDelOperativoDto {
  id: number;
  identificador: string;
}

export interface OperativoResponseDto {
  id: number;
  identificador: string;
  secuencial: number;
  cuadroFecha: string;
  /**
   * RN-20 no tiene nada que ver con esto: aquí «adicional» es la salida extraordinaria
   * del 2026-08-20, no la captura libre de un punto o un tipo de control.
   */
  esAdicional: boolean;
  origen: OrigenDelOperativoDto | null;
  /** Cuántos adicionales nacieron de este operativo. Cero en la inmensa mayoría. */
  adicionales: number;
  formulario: FormularioDelOperativoDto;
  horaInicio: string;
  horaFin: string;
  horario: string;
  duracionHoras: number;
  esNocturno: boolean;
  cruzaMedianoche: boolean;
  zonales: { id: number; codigo: string; nombre: string }[];
  puntoEncuentro: { id: number; nombre: string; zonalNombre: string } | null;
  puntoLibre: string | null;
  tipoControl: { id: number; nombre: string } | null;
  tipoLibre: string | null;
  instituciones: { id: number; sigla: string; nombre: string }[];
  personal: PersonaAsignadaDto[];
  /** RN-31 y RN-32. Se informa, no bloquea. Ver PV-29. */
  composicion: {
    esPatrulla: boolean;
    completa: boolean;
    areasPendientes: string[];
  };
  estadoTransporte: string;
  alertaActiva: boolean;
  /** POL-06. Derivadas por el servidor: el frontend no las calcula, las pinta. */
  alertas: Alerta[];
  observaciones: string | null;
  creadoPorRol: string;
  creadoPor: number;
  modificadoPorRol: string;
  modificadoPor: number;
  version: number;
  creadoEn: string;
}

export function aOperativoResponse(
  operativo: OperativoCompleto,
): OperativoResponseDto {
  return {
    id: operativo.id,
    identificador: operativo.identificador,
    secuencial: operativo.secuencial,
    cuadroFecha: operativo.cuadro.fecha.toISOString().slice(0, 10),
    // Se deriva de `origenId` y no de `origen`, que es la relación cargada: los dos dicen
    // lo mismo, pero la columna es la fuente y la relación su reflejo.
    esAdicional: operativo.origenId !== null,
    origen: operativo.origen
      ? {
          id: operativo.origen.id,
          identificador: operativo.origen.identificador,
        }
      : null,
    adicionales: operativo._count.adicionales,
    formulario: {
      codigo: operativo.formulario.codigo,
      nombre: operativo.formulario.nombre,
      numero: operativo.formulario.numero,
      colorFondo: operativo.formulario.colorFondo,
      colorAcento: operativo.formulario.colorAcento,
      colorNombre: operativo.formulario.colorNombre,
      esPatrulla: operativo.formulario.esPatrulla,
      condicionanteNoct: operativo.formulario.condicionanteNoct,
      politicaVehiculo: operativo.formulario.politicaVehiculo,
      admiteAdicionales: operativo.formulario.prefijos.some(
        (prefijo) => prefijo.esAdicional,
      ),
      rolDueno: operativo.formulario.rolDueno,
      roles: operativo.formulario.roles.map((fila) => ({
        rol: fila.rol,
        acceso: fila.acceso,
      })),
    },
    horaInicio: operativo.horaInicio,
    horaFin: operativo.horaFin,
    horario: `${operativo.horaInicio.replace(':', 'H')} A ${operativo.horaFin.replace(':', 'H')}`,
    duracionHoras: Number(operativo.duracionHoras),
    esNocturno: operativo.esNocturno,
    cruzaMedianoche: operativo.cruzaMedianoche,
    zonales: operativo.zonales.map((fila) => ({
      id: fila.zonal.id,
      codigo: fila.zonal.codigo,
      nombre: fila.zonal.nombre,
    })),
    puntoEncuentro: operativo.puntoEncuentro
      ? {
          id: operativo.puntoEncuentro.id,
          nombre: operativo.puntoEncuentro.nombre,
          zonalNombre: operativo.puntoEncuentro.zonal.nombre,
        }
      : null,
    puntoLibre: operativo.puntoLibre,
    tipoControl: operativo.tipoControl
      ? { id: operativo.tipoControl.id, nombre: operativo.tipoControl.nombre }
      : null,
    tipoLibre: operativo.tipoLibre,
    instituciones: operativo.instituciones.map((fila) => ({
      id: fila.institucion.id,
      sigla: fila.institucion.sigla,
      nombre: fila.institucion.nombre,
    })),
    personal: operativo.personal.map((fila) => ({
      funcionarioId: fila.funcionarioId,
      nombre: `${fila.funcionario.apellidos} ${fila.funcionario.nombres}`,
      area: fila.funcionario.area,
      // RN-34. Del maestro, siempre. Nunca de la petición.
      telefono: fila.funcionario.telefono,
      esResponsable: fila.esResponsable,
      asignadoPorRol: fila.asignadoPorRol,
    })),
    composicion: composicionDe(operativo),
    estadoTransporte: operativo.estadoTransporte,
    alertaActiva: operativo.alertaActiva,
    alertas: (operativo.alertas as Alerta[] | null) ?? [],
    observaciones: operativo.observaciones,
    creadoPorRol: operativo.creadoPorRol,
    creadoPor: operativo.creadoPor,
    modificadoPorRol: operativo.modificadoPorRol,
    modificadoPor: operativo.modificadoPor,
    version: operativo.version,
    creadoEn: operativo.creadoEn.toISOString(),
  };
}

/** RN-31 y RN-32. Qué áreas le faltan al operativo, sin impedir nada. */
function composicionDe(
  operativo: OperativoCompleto,
): OperativoResponseDto['composicion'] {
  const estado = estadoDeComposicion(
    {
      nombre: operativo.formulario.nombre,
      rolDueno: operativo.formulario.rolDueno,
      roles: operativo.formulario.roles.map((fila) => ({
        rol: fila.rol,
        acceso: fila.acceso,
        cupo: fila.cupo,
      })),
      esPatrulla: operativo.formulario.esPatrulla,
      areas: operativo.formulario.areas.map((fila) => ({
        area: fila.area,
        esCompartida: fila.esCompartida,
      })),
    },
    operativo.personal.map((fila) => ({
      funcionarioId: fila.funcionarioId,
      area: fila.funcionario.area,
      asignadoPorRol: fila.asignadoPorRol,
    })),
  );

  return {
    esPatrulla: estado.esPatrulla,
    completa: estado.completa,
    areasPendientes: estado.areasPendientes,
  };
}
