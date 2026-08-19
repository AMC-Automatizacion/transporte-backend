/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Datos iniciales
 * Archivo: seed.ts
 * Responsabilidad: Cargar los catálogos institucionales de forma idempotente.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-08-05
 *
 * IDEMPOTENTE: se ejecuta varias veces sin duplicar, mediante `upsert` con la clave
 * natural. Ver docs/IMPLEMENTATION_GUIDE.md §14.5.
 *
 * REGLA QUE RIGE ESTE ARCHIVO: los datos maestros que el negocio no ha entregado
 * NO se inventan. Los catálogos bloqueados quedan sin cargar y el script informa al
 * terminar cuáles son y qué pendiente los bloquea. Completarlos con un valor
 * razonable destruiría el trabajo de cinco fases de análisis, cuyo valor está en
 * distinguir lo acordado de lo supuesto.
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { PrismaClient, RolDepartamental, TipoParametro, TipoVentana } from '@prisma/client';

const prisma = new PrismaClient();

/** Estructura del insumo extraído de la Hoja2 del libro aprobado. */
interface FormularioInsumo {
  numero: number;
  codigo: string;
  nombre: string;
  colorFondo: string;
  colorNombre: string;
  rolDueno: string;
  politicaVehiculo: string;
  condicionanteNocturno: boolean;
  prefijos: string[];
  zonales: string[];
  puntosEncuentro: string[];
  tiposControl: string[];
  instituciones: string[];
  listasPersonal: string[];
}

interface Insumo {
  fuente: string;
  advertencia: string;
  formularios: FormularioInsumo[];
}

/** Valor del catálogo que habilita la captura de texto libre. No es una fila. */
const OPCION_CAPTURA_LIBRE = 'ADICIONALES';

/** Nombre de la zonal que designa el ámbito distrital y no una zona concreta. */
const AMBITO_DISTRITAL = 'DMQ';

const insumo: Insumo = JSON.parse(
  readFileSync(join(__dirname, 'insumos', 'catalogos-hoja2.json'), 'utf-8'),
) as Insumo;

/**
 * Cuenta del Cuadro de Colores, tal como la declara el insumo.
 *
 * `identificadorAd` es la llave con la que el canje de Auth resuelve la cuenta: debe
 * coincidir letra por letra con el `username` de Auth central.
 */
interface UsuarioInsumo {
  /**
   * Usuario de Auth central. NULO en los huecos que el insumo declara sin llenar: hay
   * una entrada por rol para que se vea qué falta, y se completa cuando el negocio
   * asigna el rol correspondiente en Auth.
   */
  identificadorAd: string | null;
  nombre: string;
  correo: string | null;
  rol: RolDepartamental;
  /**
   * Rol de Transporte que respalda esta cuenta en Auth central, para dejar rastro.
   *
   * NO LO LEE NINGUNA LÓGICA, y no puede: el canje no transmite el rol elegido, así que
   * el módulo no tiene forma de comprobarlo. Está aquí como evidencia de dónde salió la
   * decisión, que es lo que distingue lo acordado de lo supuesto.
   */
  rolAuth: string | null;
  /**
   * Cédula de la ficha de personal que corresponde a esta cuenta, o nula.
   *
   * SE DECLARA POR CÉDULA Y NO POR IDENTIFICADOR porque `func_id` es una clave sustituta
   * que cambia entre ambientes: el mismo insumo debe servir en desarrollo y en
   * producción. La cédula es la clave natural de la persona.
   *
   * Nula en los perfiles que no salen a operativos —Dirección y administración—, tal
   * como declara el comentario de `func_id` en el esquema. Sin este enlace,
   * `GET /ordenes-servicio/mias` responde que la cuenta no tiene ficha asociada, que es
   * la mitad de F-02.
   */
  funcionarioCedula: string | null;
  confirmado: boolean;
  confirmadoPor: string | null;
  nota: string;
}

const usuariosInsumo: { usuarios: UsuarioInsumo[] } = JSON.parse(
  readFileSync(join(__dirname, 'insumos', 'usuarios-cuadro.json'), 'utf-8'),
) as { usuarios: UsuarioInsumo[] };

/**
 * ═══════════════════════════════════════════════════════════════════════════════
 * LA BASE DE PRUEBAS NO RECIBE LOS NUEVE FORMULARIOS, Y NO ES UN CAPRICHO.
 *
 * `ck_formulario_numero` acota el número **entre 1 y 9**: hay exactamente nueve
 * casilleros, y son los del negocio. Las suites de integración crean los suyos dentro de
 * ese mismo rango, así que sembrar el catálogo institucional en su base las dejaría sin
 * ninguno libre.
 *
 * Se decide por el NOMBRE de la base y no por una variable de entorno a propósito: una
 * bandera que hay que acordarse de pasar se olvida, y olvidarla aquí significa dejar la
 * suite de integración en rojo sin entender por qué.
 * ═══════════════════════════════════════════════════════════════════════════════
 */
const BASE_DE_PRUEBAS = 'transportedb_pruebas';

function esBaseDePruebas(): boolean {
  const url = process.env.DATABASE_URL;
  if (!url) return false;

  try {
    return new URL(url).pathname === `/${BASE_DE_PRUEBAS}`;
  } catch {
    return false;
  }
}

/** Une los valores de un catálogo a lo largo de los nueve formularios, sin repetir. */
function unirCatalogo(campo: keyof FormularioInsumo): string[] {
  const valores = insumo.formularios.flatMap(
    (formulario) => formulario[campo] as string[],
  );
  return [...new Set(valores)];
}

/**
 * Deriva un código técnico estable a partir de la denominación oficial.
 * Es normalización, no inferencia de negocio: el código no aporta información
 * que no esté ya en el nombre, y sirve de clave natural para el `upsert`.
 */
function codigoDesdeNombre(nombre: string): string {
  return sinAcentos(nombre)
    .replace(/^Zonal\s+/i, '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

/** Retira las marcas diacríticas. Escapadas a propósito: escribirlas literalmente
 *  hace el patrón dependiente de la codificación del archivo. */
function sinAcentos(texto: string): string {
  return texto.normalize('NFD').replace(/\p{Diacritic}/gu, '');
}

/**
 * Detecta valores de catálogo que solo difieren en mayúsculas o acentos. No los
 * fusiona: unificarlos sería una decisión de negocio. La normalización de catálogos
 * corresponde al Gestor de Calidad. Se informan para que sean visibles.
 */
function detectarCasiDuplicados(valores: string[]): string[][] {
  const grupos = new Map<string, string[]>();
  for (const valor of valores) {
    const clave = sinAcentos(valor).toUpperCase().replace(/\s+/g, ' ').trim();
    grupos.set(clave, [...(grupos.get(clave) ?? []), valor]);
  }
  return [...grupos.values()].filter((grupo) => grupo.length > 1);
}

/**
 * RN-36, RN-25, RN-37, RN-59, RN-57, RN-43 y RN-24.
 * Los ocho umbrales de política institucional. Las policies LEEN estos valores;
 * nunca una constante literal. Fuente: docs/IMPLEMENTATION_GUIDE.md §5.2.
 *
 * PV-06: los valores iniciales son provisionales. Los fija la Dirección y se ajustan
 * sin desplegar código.
 */
const PARAMETROS: {
  clave: string;
  valor: string;
  tipo: TipoParametro;
  descripcion: string;
  unidad: string | null;
  minimo: string | null;
  maximo: string | null;
}[] = [
  {
    clave: 'JORNADA_MAXIMA_HORAS',
    valor: '12',
    tipo: TipoParametro.DECIMAL,
    descripcion:
      'RN-36. Horas máximas que una persona puede acumular en una jornada. Las fuentes describen dieciséis horas como la situación a evitar.',
    unidad: 'horas',
    minimo: '8',
    maximo: '16',
  },
  {
    clave: 'TOPE_SALIDAS_PESADAS',
    valor: '3',
    tipo: TipoParametro.ENTERO,
    descripcion:
      'RN-25. Máximo de salidas nocturnas o de fin de semana por persona en el período de cómputo.',
    unidad: 'salidas',
    minimo: '1',
    maximo: '6',
  },
  {
    clave: 'PERIODO_COMPUTO_SALIDAS',
    valor: 'MENSUAL',
    tipo: TipoParametro.TEXTO,
    descripcion:
      'RN-37. Período sobre el que se cuenta el tope de salidas pesadas. Valores: SEMANAL, QUINCENAL, MENSUAL.',
    unidad: null,
    minimo: null,
    maximo: null,
  },
  {
    clave: 'HORA_CIERRE_DEPARTAMENTAL',
    valor: '15:00',
    tipo: TipoParametro.TEXTO,
    descripcion:
      'RN-59. Hora de cierre de la carga departamental. PV-06: las fuentes indican 14H00 en una sesión y 15H00 en otra, ambas del mismo interlocutor.',
    unidad: null,
    minimo: null,
    maximo: null,
  },
  {
    clave: 'HORA_LIMITE_CUADRO',
    valor: '16:30',
    tipo: TipoParametro.TEXTO,
    descripcion:
      'RN-57. Hora a la que el cuadro debe estar cerrado y disponible.',
    unidad: null,
    minimo: null,
    maximo: null,
  },
  {
    clave: 'FRANJA_NOCTURNA_INICIO',
    valor: '20:00',
    tipo: TipoParametro.TEXTO,
    descripcion:
      'RN-43. Inicio de la franja nocturna que activa el condicionante de conductor.',
    unidad: null,
    minimo: null,
    maximo: null,
  },
  {
    clave: 'FRANJA_NOCTURNA_FIN',
    valor: '05:00',
    tipo: TipoParametro.TEXTO,
    descripcion: 'RN-43. Fin de la franja nocturna.',
    unidad: null,
    minimo: null,
    maximo: null,
  },
  {
    clave: 'DIAS_DESCANSO_PATRULLA',
    valor: '1',
    tipo: TipoParametro.ENTERO,
    descripcion:
      'RN-24. Días sin patrulla tras haber salido en patrulla. Protege el descanso del personal.',
    unidad: 'días',
    minimo: '1',
    maximo: '3',
  },
];

/**
 * RN-56 y RN-59. Una ventana por rol.
 *
 * La hora de apertura queda NULA en los departamentales: las fuentes solo definen la
 * hora de CIERRE. Nulo significa «sin restricción de apertura», que es lo que las
 * fuentes permiten afirmar.
 *
 * DIRECTOR y ADMINISTRADOR quedan INACTIVOS: ninguna fuente define su ventana, y
 * desactivarla es no restringir. Ver el pendiente D-08 del análisis.
 */
const VENTANAS: {
  rol: RolDepartamental;
  tipo: TipoVentana;
  horaApertura: string | null;
  horaCierre: string | null;
  mensajeCierre: string;
  activo: boolean;
}[] = [
  {
    rol: RolDepartamental.DMIP_OPERATIVOS,
    tipo: TipoVentana.DIARIO,
    horaApertura: null,
    horaCierre: '15:00',
    mensajeCierre:
      'La ventana de carga de su departamento cerró a las 15H00. Vuelve a abrirse mañana.',
    activo: true,
  },
  {
    rol: RolDepartamental.DMIP_INSPECCIONES,
    tipo: TipoVentana.DIARIO,
    horaApertura: null,
    horaCierre: '15:00',
    mensajeCierre:
      'La ventana de carga de su departamento cerró a las 15H00. Vuelve a abrirse mañana.',
    activo: true,
  },
  {
    rol: RolDepartamental.DMIT_INSTRUCTOR,
    tipo: TipoVentana.DIARIO,
    horaApertura: null,
    horaCierre: '15:00',
    mensajeCierre:
      'La ventana de carga de su departamento cerró a las 15H00. Vuelve a abrirse mañana.',
    activo: true,
  },
  {
    rol: RolDepartamental.DAF,
    tipo: TipoVentana.DIARIO,
    horaApertura: '15:00',
    horaCierre: '16:30',
    mensajeCierre:
      'La ventana de asignación de transporte va de 15H00 a 16H30. Fuera de ese intervalo no se puede asignar conductor ni vehículo.',
    activo: true,
  },
  {
    rol: RolDepartamental.DIRECTOR,
    tipo: TipoVentana.DIARIO,
    horaApertura: null,
    horaCierre: null,
    mensajeCierre:
      'Sin restricción horaria. Ninguna fuente define una ventana para la Dirección.',
    activo: false,
  },
  {
    rol: RolDepartamental.ADMINISTRADOR,
    tipo: TipoVentana.DIARIO,
    horaApertura: null,
    horaCierre: null,
    mensajeCierre:
      'Sin restricción horaria. Ninguna fuente define una ventana para la administración.',
    activo: false,
  },
];

/** Catálogos que no se pueden cargar, con el pendiente que los bloquea. */
const BLOQUEADOS: { catalogo: string; pendiente: string; motivo: string }[] = [
  {
    catalogo: 'Prefijos de identificador de los formularios 2, 5, 6, 7 y 8',
    pendiente: 'PV-27',
    motivo:
      'Se sembraron los prefijos del insumo, pero ninguno queda marcado como predeterminado: falta el criterio de selección por área. Registrar un operativo en esos cinco se detiene con un mensaje que nombra el formulario. Los formularios 1, 3, 4 y 9 tienen un solo prefijo y funcionan.',
  },
  {
    catalogo: 'Puntos de encuentro (67 en el insumo)',
    pendiente: 'PV-01',
    motivo:
      'Cada punto pertenece a una zonal y zona_id es obligatoria, pero la Hoja2 lista zonales y puntos en columnas paralelas, sin relación entre ellas. Se cargan desde la pantalla P-08.',
  },
  {
    catalogo: 'Delimitación de puntos por formulario',
    pendiente: 'PV-01',
    motivo:
      't_formulario_punto depende de que existan los puntos. Los tipos de control y las instituciones SÍ quedaron delimitados.',
  },
  {
    catalogo: 'Personal',
    pendiente: 'PV-02',
    motivo:
      'Falta la base certificada con teléfono y tipo de contrato. Sin el tipo de contrato, RN-26 no se puede evaluar.',
  },
  {
    catalogo: 'Conductores y vehículos',
    pendiente: 'PV-03',
    motivo: 'El catálogo debe solicitarse a la DAF.',
  },
];

/**
 * ═══════════════════════════════════════════════════════════════════════════════
 * PV-26 · QUÉ FORMULARIOS SON PATRULLA. **Decidido por el Product Owner el 2026-08-07.**
 *
 * NO es una deducción del nombre. El análisis advertía expresamente que deducirlo del
 * nombre «es exactamente la inferencia que el proyecto prohíbe», y tenía razón: el
 * formulario 9 no se llama patrulla y sí lo es, mientras que el 2, el 7 y el 8 tampoco se
 * llaman así y tampoco lo son.
 *
 * El caso que estuvo en duda fue el **4**: lleva «Patrulla» en el nombre pero su personal
 * —Instrucción y Unidad de Operativos— no es la composición que RN-31 atribuye a las
 * patrullas. Se preguntó de forma explícita y la respuesta fue que **sí cuenta**.
 *
 * De esta columna depende RN-24: quien salió en cualquiera de estos formularios no puede
 * salir en ninguno de ellos durante los días que fije `DIAS_DESCANSO_PATRULLA`. El bloqueo
 * es **cruzado entre formularios**, no «no repetir el mismo».
 * ═══════════════════════════════════════════════════════════════════════════════
 */
const ES_PATRULLA: Record<number, boolean> = {
  1: false, // Operativos de control fijos
  2: false, // Control de punto de mando operativo (PMO)
  3: false, // Operativos de control limpiaparabrisas
  4: true, //  Patrulla ECU diurna
  5: true, //  Patrulla reacción diurna (UIG-UIT)
  6: true, //  Patrulla reacción nocturna
  7: false, // Operativo DMIT
  8: false, // Inspecciones técnicas y generales
  9: true, //  Operativo de control AMC-CBQ
};

/**
 * RN-20. Si un catálogo del formulario ofrece la opción ADICIONALES.
 *
 * SE LEE DEL INSUMO, NO DE UNA LISTA ESCRITA A MANO. Hasta el 2026-08-11 había un
 * `Set([2, 8])` mantenido a mano y una sola columna para los dos catálogos, y de ahí
 * salió el defecto: la interfaz ofrecía captura libre del punto de encuentro, que el
 * insumo no contempla en ninguno de los nueve formularios.
 *
 * Preguntárselo al insumo elimina la posibilidad de que las dos versiones se separen:
 * si mañana el libro aprobado añade ADICIONALES a otro catálogo, la semilla lo recoge
 * sin que nadie tenga que acordarse de actualizar una lista.
 */
const ofreceCapturaLibre = (valores: string[]): boolean =>
  valores.includes(OPCION_CAPTURA_LIBRE);

/**
 * PER-06 y PV-09. El único formulario compartido es el 6: el DMIT participa con cupo de
 * personal pero no registra operativos. El cupo de una persona es provisional (PV-09) y
 * se ajusta sin desplegar, porque es una columna.
 */
const COMPARTIDOS: Record<
  number,
  { rol: RolDepartamental; cupo: number; areaCompartida: string }
> = {
  6: {
    rol: RolDepartamental.DMIT_INSTRUCTOR,
    cupo: 1,
    areaCompartida: 'INSTRUCCION',
  },
};

/**
 * Traducción de las listas de personal del insumo al enumerado `e_area_personal`.
 *
 * Es una traducción, no una inferencia de negocio: el enumerado contiene GENERAL,
 * TECNICO, INSTRUCCION y OPERATIVOS, y las listas se llaman «Inspectores Generales»,
 * «Inspectores Técnicos», «Instrucción» y «operativos». Se compara sin acentos ni
 * mayúsculas porque el insumo escribe la misma lista de tres formas distintas
 * —«Personal de Instrucción», «Personal de instrucción», «Personal de INSTRUCCIÓN»—.
 *
 * Si alguna correspondencia estuviera mal, el efecto es que el formulario admitiría o
 * rechazaría el área equivocada al asignar personal (M-15). Se corrige aquí, en un
 * solo sitio.
 */
const AREA_POR_LISTA: { patron: string; area: string }[] = [
  { patron: 'inspectores generales', area: 'GENERAL' },
  { patron: 'inspectores tecnicos', area: 'TECNICO' },
  { patron: 'instruccion', area: 'INSTRUCCION' },
  { patron: 'operativos', area: 'OPERATIVOS' },
];

function areaDeLista(lista: string): string | null {
  // Se reutiliza `sinAcentos`, que ya existe en este archivo para normalizar cat\u00e1logos.
  const limpio = sinAcentos(lista).toLowerCase();
  // El orden importa: «Inspectores Generales» contiene «generales», no «operativos»,
  // pero «Personal de la Unidad de Operativos» sí contiene «operativos». Las dos
  // entradas más específicas van primero.
  return AREA_POR_LISTA.find((fila) => limpio.includes(fila.patron))?.area ?? null;
}

/**
 * PV-25 · Color del texto sobre el banner, calculado por luminancia relativa WCAG.
 *
 * El insumo no trae `form_color_acento` y la columna es obligatoria. La pantalla P-04 ya
 * resolvió el problema de fondo —elige blanco o negro por luminancia, en
 * `utils/banner.util.ts`— y M-25 documentó que ese cálculo es exactamente lo que un
 * «color complementario del banner» significaría. Aquí se guarda el mismo resultado, de
 * modo que la columna deja de ser un relleno arbitrario y pasa a tener el valor correcto.
 *
 * **Sigue abierto** si la Dirección quiere apartarse del cálculo en algún formulario.
 */
function acentoLegibleSobre(colorFondo: string): string {
  const hex = colorFondo.trim().replace(/^#/, '');
  if (!/^[0-9a-fA-F]{6}$/.test(hex)) return '#FFFFFF';

  const canales = [0, 2, 4].map((inicio) => {
    const proporcion = parseInt(hex.slice(inicio, inicio + 2), 16) / 255;
    return proporcion <= 0.03928
      ? proporcion / 12.92
      : Math.pow((proporcion + 0.055) / 1.055, 2.4);
  });

  const luminancia =
    0.2126 * canales[0] + 0.7152 * canales[1] + 0.0722 * canales[2];

  return luminancia > 0.179 ? '#000000' : '#FFFFFF';
}

/**
 * Los nueve formularios. RN-15 y RN-16.
 *
 * Se siembran junto con sus prefijos, sus áreas de personal y la delimitación de tipos de
 * control e instituciones. **No** se siembran los puntos de encuentro ni su delimitación:
 * dependen de PV-01, que sigue abierto, y se cargan desde la pantalla P-08.
 */
async function sembrarFormularios(): Promise<{
  formularios: number;
  prefijos: number;
  areas: number;
  vinculos: number;
}> {
  let prefijos = 0;
  let areas = 0;
  let vinculos = 0;

  for (const fuente of insumo.formularios) {
    const compartido = COMPARTIDOS[fuente.numero];

    const formulario = await prisma.formulario.upsert({
      where: { numero: fuente.numero },
      update: {
        codigo: fuente.codigo,
        nombre: fuente.nombre,
        colorFondo: fuente.colorFondo,
        colorAcento: acentoLegibleSobre(fuente.colorFondo),
        colorNombre: fuente.colorNombre,
        rolDueno: fuente.rolDueno as RolDepartamental,
        rolCompartido: compartido?.rol ?? null,
        cupoCompartido: compartido?.cupo ?? null,
        politicaVehiculo:
          fuente.politicaVehiculo as 'NO_APLICA' | 'CONDICIONAL' | 'REQUERIDO' | 'OBLIGATORIO',
        condicionanteNoct: fuente.condicionanteNocturno,
        esPatrulla: ES_PATRULLA[fuente.numero],
        capturaLibrePunto: ofreceCapturaLibre(fuente.puntosEncuentro),
        capturaLibreTipo: ofreceCapturaLibre(fuente.tiposControl),
        orden: fuente.numero,
      },
      create: {
        numero: fuente.numero,
        codigo: fuente.codigo,
        nombre: fuente.nombre,
        colorFondo: fuente.colorFondo,
        colorAcento: acentoLegibleSobre(fuente.colorFondo),
        colorNombre: fuente.colorNombre,
        rolDueno: fuente.rolDueno as RolDepartamental,
        rolCompartido: compartido?.rol ?? null,
        cupoCompartido: compartido?.cupo ?? null,
        politicaVehiculo:
          fuente.politicaVehiculo as 'NO_APLICA' | 'CONDICIONAL' | 'REQUERIDO' | 'OBLIGATORIO',
        condicionanteNoct: fuente.condicionanteNocturno,
        esPatrulla: ES_PATRULLA[fuente.numero],
        capturaLibrePunto: ofreceCapturaLibre(fuente.puntosEncuentro),
        capturaLibreTipo: ofreceCapturaLibre(fuente.tiposControl),
        orden: fuente.numero,
      },
    });

    // ── Prefijos. PV-27: se siembran todos y NINGUNO queda predeterminado.
    //
    // Con un solo prefijo el generador lo usa igual; con varios se detiene nombrando el
    // formulario, que es el comportamiento correcto mientras falte el criterio por área.
    // Marcar uno «por si acaso» produciría un código institucional que no significa lo
    // que aparenta.
    for (const prefijo of fuente.prefijos) {
      const existente = await prisma.formularioPrefijo.findFirst({
        where: { formularioId: formulario.id, prefijo },
      });
      if (!existente) {
        await prisma.formularioPrefijo.create({
          data: { formularioId: formulario.id, prefijo, areaAplica: null },
        });
      }
      prefijos += 1;
    }

    // ── Áreas de personal admitidas.
    for (const lista of fuente.listasPersonal) {
      const area = areaDeLista(lista);
      if (!area) continue;

      const esCompartida = compartido?.areaCompartida === area;

      await prisma.formularioArea.upsert({
        where: {
          formularioId_area: {
            formularioId: formulario.id,
            area: area as 'GENERAL' | 'TECNICO' | 'INSTRUCCION' | 'OPERATIVOS' | 'CCF',
          },
        },
        update: { esCompartida },
        create: {
          formularioId: formulario.id,
          area: area as 'GENERAL' | 'TECNICO' | 'INSTRUCCION' | 'OPERATIVOS' | 'CCF',
          esCompartida,
        },
      });
      areas += 1;
    }

    // ── Delimitación de tipos de control e instituciones. RN-16.
    for (const nombre of fuente.tiposControl) {
      if (nombre === OPCION_CAPTURA_LIBRE) continue;
      const tipo = await prisma.tipoControl.findUnique({ where: { nombre } });
      if (!tipo) continue;

      await prisma.formularioTipoControl.upsert({
        where: {
          formularioId_tipoId: { formularioId: formulario.id, tipoId: tipo.id },
        },
        update: {},
        create: { formularioId: formulario.id, tipoId: tipo.id },
      });
      vinculos += 1;
    }

    for (const sigla of fuente.instituciones) {
      const institucion = await prisma.institucion.findUnique({
        where: { sigla },
      });
      if (!institucion) continue;

      await prisma.formularioInstitucion.upsert({
        where: {
          formularioId_institucionId: {
            formularioId: formulario.id,
            institucionId: institucion.id,
          },
        },
        update: {},
        create: {
          formularioId: formulario.id,
          institucionId: institucion.id,
        },
      });
      vinculos += 1;
    }
  }

  return { formularios: insumo.formularios.length, prefijos, areas, vinculos };
}

async function sembrarParametros(): Promise<number> {
  for (const parametro of PARAMETROS) {
    await prisma.parametroPolitica.upsert({
      where: { clave: parametro.clave },
      update: {
        tipo: parametro.tipo,
        descripcion: parametro.descripcion,
        unidad: parametro.unidad,
        minimo: parametro.minimo,
        maximo: parametro.maximo,
      },
      create: parametro,
    });
  }
  return PARAMETROS.length;
}

async function sembrarVentanas(): Promise<number> {
  for (const ventana of VENTANAS) {
    await prisma.ventanaCarga.upsert({
      where: { rol: ventana.rol },
      update: {
        tipo: ventana.tipo,
        horaApertura: ventana.horaApertura,
        horaCierre: ventana.horaCierre,
        mensajeCierre: ventana.mensajeCierre,
        activo: ventana.activo,
      },
      create: ventana,
    });
  }
  return VENTANAS.length;
}

async function sembrarZonales(): Promise<number> {
  const nombres = unirCatalogo('zonales');
  let orden = 0;
  for (const nombre of nombres) {
    orden += 1;
    const codigo = codigoDesdeNombre(nombre);
    await prisma.zonal.upsert({
      where: { codigo },
      update: { nombre, esDmq: nombre === AMBITO_DISTRITAL, orden },
      create: { codigo, nombre, esDmq: nombre === AMBITO_DISTRITAL, orden },
    });
  }
  return nombres.length;
}

async function sembrarTiposControl(): Promise<number> {
  // RN-20: ADICIONALES no es un valor del catálogo sino la opción que habilita la
  // captura de texto libre, que el modelo resuelve con oper_tipo_libre.
  const nombres = unirCatalogo('tiposControl').filter(
    (nombre) => nombre !== OPCION_CAPTURA_LIBRE,
  );
  for (const nombre of nombres) {
    await prisma.tipoControl.upsert({
      where: { nombre },
      update: {},
      create: { nombre },
    });
  }
  return nombres.length;
}

async function sembrarInstituciones(): Promise<number> {
  const nombres = unirCatalogo('instituciones');
  for (const nombre of nombres) {
    // El insumo entrega una sola cadena por institución. La separación entre sigla
    // oficial y denominación completa la aporta el administrador desde la pantalla
    // de catálogos. Hasta entonces ambas conservan el valor de la fuente.
    await prisma.institucion.upsert({
      where: { sigla: nombre },
      update: { nombre },
      create: { sigla: nombre, nombre },
    });
  }
  return nombres.length;
}

/**
 * Cuentas del Cuadro de Colores.
 *
 * SOLO SE SIEMBRAN LAS CONFIRMADAS. Las demás se reportan al terminar, junto a los
 * catálogos bloqueados, y no se tocan. El motivo es el mismo que rige todo este
 * archivo, y aquí pesa más que en ningún catálogo: **`DIRECTOR` es el único rol que ve
 * la matriz consolidada entera**, y asignarlo a quien no corresponde reproduce la
 * filtración que originó este sistema. No es una decisión de desarrollo.
 *
 * Auth central NO puede aportar esta correspondencia: comprobado el 2026-08-17 contra
 * el servidor de desarrollo, sus 33 roles pertenecen a Timbre, IVs, Inspección, SIGOC,
 * Seguridades y Vehículos, y ninguno es del Cuadro de Colores.
 *
 * IDEMPOTENTE por `correo`, que es la única clave natural única de `t_usuario`.
 * `usua_identificador_ad` NO tiene restricción de unicidad en el esquema: ver el aviso
 * que emite esta función.
 */
async function sembrarUsuarios(): Promise<{
  sembrados: number;
  pendientes: UsuarioInsumo[];
  repetidos: string[];
  sinFicha: string[];
  incompletas: UsuarioInsumo[];
}> {
  // Una entrada confirmada SIN los datos de la cuenta es un error del insumo, no una
  // cuenta que sembrar: se aparta y se informa en lugar de fallar con un error de Prisma
  // que no diría de qué entrada se trata.
  const incompletas = usuariosInsumo.usuarios.filter(
    (usuario) =>
      usuario.confirmado &&
      (!usuario.identificadorAd || !usuario.correo),
  );

  const confirmados = usuariosInsumo.usuarios.filter(
    (usuario) => usuario.confirmado && usuario.identificadorAd && usuario.correo,
  );
  const pendientes = usuariosInsumo.usuarios.filter(
    (usuario) => !usuario.confirmado,
  );

  const sinFicha: string[] = [];

  for (const usuario of confirmados) {
    // La ficha se resuelve por cédula. Si el insumo declara una que no está en
    // `t_funcionario` NO se inventa el enlace: se deja nulo y se informa. Es la mitad de
    // F-02, y una cuenta sin ficha simplemente no puede consultar sus órdenes.
    let funcionarioId: number | null = null;
    if (usuario.funcionarioCedula) {
      const ficha = await prisma.funcionario.findUnique({
        where: { cedula: usuario.funcionarioCedula },
        select: { id: true },
      });
      if (ficha) {
        funcionarioId = ficha.id;
      } else {
        sinFicha.push(
          `${usuario.identificadorAd} · cédula ${usuario.funcionarioCedula}`,
        );
      }
    }

    const datos = {
      nombre: usuario.nombre,
      rol: usuario.rol,
      identificadorAd: usuario.identificadorAd,
      funcionarioId,
      activo: true,
    };

    await prisma.usuario.upsert({
      where: { correo: usuario.correo as string },
      update: datos,
      create: { correo: usuario.correo as string, ...datos },
    });
  }

  // Dos cuentas con el mismo identificador de Auth resolverían el ingreso a una u otra
  // sin criterio, porque la búsqueda del canje devuelve la primera. La base no lo
  // impide —`usua_identificador_ad` no es único— así que se comprueba aquí.
  const vistos = new Set<string>();
  const repetidos = new Set<string>();
  for (const usuario of confirmados) {
    const llave = (usuario.identificadorAd ?? '').toLowerCase();
    if (vistos.has(llave)) repetidos.add(usuario.identificadorAd ?? '');
    vistos.add(llave);
  }

  return {
    sembrados: confirmados.length,
    pendientes,
    repetidos: [...repetidos],
    sinFicha,
    incompletas,
  };
}

async function sembrar(): Promise<void> {
  /* eslint-disable no-console */
  console.log(`\nSemilla del Cuadro de Colores · fuente: ${insumo.fuente}\n`);

  const parametros = await sembrarParametros();
  const ventanas = await sembrarVentanas();
  const zonales = await sembrarZonales();
  const tipos = await sembrarTiposControl();
  const instituciones = await sembrarInstituciones();
  // Va después de tipos e instituciones: la delimitación por formulario los busca por
  // su nombre y necesita que ya existan.
  const formularios = esBaseDePruebas() ? null : await sembrarFormularios();
  // Las cuentas no se siembran en la base de pruebas: las suites de integración crean
  // las suyas y comparten la restricción de unicidad del correo.
  const usuarios = esBaseDePruebas() ? null : await sembrarUsuarios();

  console.log('CARGADO');
  console.log(`  ${parametros} parámetros de política`);
  console.log(`  ${ventanas} ventanas de carga`);
  console.log(`  ${zonales} zonales, incluido el ámbito distrital`);
  console.log(`  ${tipos} tipos de control`);
  console.log(`  ${instituciones} instituciones`);

  if (formularios) {
    console.log(`  ${formularios.formularios} formularios del cuadro`);
    console.log(`    ${formularios.prefijos} prefijos de identificador`);
    console.log(`    ${formularios.areas} áreas de personal admitidas`);
    console.log(`    ${formularios.vinculos} delimitaciones de catálogo`);
  } else {
    console.log(
      `\n  Base de pruebas (${BASE_DE_PRUEBAS}): NO se siembran los nueve formularios.`,
    );
    console.log(
      '  ck_formulario_numero solo admite del 1 al 9, y las suites de integración crean',
    );
    console.log('  los suyos en ese rango. Ver test/entorno-integracion.ts.');
  }

  // Se revisa lo que hay EN LA BASE, no solo el insumo: la unicidad de
  // t_tipo_control y t_institucion distingue mayúsculas y acentos, de modo que dos
  // escrituras de la misma cosa conviven como filas distintas. Cubre tanto la fuente
  // como lo que el administrador agregue después desde la pantalla de catálogos.
  const gruposTipos = detectarCasiDuplicados(
    (await prisma.tipoControl.findMany({ select: { nombre: true } })).map(
      (fila) => fila.nombre,
    ),
  );
  const gruposInstituciones = detectarCasiDuplicados(
    (await prisma.institucion.findMany({ select: { sigla: true } })).map(
      (fila) => fila.sigla,
    ),
  );
  const grupos = [...gruposTipos, ...gruposInstituciones];
  if (grupos.length > 0) {
    console.log('\nREQUIEREN NORMALIZACIÓN · valores que solo difieren en forma');
    for (const grupo of grupos) {
      console.log(`  · ${grupo.join('  |  ')}`);
    }
    console.log(
      '  No se fusionan: unificarlos es una decisión del Gestor de Calidad.',
    );
  }

  if (usuarios) {
    console.log(`  ${usuarios.sembrados} cuentas del cuadro`);

    if (usuarios.repetidos.length > 0) {
      console.log(
        '\nCUENTAS QUE COMPARTEN IDENTIFICADOR DE AUTH · el ingreso resolvería a una cualquiera',
      );
      for (const repetido of usuarios.repetidos) {
        console.log(`  · ${repetido}`);
      }
      console.log(
        '  `usua_identificador_ad` no es único en el esquema. Corrija el insumo.',
      );
    }

    if (usuarios.incompletas.length > 0) {
      console.log(
        '\nCUENTAS CONFIRMADAS SIN DATOS · NO se sembraron, y es un error del insumo',
      );
      for (const cuenta of usuarios.incompletas) {
        console.log(`  · ${cuenta.rol} · ${cuenta.nombre}`);
      }
      console.log(
        '  Una entrada marcada como confirmada necesita identificadorAd y correo.',
      );
    }

    if (usuarios.sinFicha.length > 0) {
      console.log(
        '\nCUENTAS CUYA CÉDULA NO ESTÁ EN t_funcionario · quedaron sin ficha',
      );
      for (const cuenta of usuarios.sinFicha) {
        console.log(`  · ${cuenta}`);
      }
      console.log(
        '  No podrán consultar sus órdenes de servicio hasta que la ficha exista (PV-02).',
      );
    }

    if (usuarios.pendientes.length > 0) {
      console.log('\nCUENTAS SIN CONFIRMAR · NO se sembraron');
      for (const pendiente of usuarios.pendientes) {
        const quien = pendiente.identificadorAd ?? 'sin asignar';
        console.log(
          `  · ${pendiente.rol} ← ${pendiente.rolAuth ?? 'sin rol en Auth'} · ${quien}`,
        );
        console.log(`      ${pendiente.nota}`);
      }
      console.log(
        '\n  Auth central YA tiene los seis roles de Transporte, creados el 2026-08-17 en',
      );
      console.log(
        '  el subsistema 11. La correspondencia está en `_correspondencia_con_auth` del',
      );
      console.log(
        '  insumo, y la entregó el negocio: no se infiere. Lo que falta es a QUIÉN se le',
      );
      console.log('  asigna cada uno.');
      console.log(
        '\n  Para confirmar una cuenta: asigne el rol en Auth, copie aquí el `username`',
      );
      console.log(
        '  en `identificadorAd` con su nombre y correo, y ponga "confirmado": true.',
      );
      console.log(
        '  `DIRECTOR` antes que ninguno: es el único que ve la matriz consolidada entera.',
      );
    }
  }

  console.log('\nNO CARGADO · pendiente de definición del negocio');
  for (const bloqueado of BLOQUEADOS) {
    console.log(`  · ${bloqueado.catalogo} [${bloqueado.pendiente}]`);
    console.log(`      ${bloqueado.motivo}`);
  }
  console.log(
    '\nEstos catálogos NO se completaron con valores supuestos, a propósito.',
  );
  console.log('Ver docs/PENDIENTES-VALIDACION.md.\n');

  // `ANALYZE` tras poblar los catálogos. Lo pide M-30, y el motivo es concreto: el
  // planificador de PostgreSQL decide con estadísticas, y sobre tablas recién pobladas
  // no tiene ninguna. Sin esto, las primeras consultas de la jornada —la matriz
  // consolidada recorre nueve formularios con su personal— se planifican como si cada
  // catálogo estuviera vacío, y eligen recorridos secuenciales sobre índices que sí
  // existen. Es barato, ocurre una vez y evita un «va lento el primer día» que después
  // nadie sabe explicar.
  await prisma.$executeRaw`ANALYZE`;
  console.log('Estadísticas del planificador actualizadas (ANALYZE).\n');
  /* eslint-enable no-console */
}

sembrar()
  .catch((error: unknown) => {
    /* eslint-disable-next-line no-console */
    console.error('La semilla falló:', error);
    process.exitCode = 1;
  })
  .finally(() => {
    void prisma.$disconnect();
  });
