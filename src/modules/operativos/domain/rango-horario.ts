/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Objetos de valor del dominio
 * Archivo: rango-horario.ts
 * Responsabilidad: Representar el horario de un operativo y responder sobre él.
 * Desarrollador: Steven Matute
 * Fecha: 2026-08-05
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 * ES EL ARCHIVO DE MAYOR RIESGO DEL SISTEMA.
 *
 * Un defecto aquí no produce un error visible: produce un funcionario asignado a
 * dieciséis horas seguidas, o dos operativos que se cruzan sin que nadie lo advierta.
 * El análisis lo dice sin rodeos: «la lógica de solapamiento con cruce de medianoche
 * es la fuente de error más probable en todo el sistema» (FASE3, OV-02).
 * ═══════════════════════════════════════════════════════════════════════════════
 *
 * LA DECISIÓN QUE ELIMINA EL RIESGO. Un horario que cruza la medianoche —22H00 a
 * 02H00— tiene la hora de fin MENOR que la de inicio. Comparar esas dos cadenas o esos
 * dos números da resultados silenciosamente incorrectos, y ese es el defecto que se
 * repite en cada validación que lo intenta por su cuenta.
 *
 * Aquí el rango se descompone UNA sola vez en intervalos de un día ordinario:
 *
 *     08:00–16:30  →  [(480, 990)]
 *     22:00–02:00  →  [(1320, 1440), (0, 120)]
 *
 * Y a partir de ahí, tanto el solapamiento como la condición nocturna son la MISMA
 * operación: ¿se cortan dos conjuntos de intervalos? Una sola aritmética, probada una
 * vez, en lugar de dos razonamientos parecidos escritos en sitios distintos.
 *
 * NO DEPENDE DE NADA. Ni de Prisma, ni de NestJS, ni de la configuración. La franja
 * nocturna LLEGA COMO PARÁMETRO: la fijan `FRANJA_NOCTURNA_INICIO` y
 * `FRANJA_NOCTURNA_FIN` de M-06, y quien construye el objeto los pasa. Si este archivo
 * los leyera, el umbral volvería a ser una constante escondida.
 */

import { ValidacionError } from '../../../common/errors/errores-dominio';

/** RN-07. Horas completas y medias horas, nada más. */
const PATRON_HORA_OPERATIVA = /^([01][0-9]|2[0-3]):(00|30)$/;

const MINUTOS_POR_DIA = 1440;
const MINUTOS_POR_HORA = 60;

/** Intervalo semiabierto `[desde, hasta)` en minutos desde la medianoche. */
interface Intervalo {
  desde: number;
  hasta: number;
}

/** Franja horaria que activa el condicionante nocturno. RN-43. */
export interface FranjaNocturna {
  inicio: string;
  fin: string;
}

export class RangoHorario {
  private readonly intervalos: Intervalo[];

  private constructor(
    readonly horaInicio: string,
    readonly horaFin: string,
  ) {
    this.intervalos = descomponer(aMinutos(horaInicio), aMinutos(horaFin));
  }

  /**
   * Construye el rango comprobando las reglas de forma.
   * @throws ValidacionError con un mensaje redactado para el funcionario.
   */
  static de(horaInicio: string, horaFin: string): RangoHorario {
    exigirFormato(horaInicio, 'de inicio');
    exigirFormato(horaFin, 'de fin');

    if (horaInicio === horaFin) {
      // No se puede decidir entre «duración cero» y «veinticuatro horas», y ninguna
      // de las dos es un operativo. Rechazar es la única respuesta honesta.
      throw new ValidacionError(
        `El horario ${institucional(horaInicio)} a ${institucional(horaFin)} no tiene duración. Indique una hora de fin distinta a la de inicio.`,
        { horaInicio, horaFin },
      );
    }

    return new RangoHorario(horaInicio, horaFin);
  }

  /** La hora de fin es menor que la de inicio: el operativo termina al día siguiente. */
  get cruzaMedianoche(): boolean {
    return aMinutos(this.horaFin) < aMinutos(this.horaInicio);
  }

  /** Horas efectivas, contemplando el cruce de medianoche. */
  get duracionHoras(): number {
    const total = this.intervalos.reduce(
      (suma, intervalo) => suma + (intervalo.hasta - intervalo.desde),
      0,
    );
    return total / MINUTOS_POR_HORA;
  }

  /**
   * RN-28. Dos operativos de la misma persona no pueden cruzarse.
   *
   * Los intervalos son SEMIABIERTOS, y de ahí sale el caso 6 del plan: un operativo
   * de 08H00 a 12H00 y otro de 12H00 a 16H00 **no** se solapan. Terminar y empezar a
   * la misma hora es encadenar, no coincidir; tratarlo como solapamiento impediría la
   * jornada partida que el negocio sí practica.
   */
  seSolapaCon(otro: RangoHorario): boolean {
    return this.intervalos.some((propio) =>
      otro.intervalos.some((ajeno) => seCortan(propio, ajeno)),
    );
  }

  /**
   * RN-43. Si el horario toca la franja nocturna, aunque sea en parte.
   *
   * Basta tocarla: un operativo de 19H00 a 21H00 entra en la franja durante una hora
   * y esa hora ocurre de noche. Exigir que estuviera contenido dejaría fuera
   * precisamente los turnos que empiezan de tarde y terminan de noche.
   */
  esNocturno(franja: FranjaNocturna): boolean {
    exigirFormatoDeFranja(franja);

    const intervalosNocturnos = descomponer(
      aMinutos(franja.inicio),
      aMinutos(franja.fin),
    );

    return this.intervalos.some((propio) =>
      intervalosNocturnos.some((nocturno) => seCortan(propio, nocturno)),
    );
  }

  /** Igualdad por valor, que es lo propio de un objeto de valor. */
  equivaleA(otro: RangoHorario): boolean {
    return this.horaInicio === otro.horaInicio && this.horaFin === otro.horaFin;
  }

  /** Representación institucional: `18H00 A 23H30`. */
  toString(): string {
    return `${institucional(this.horaInicio)} A ${institucional(this.horaFin)}`;
  }
}

// ─────────────────────────── Aritmética interna ───────────────────────────

/**
 * Convierte el rango en los intervalos que ocupa dentro de un día ordinario.
 * Un rango que cruza la medianoche ocupa dos: el final del día y el principio.
 */
function descomponer(inicio: number, fin: number): Intervalo[] {
  if (inicio < fin) return [{ desde: inicio, hasta: fin }];

  return [
    { desde: inicio, hasta: MINUTOS_POR_DIA },
    { desde: 0, hasta: fin },
  ];
}

/** Intersección de intervalos semiabiertos. */
function seCortan(uno: Intervalo, otro: Intervalo): boolean {
  return uno.desde < otro.hasta && otro.desde < uno.hasta;
}

function aMinutos(hora: string): number {
  const [horas, minutos] = hora.split(':').map(Number);
  return horas * MINUTOS_POR_HORA + minutos;
}

function institucional(hora: string): string {
  return hora.replace(':', 'H');
}

function exigirFormato(hora: string, cual: string): void {
  if (!PATRON_HORA_OPERATIVA.test(hora)) {
    throw new ValidacionError(
      `La hora ${cual} debe ser una hora en punto o y media, escrita como HH:MM. Recibido: «${hora}».`,
      { hora },
    );
  }
}

/**
 * La franja llega de los parámetros de política, que ya la validan al guardarse. Se
 * comprueba igualmente: si alguna vez llegara mal, el operativo dejaría de ser
 * nocturno en silencio y el condicionante de conductor no se aplicaría.
 */
function exigirFormatoDeFranja(franja: FranjaNocturna): void {
  const patronLibre = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;

  if (!patronLibre.test(franja.inicio) || !patronLibre.test(franja.fin)) {
    throw new ValidacionError(
      'La franja nocturna configurada no tiene un horario válido. Revise los parámetros FRANJA_NOCTURNA_INICIO y FRANJA_NOCTURNA_FIN.',
      { franja },
    );
  }
}
