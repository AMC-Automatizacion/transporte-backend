/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Personal elegible
 * Archivo: personal-elegible.service.spec.ts
 * Responsabilidad: Verificar el caso 4 del plan y lo que la respuesta NO contiene.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-08-05
 */

import {
  AreaPersonal,
  RolDepartamental,
  type Funcionario,
} from '@prisma/client';

import type { FormulariosService } from '../../configuracion/application/formularios.service';
import type { DisponibilidadService } from './disponibilidad.service';
import type { ElegibilidadService } from './elegibilidad.service';
import type { OcupacionDelDia } from '../infrastructure/elegibilidad.repository';
import type { FuncionariosService } from './funcionarios.service';
import {
  marcarSugeridos,
  PersonalElegibleService,
} from './personal-elegible.service';
import { aFechaUtc } from './reglas-personal';

const dia = (texto: string): Date => aFechaUtc(texto) as Date;

const persona = (
  id: number,
  area: AreaPersonal,
  apellidos: string,
): Funcionario =>
  ({
    id,
    cedula: `171003406${id}`,
    apellidos,
    nombres: 'NOMBRE',
    telefono: '98 514 4231',
    cargo: 'Inspector',
    area,
    jornadaLaboralId: 1,
    direccion: RolDepartamental.DMIP_INSPECCIONES,
    activo: true,
    creadoEn: new Date(),
    actualizadoEn: new Date(),
  }) as Funcionario;

const CANDIDATOS = [
  persona(1, AreaPersonal.GENERAL, 'BENAVIDES'),
  persona(2, AreaPersonal.TECNICO, 'SEGOVIA'),
  persona(3, AreaPersonal.GENERAL, 'YUNDA'),
];

/** Tres personas del mismo puesto: una sola cuota justa. */
const MISMO_PUESTO = [
  persona(1, AreaPersonal.GENERAL, 'BENAVIDES'),
  persona(2, AreaPersonal.GENERAL, 'SEGOVIA'),
  persona(3, AreaPersonal.GENERAL, 'YUNDA'),
];

const armar = (
  opciones: {
    areas?: AreaPersonal[];
    candidatos?: Funcionario[];
    ausentes?: number[];
    /** Identificadores en DESCANSO en la cobertura de Instrucción para la fecha. */
    enDescanso?: number[];
    /** `form_filtra_personal_por_rol`. Falso solo en el formulario de eventuales. */
    filtraPersonalPorRol?: boolean;
    /** Índice de carga/fatiga por persona, para las pruebas de sugerencia (advisory). */
    cargas?: Map<
      number,
      {
        indiceCarga: number;
        nivelFatiga: string;
        factores: string[];
        operativos?: number;
      }
    >;
    /** Banda relativa de la cuota justa para la señal de equidad (`EQUIDAD_MARGEN`). */
    margen?: number;
    /** Veredictos por lote, cuando la consulta lleva horario. */
    veredictos?: {
      funcionarioId: number;
      veredicto: { elegible: boolean; motivo?: string };
    }[];
    /** Dónde está cada persona ese día (2026-10-31). */
    ocupacion?: OcupacionDelDia[];
    /** Ids de los formularios que quien consulta puede ver (RN-48). */
    visibles?: number[];
  } = {},
) => {
  const {
    areas = [AreaPersonal.GENERAL, AreaPersonal.TECNICO],
    candidatos = CANDIDATOS,
    ausentes = [],
    enDescanso = [],
    filtraPersonalPorRol = true,
    cargas = new Map(),
    margen = 0.25,
    veredictos = [],
    ocupacion = [],
    visibles = [],
  } = opciones;
  const ocupacionDelDia = jest.fn().mockResolvedValue(ocupacion);

  const listarPorAreas = jest.fn().mockResolvedValue(candidatos);
  const calcularCargas = jest.fn().mockResolvedValue(cargas);
  const margenEquidad = jest.fn().mockResolvedValue(margen);
  // CARGA_OP_MEDIA / CARGA_OP_ALTA sembrados (2026-10-30): 0–1 Baja, 2 Media, 3 o más Alta.
  const umbralesCargaOperativos = jest
    .fn()
    .mockResolvedValue({ media: 2, alta: 3 });
  const verificarVarios = jest.fn().mockResolvedValue(veredictos);

  const servicio = new PersonalElegibleService(
    {
      obtenerPermitidos: jest
        .fn()
        .mockResolvedValue(visibles.map((id) => ({ formulario: { id } }))),
      obtenerDefinicion: jest.fn().mockResolvedValue({
        id: 8,
        codigo: 'INSP',
        esPatrulla: false,
        filtraPersonalPorRol,
        areas: areas.map((area) => ({ area, esCompartida: false })),
      }),
    } as unknown as FormulariosService,
    { listarPorAreas } as unknown as FuncionariosService,
    {
      ausentesEntre: jest.fn().mockResolvedValue(new Set(ausentes)),
    } as unknown as DisponibilidadService,
    {
      descansosEnFecha: jest.fn().mockResolvedValue(new Set(enDescanso)),
      calcularCargas,
      margenEquidad,
      umbralesCargaOperativos,
      verificarVarios,
      ocupacionDelDia,
    } as unknown as ElegibilidadService,
  );

  return { servicio, listarPorAreas, calcularCargas, ocupacionDelDia };
};

const CONSULTA = {
  formularioCodigo: 'INSP',
  desde: dia('2026-08-06'),
  hasta: dia('2026-08-06'),
};

describe('PersonalElegibleService', () => {
  it('devuelve el personal de las áreas que admite el formulario', async () => {
    const { servicio, listarPorAreas } = armar();

    const elegibles = await servicio.consultar(CONSULTA);

    expect(listarPorAreas).toHaveBeenCalledWith([
      AreaPersonal.GENERAL,
      AreaPersonal.TECNICO,
    ]);
    expect(elegibles).toHaveLength(3);
  });

  /**
   * PV-37, RESUELTO EL 2026-08-11. Esta prueba afirmaba lo contrario —«quien está de
   * vacaciones NO aparece en la lista»— y esa era precisamente la pérdida registrada: la
   * persona desaparecía sin explicación y había que llamar por teléfono para saber por
   * qué. Se conserva invertida para que conste que el cambio fue deliberado.
   */
  it('caso 4 del plan · quien está ausente aparece, marcado y con motivo', async () => {
    const { servicio } = armar({ ausentes: [2] });

    const candidatos = await servicio.consultar(CONSULTA);

    expect(candidatos.map((persona) => persona.id)).toEqual([1, 2, 3]);

    const ausente = candidatos.find((persona) => persona.id === 2);
    expect(ausente?.elegible).toBe(false);
    expect(ausente?.motivo).toContain('no está disponible');
  });

  it('el motivo de una ausencia NO dice cuál es: eso no se publica', async () => {
    // `ausentesEntre` entrega solo identificadores a propósito, para no exponer que
    // alguien está de reposo médico o de calamidad doméstica. El motivo aquí dice que
    // hay una ausencia, nunca su causa.
    const { servicio } = armar({ ausentes: [2] });

    const candidatos = await servicio.consultar(CONSULTA);
    const ausente = candidatos.find((persona) => persona.id === 2);

    for (const estado of [
      'VACACIONES',
      'PERMISO',
      'CALAMIDAD',
      'REPOSO',
      'MEDICO',
    ]) {
      expect(ausente?.motivo).not.toContain(estado);
    }
  });

  it('quien tiene descanso en la cobertura aparece, marcado y con motivo, sin horario', async () => {
    // El descanso es disponibilidad por día: se dice aunque la consulta no traiga horario.
    const { servicio } = armar({ enDescanso: [3] });

    const candidatos = await servicio.consultar(CONSULTA);
    const enDescanso = candidatos.find((persona) => persona.id === 3);

    expect(enDescanso?.elegible).toBe(false);
    expect(enDescanso?.motivo).toContain('descanso');
  });

  it('quien sí puede llega sin motivo, no con uno vacío', async () => {
    const { servicio } = armar();

    const [primero] = await servicio.consultar(CONSULTA);

    expect(primero.elegible).toBe(true);
    expect(primero.motivo).toBeNull();
  });

  it('LA RESPUESTA NO LLEVA CÉDULA NI TELÉFONO', async () => {
    const { servicio } = armar();

    const [primero] = await servicio.consultar(CONSULTA);

    expect(Object.keys(primero).sort()).toEqual([
      'apellidos',
      'area',
      'cargo',
      'elegible',
      'id',
      'motivo',
      'nombres',
      'operativosDelDia',
      'zonalId',
    ]);
    expect(JSON.stringify(primero)).not.toContain('98 514');
  });

  it('un formulario sin áreas declaradas devuelve lista vacía, no todo el personal', async () => {
    // Mismo criterio que los catálogos de M-07: devolverlo todo «mientras llega la
    // delimitación» ofrecería gente de otro departamento sin que nadie lo notara.
    const { servicio, listarPorAreas } = armar({ areas: [] });

    expect(await servicio.consultar(CONSULTA)).toEqual([]);
    expect(listarPorAreas).not.toHaveBeenCalled();
  });

  it('sin candidatos no consulta las ausencias', async () => {
    const { servicio } = armar({ candidatos: [] });

    expect(await servicio.consultar(CONSULTA)).toEqual([]);
  });

  it('si todos están ausentes, se devuelven todos con su motivo', async () => {
    // Antes la lista quedaba vacía y parecía que el formulario no tuviera personal. La
    // diferencia entre «no hay nadie» y «hoy no puede nadie» importa a quien arma el
    // cuadro: la primera es un error de configuración y la segunda, del calendario.
    const { servicio } = armar({ ausentes: [1, 2, 3] });

    const candidatos = await servicio.consultar(CONSULTA);

    expect(candidatos).toHaveLength(3);
    expect(candidatos.every((persona) => !persona.elegible)).toBe(true);
    expect(candidatos.every((persona) => persona.motivo !== null)).toBe(true);
  });
});

/**
 * ═══════════════════════════════════════════════════════════════════════════════
 * LA LISTA SE ACOTA TAMBIÉN AL DEPARTAMENTO QUE PREGUNTA. 2026-08-27.
 *
 * Hasta hoy esta consulta no sabía quién la hacía, y eso dejaba un hueco que se veía en
 * el 6 · REACN: el DMIT —que solo aporta personal de Instrucción— recibía en la lista a
 * inspectores generales y técnicos que el servidor le rechazaba al asignarlos. Ofrecer
 * lo que se va a rechazar es peor que no ofrecer nada: parece un fallo del sistema.
 *
 * SOLO SE ACOTA LA LISTA. Las reglas de escritura no cambian, así que lo ofrecido pasa a
 * ser un subconjunto de lo permitido y nadie se encuentra un 403 por algo que vio.
 * ═══════════════════════════════════════════════════════════════════════════════
 */
describe('PersonalElegibleService · el rol acota la lista', () => {
  const MIXTO = [AreaPersonal.INSTRUCCION, AreaPersonal.OPERATIVOS];

  it('la Unidad de Operativos solo recibe personal de su área', async () => {
    const { servicio, listarPorAreas } = armar({ areas: MIXTO });

    await servicio.consultar({
      ...CONSULTA,
      roles: [RolDepartamental.DMIP_OPERATIVOS],
    });

    expect(listarPorAreas).toHaveBeenCalledWith([AreaPersonal.OPERATIVOS]);
  });

  /**
   * ES LA QUE DISCRIMINA. La anterior pasaría con un filtro que devolviera siempre
   * `OPERATIVOS`; esta exige que lo devuelto dependa de **quién pregunta**, sobre el
   * mismo formulario y con las mismas áreas admitidas.
   */
  it('y el DMIT, sobre el mismo formulario, recibe la suya', async () => {
    const { servicio, listarPorAreas } = armar({ areas: MIXTO });

    await servicio.consultar({
      ...CONSULTA,
      roles: [RolDepartamental.DMIT_INSTRUCTOR],
    });

    expect(listarPorAreas).toHaveBeenCalledWith([AreaPersonal.INSTRUCCION]);
  });

  it('Inspecciones dispone de dos áreas, y recibe las dos', async () => {
    // TECNICO y GENERAL son los dos cuerpos de inspectores de la DMIP: el mapa no es
    // uno a uno, y un filtro que devolviera una sola área rompería aquí.
    const { servicio, listarPorAreas } = armar();

    await servicio.consultar({
      ...CONSULTA,
      roles: [RolDepartamental.DMIP_INSPECCIONES],
    });

    expect(listarPorAreas).toHaveBeenCalledWith([
      AreaPersonal.GENERAL,
      AreaPersonal.TECNICO,
    ]);
  });

  it('el formulario de eventuales no se acota, aunque venga el rol', async () => {
    // 7 · OPERATIVO DMIT. Su razón de ser es reunir gente de donde haga falta, y lo dice
    // el dato del formulario, no un código escrito en el servicio.
    const { servicio, listarPorAreas } = armar({
      areas: MIXTO,
      filtraPersonalPorRol: false,
    });

    await servicio.consultar({
      ...CONSULTA,
      roles: [RolDepartamental.DMIT_INSTRUCTOR],
    });

    expect(listarPorAreas).toHaveBeenCalledWith(MIXTO);
  });

  /**
   * ═══════════════════════════════════════════════════════════════════════════════
   * ESTA PRUEBA EXISTE POR UN DEFECTO EN PRODUCCIÓN. 2026-08-27.
   *
   * El filtro nació tomando **un solo rol**, `usuario.rol`, que la cadena de guardas
   * estrecha… salvo en este endpoint, que no declara `@Roles` y por tanto no lo estrecha
   * nadie: se queda en el primero que devolvió Auth.
   *
   * A quien tiene DMIT Instrucción **y** Administrador le llegaba a veces el segundo, que
   * no tiene área propia, y **el selector de personal aparecía vacío sin decir por qué**.
   * Se reportó desde la pantalla, no desde una prueba.
   * ═══════════════════════════════════════════════════════════════════════════════
   */
  it('un rol sin área no anula a los que sí la tienen', async () => {
    const { servicio, listarPorAreas } = armar({ areas: MIXTO });

    await servicio.consultar({
      ...CONSULTA,
      roles: [
        RolDepartamental.ADMINISTRADOR_DMIP,
        RolDepartamental.DMIT_INSTRUCTOR,
      ],
    });

    expect(listarPorAreas).toHaveBeenCalledWith([AreaPersonal.INSTRUCCION]);
  });

  it('y da igual el orden en que Auth los devuelva', async () => {
    // El orden de `sesion.roles` no lo decide este sistema. Si el filtro dependiera de
    // él, fallaría de forma intermitente, que es como se manifestó.
    const { servicio, listarPorAreas } = armar({ areas: MIXTO });

    await servicio.consultar({
      ...CONSULTA,
      roles: [
        RolDepartamental.DMIT_INSTRUCTOR,
        RolDepartamental.ADMINISTRADOR_DMIP,
      ],
    });

    expect(listarPorAreas).toHaveBeenCalledWith([AreaPersonal.INSTRUCCION]);
  });

  it('sin rol no se acota, que es como se comportaba antes', async () => {
    const { servicio, listarPorAreas } = armar({ areas: MIXTO });

    await servicio.consultar(CONSULTA);

    expect(listarPorAreas).toHaveBeenCalledWith(MIXTO);
  });

  it('sin área en común la lista sale vacía, y no se consulta al maestro', async () => {
    // Un formulario de solo Instrucción consultado por Inspecciones. La lista vacía se
    // ve y se pregunta; devolver a todo el mundo pasaría por buena.
    const { servicio, listarPorAreas } = armar({
      areas: [AreaPersonal.INSTRUCCION],
    });

    const elegibles = await servicio.consultar({
      ...CONSULTA,
      roles: [RolDepartamental.DMIP_INSPECCIONES],
    });

    expect(elegibles).toEqual([]);
    expect(listarPorAreas).not.toHaveBeenCalled();
  });
});

/**
 * ═══════════════════════════════════════════════════════════════════════════════
 * DOS SEÑALES ADVISORY DISTINTAS (FRMS / ISO 45001 + equidad de reparto). NINGUNA cambia `elegible`.
 *
 *   1) FATIGA (seguridad): `indiceCarga` + `nivelFatiga`, por umbrales ABSOLUTOS. El servicio COPIA
 *      el nivel que ya resolvió la política; no lo recalcula ni depende del grupo.
 *   2) EQUIDAD (reparto): `cuotaJusta` (media del grupo de elegibles), `desviacionCarga` y
 *      `nivelEquidad` (DEBAJO/EQUILIBRADO/ENCIMA). `sugerido` marca a los elegibles por DEBAJO de su
 *      parte. Un no elegible nunca se sugiere. Sin cargas, el contrato anterior queda intacto.
 * ═══════════════════════════════════════════════════════════════════════════════
 */
describe('PersonalElegibleService · señales de fatiga y equidad', () => {
  const carga = (
    indiceCarga: number,
    nivelFatiga: string,
    operativos?: number,
  ) => ({
    indiceCarga,
    nivelFatiga,
    factores: [],
    operativos,
  });

  it('la señal de FATIGA es ABSOLUTA: se respeta el nivel que trae la política, no se recalcula', async () => {
    // Cada quien conserva el nivel que `calcularCargas` resolvió por sus umbrales; el grupo no lo
    // altera. Es lo contrario al viejo semáforo por tercios, que lo recalculaba por posición.
    const { servicio } = armar({
      cargas: new Map([
        [1, carga(2, 'VERDE')],
        [2, carga(8, 'ROJO')],
        [3, carga(4, 'AMBAR')],
      ]),
    });

    const candidatos = await servicio.consultar(CONSULTA);
    const nivel = (id: number) =>
      candidatos.find((persona) => persona.id === id)?.nivelFatiga;

    expect(nivel(1)).toBe('VERDE');
    expect(nivel(2)).toBe('ROJO');
    expect(nivel(3)).toBe('AMBAR');
    expect(candidatos.find((persona) => persona.id === 2)?.indiceCarga).toBe(8);
  });

  it('la señal de EQUIDAD sitúa a cada persona frente a la cuota justa (media del grupo)', async () => {
    // Cargas {2, 8, 4} → cuota justa = 14/3 ≈ 4.7. Con margen 0.25 (banda [0.75, 1.25]·cuota):
    // 2 muy por debajo → DEBAJO; 8 muy por encima → ENCIMA; 4 dentro de la banda → EQUILIBRADO.
    // Los tres del MISMO puesto: desde el 2026-11-24 la cuota es por puesto.
    const { servicio } = armar({
      candidatos: MISMO_PUESTO,
      cargas: new Map([
        [1, carga(2, 'VERDE')],
        [2, carga(8, 'VERDE')],
        [3, carga(4, 'VERDE')],
      ]),
    });

    const candidatos = await servicio.consultar(CONSULTA);
    const persona = (id: number) => candidatos.find((quien) => quien.id === id);

    expect(persona(1)?.nivelEquidad).toBe('DEBAJO');
    expect(persona(2)?.nivelEquidad).toBe('ENCIMA');
    expect(persona(3)?.nivelEquidad).toBe('EQUILIBRADO');
    // La cuota es la misma para todos; la desviación es carga − cuota.
    expect(persona(1)?.cuotaJusta).toBe(4.7);
    expect(persona(2)?.desviacionCarga).toBe(3.3);
  });

  it('2026-11-24 · sin ningún elegible, la cuota sale de todos y cada uno trae su nivel (B9)', async () => {
    const { servicio } = armar({
      candidatos: MISMO_PUESTO,
      ausentes: [1, 2, 3],
      cargas: new Map([
        [1, carga(2, 'VERDE')],
        [2, carga(8, 'VERDE')],
        [3, carga(4, 'VERDE')],
      ]),
    });

    const candidatos = await servicio.consultar(CONSULTA);

    expect(candidatos.every((quien) => !quien.elegible)).toBe(true);
    expect(candidatos.map((quien) => quien.nivelEquidad)).toEqual([
      'DEBAJO',
      'ENCIMA',
      'EQUILIBRADO',
    ]);
    expect(candidatos[0].cuotaJusta).toBe(4.7);
  });

  it('2026-11-24 · la cuota es POR PUESTO y cuenta también a quien no es elegible (B1, D4)', async () => {
    // General: {2, 4} → cuota 3. Técnico: {10} → cuota 10. Una sola cuota habría dado 5,3.
    const { servicio } = armar({
      ausentes: [3],
      cargas: new Map([
        [1, carga(2, 'VERDE')],
        [2, carga(10, 'VERDE')],
        [3, carga(4, 'VERDE')],
      ]),
    });

    const candidatos = await servicio.consultar(CONSULTA);
    const persona = (id: number) => candidatos.find((quien) => quien.id === id);

    expect(persona(1)?.cuotaJusta).toBe(3);
    expect(persona(3)?.cuotaJusta).toBe(3);
    expect(persona(2)?.cuotaJusta).toBe(10);
    expect(persona(2)?.nivelEquidad).toBe('EQUILIBRADO');
    expect(persona(1)?.nivelEquidad).toBe('DEBAJO');
    expect(persona(3)?.nivelEquidad).toBe('ENCIMA');
  });

  it('2026-11-24 · banda ±20 %: 0,8 y 1,2 de la cuota son «en su parte»', async () => {
    // Cuota 10 (8 + 12 + 10); con margen 0.20, 8 y 12 quedan EQUILIBRADO; 7,9 sería DEBAJO.
    const { servicio } = armar({
      candidatos: MISMO_PUESTO,
      margen: 0.2,
      cargas: new Map([
        [1, carga(8, 'VERDE')],
        [2, carga(12, 'VERDE')],
        [3, carga(10, 'VERDE')],
      ]),
    });

    const candidatos = await servicio.consultar(CONSULTA);

    expect(candidatos.map((quien) => quien.nivelEquidad)).toEqual([
      'EQUILIBRADO',
      'EQUILIBRADO',
      'EQUILIBRADO',
    ]);
  });

  it('2026-11-24 · Aguirre (8,5) da el mismo estado con solo su puesto o con cuatro puestos', async () => {
    const operativos = [
      persona(11, AreaPersonal.OPERATIVOS, 'AGUIRRE'),
      persona(12, AreaPersonal.OPERATIVOS, 'YUNDA'),
      persona(13, AreaPersonal.OPERATIVOS, 'BAUTISTA'),
      persona(14, AreaPersonal.OPERATIVOS, 'ABAD'),
    ];
    const otros = [
      persona(21, AreaPersonal.GENERAL, 'CAIZA'),
      persona(22, AreaPersonal.TECNICO, 'LEMA'),
      persona(23, AreaPersonal.INSTRUCCION, 'ESCOBAR'),
    ];
    const cargas = new Map([
      [11, carga(8.5, 'VERDE')],
      [12, carga(8.5, 'VERDE')],
      [13, carga(11.5, 'VERDE')],
      [14, carga(16.5, 'VERDE')],
      [21, carga(0, 'VERDE')],
      [22, carga(4, 'VERDE')],
      [23, carga(4, 'VERDE')],
    ]);
    const nivelDeAguirre = async (candidatos: typeof operativos) => {
      const { servicio } = armar({
        candidatos,
        cargas,
        margen: 0.2,
        ausentes: [14],
      });
      const lista = await servicio.consultar(CONSULTA);
      return lista.find((quien) => quien.id === 11);
    };

    const enElUno = await nivelDeAguirre(operativos);
    const enElSiete = await nivelDeAguirre([...operativos, ...otros]);

    // Cuota de Operativos = 11,25 en los dos (Abad, ausente, también cuenta): 8,5 / 11,25 = 0,76.
    expect(enElUno?.cuotaJusta).toBe(11.3);
    expect(enElSiete?.cuotaJusta).toBe(enElUno?.cuotaJusta);
    expect(enElUno?.nivelEquidad).toBe('DEBAJO');
    expect(enElSiete?.nivelEquidad).toBe(enElUno?.nivelEquidad);
  });

  it('si todos cargan lo mismo, todos quedan EQUILIBRADO (barras del reparto)', async () => {
    // Cargas iguales → cada uno está en su cuota (ratio 1). No hay desbalance que repartir.
    const { servicio } = armar({
      cargas: new Map([
        [1, carga(5, 'VERDE')],
        [2, carga(5, 'VERDE')],
        [3, carga(5, 'VERDE')],
      ]),
    });

    const candidatos = await servicio.consultar(CONSULTA);

    expect(
      candidatos.every((persona) => persona.nivelEquidad === 'EQUILIBRADO'),
    ).toBe(true);
  });

  it('un NO elegible nunca es sugerido, aunque tenga menos operativos que nadie', async () => {
    // El ausente 1 no tiene operativos, pero no puede salir: no se sugiere ni cuenta para el mínimo.
    const { servicio } = armar({
      ausentes: [1],
      cargas: new Map([
        [1, carga(0, 'VERDE', 0)],
        [2, carga(10, 'VERDE', 1)],
        [3, carga(20, 'ROJO', 3)],
      ]),
    });

    const candidatos = await servicio.consultar(CONSULTA);
    const ausente = candidatos.find((persona) => persona.id === 1);

    expect(ausente?.elegible).toBe(false);
    expect(ausente?.sugerido).not.toBe(true);
  });

  it('un elegible con fatiga ROJA sigue siendo elegible (no bloquea)', async () => {
    const { servicio } = armar({
      cargas: new Map([
        [1, carga(2, 'VERDE')],
        [2, carga(3, 'VERDE')],
        [3, carga(12, 'ROJO')],
      ]),
    });

    const candidatos = await servicio.consultar(CONSULTA);
    const rojo = candidatos.find((persona) => persona.id === 3);

    expect(rojo?.nivelFatiga).toBe('ROJO');
    expect(rojo?.elegible).toBe(true);
  });
});

describe('PersonalElegibleService · areasAsignables (alcance de los trámites, 2026-10-07)', () => {
  const formulario = (areas: AreaPersonal[], filtraPersonalPorRol = true) => ({
    filtraPersonalPorRol,
    areas: areas.map((area) => ({ area, esCompartida: false })),
  });

  const armarAlcance = (
    permitidos: {
      formulario: ReturnType<typeof formulario>;
      acceso: 'ESCRITURA' | 'COMPARTIDO' | 'LECTURA';
    }[],
  ) =>
    new PersonalElegibleService(
      {
        obtenerPermitidos: jest.fn().mockResolvedValue(permitidos),
      } as unknown as FormulariosService,
      {} as unknown as FuncionariosService,
      {} as unknown as DisponibilidadService,
      {} as unknown as ElegibilidadService,
    );

  it('une las áreas de los formularios que el rol escribe, recortadas a las suyas', async () => {
    const servicio = armarAlcance([
      {
        formulario: formulario([AreaPersonal.GENERAL, AreaPersonal.TECNICO]),
        acceso: 'ESCRITURA',
      },
      {
        formulario: formulario([AreaPersonal.OPERATIVOS]),
        acceso: 'ESCRITURA',
      },
    ]);

    const areas = await servicio.areasAsignables([
      RolDepartamental.DMIP_INSPECCIONES,
    ]);

    expect(areas.sort()).toEqual(
      [AreaPersonal.GENERAL, AreaPersonal.TECNICO].sort(),
    );
  });

  it('un formulario solo en LECTURA no da alcance', async () => {
    const servicio = armarAlcance([
      {
        formulario: formulario([AreaPersonal.GENERAL]),
        acceso: 'LECTURA',
      },
    ]);

    expect(
      await servicio.areasAsignables([RolDepartamental.DMIP_INSPECCIONES]),
    ).toEqual([]);
  });

  it('un formulario que no filtra por rol da todas sus áreas', async () => {
    const servicio = armarAlcance([
      {
        formulario: formulario([AreaPersonal.GENERAL], false),
        acceso: 'COMPARTIDO',
      },
    ]);

    expect(
      await servicio.areasAsignables([RolDepartamental.DMIT_INSTRUCTOR]),
    ).toEqual([AreaPersonal.GENERAL]);
  });
});

describe('PersonalElegibleService · carga por OPERATIVOS y «Sugerido» (2026-10-30)', () => {
  /** El caso real del 30-oct: los seis de la Unidad de Operativos y sus operativos de la semana. */
  const SEIS = [
    persona(161, AreaPersonal.OPERATIVOS, 'BAUTISTA'),
    persona(162, AreaPersonal.OPERATIVOS, 'BOLANOS'),
    persona(221, AreaPersonal.OPERATIVOS, 'AGUIRRE'),
    persona(176, AreaPersonal.OPERATIVOS, 'VELASQUEZ'),
    persona(224, AreaPersonal.OPERATIVOS, 'ABAD'),
    persona(193, AreaPersonal.OPERATIVOS, 'YUNDA'),
  ];
  const carga = (operativos: number, indiceCarga: number) => ({
    indiceCarga,
    nivelFatiga: 'ROJO',
    factores: [],
    operativos,
  });
  const CARGAS_REALES = new Map([
    [161, carga(2, 16.5)],
    [162, carga(2, 16.5)],
    [221, carga(2, 17)],
    [176, carga(3, 25)],
    [224, carga(3, 25.5)],
    [193, carga(4, 36)],
  ]);

  it('caso real: 2 op. es Media y Sugerido; 3 o más es Alta; la fatiga por horas sigue viajando aparte', async () => {
    const { servicio } = armar({
      areas: [AreaPersonal.OPERATIVOS],
      candidatos: SEIS,
      cargas: CARGAS_REALES,
    });

    const lista = await servicio.consultar(CONSULTA);
    const de = (id: number) => lista.find((p) => p.id === id);

    for (const id of [161, 162, 221]) {
      expect(de(id)).toMatchObject({
        nivelCarga: 'AMBAR',
        operativosAsignados: 2,
        sugerido: true,
      });
    }
    for (const id of [176, 224, 193]) {
      expect(de(id)).toMatchObject({ nivelCarga: 'ROJO', sugerido: false });
    }
    // El índice de horas no cambia: sigue ROJO para todos y desempata en la pantalla.
    expect(de(161)?.nivelFatiga).toBe('ROJO');
  });

  it('si hasta quien menos tiene está en Alta, nadie sale sugerido', async () => {
    const { servicio } = armar({
      areas: [AreaPersonal.OPERATIVOS],
      candidatos: SEIS.slice(3),
      cargas: CARGAS_REALES,
    });

    const lista = await servicio.consultar(CONSULTA);

    expect(lista.every((p) => p.nivelCarga === 'ROJO')).toBe(true);
    expect(lista.some((p) => p.sugerido)).toBe(false);
  });

  it('sin operativos se sugiere a todos los empatados en cero (Baja)', async () => {
    const { servicio } = armar({
      cargas: new Map([
        [1, carga(0, 0)],
        [2, carga(0, 0)],
        [3, carga(1, 8.5)],
      ]),
    });

    const lista = await servicio.consultar(CONSULTA);

    expect(lista.map((p) => [p.id, p.nivelCarga, p.sugerido])).toEqual([
      [1, 'VERDE', true],
      [2, 'VERDE', true],
      [3, 'VERDE', false],
    ]);
  });
});

describe('marcarSugeridos', () => {
  it('quien no trae conteo de operativos queda como estaba (contrato anterior)', () => {
    const sinCarga = {
      id: 1,
      apellidos: 'A',
      nombres: 'B',
      area: AreaPersonal.GENERAL,
      cargo: null,
      zonalId: null,
      elegible: true,
      motivo: null,
    };
    expect(marcarSugeridos([sinCarga])).toEqual([sinCarga]);
  });
});

/*
  DÓNDE MÁS ESTÁ ESE DÍA (2026-10-31): `operativosDelDia` en cada persona, de UNA consulta para toda
  la lista, sin el registro que se edita. RN-48: de un formulario ajeno, solo el horario.
*/
describe('PersonalElegibleService · operativos del día', () => {
  const fila = (
    funcionarioId: number,
    identificador: string,
    formularioId: number,
    horaInicio: string,
    horaFin: string,
  ): OcupacionDelDia => ({
    funcionarioId,
    identificador,
    formularioId,
    formularioNumero: formularioId,
    formularioCodigo: formularioId === 1 ? 'OCF' : 'PMO',
    horaInicio,
    horaFin,
    zonal: 'Zonal Calderón',
    punto: 'Estación Río Coca',
  });

  it('cada persona trae sus operativos del día, de una sola consulta y sin el registro que se edita', async () => {
    const { servicio, ocupacionDelDia } = armar({
      ocupacion: [fila(1, 'OCF-001-31-OCT-2026', 1, '08:00', '16:30')],
      visibles: [1],
    });

    const lista = await servicio.consultar({
      ...CONSULTA,
      roles: [RolDepartamental.DMIP_INSPECCIONES],
      excluirRegistro: 'registro-en-edicion',
    });

    expect(ocupacionDelDia).toHaveBeenCalledTimes(1);
    expect(ocupacionDelDia).toHaveBeenCalledWith(
      [1, 2, 3],
      CONSULTA.desde,
      'registro-en-edicion',
    );
    expect(lista.find((persona) => persona.id === 1)?.operativosDelDia).toEqual(
      [
        {
          ajeno: false,
          identificador: 'OCF-001-31-OCT-2026',
          formulario: { numero: 1, codigo: 'OCF' },
          horaInicio: '08:00',
          horaFin: '16:30',
          zonal: 'Zonal Calderón',
          punto: 'Estación Río Coca',
        },
      ],
    );
    expect(lista.find((persona) => persona.id === 2)?.operativosDelDia).toEqual(
      [],
    );
  });

  it('RN-48: de un formulario que el rol no ve, solo el horario', async () => {
    const { servicio } = armar({
      ocupacion: [fila(1, 'OCPMO-002-31-OCT-2026', 2, '18:00', '22:00')],
      visibles: [1],
    });

    const lista = await servicio.consultar({
      ...CONSULTA,
      roles: [RolDepartamental.DMIP_INSPECCIONES],
    });

    expect(lista.find((persona) => persona.id === 1)?.operativosDelDia).toEqual(
      [{ ajeno: true, horaInicio: '18:00', horaFin: '22:00' }],
    );
  });
});
