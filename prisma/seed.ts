/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Datos iniciales
 * Archivo: seed.ts
 * Responsabilidad: Cargar los catálogos institucionales de forma idempotente.
 * Desarrollador: Steven Matute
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
    catalogo: 'Los nueve formularios',
    pendiente: 'PV-25 y PV-26',
    motivo:
      'form_color_acento y form_es_patrulla son columnas obligatorias y el insumo no trae sus valores. De form_es_patrulla depende RN-24.',
  },
  {
    catalogo: 'Prefijos de identificador',
    pendiente: 'PV-27',
    motivo:
      'Falta el criterio de selección de prefijo por área en los formularios 5, 6, 7 y 8. Depende además de que existan los formularios.',
  },
  {
    catalogo: 'Áreas de personal admitidas por formulario',
    pendiente: 'PV-25 y PV-26',
    motivo: 'Depende de que existan los formularios.',
  },
  {
    catalogo: 'Puntos de encuentro (67 en el insumo)',
    pendiente: 'PV-01',
    motivo:
      'Cada punto pertenece a una zonal y zona_id es obligatoria, pero la Hoja2 lista zonales y puntos en columnas paralelas, sin relación entre ellas.',
  },
  {
    catalogo: 'Delimitación de catálogos por formulario',
    pendiente: 'PV-01, PV-25 y PV-26',
    motivo:
      'Las tres tablas puente dependen de que existan los formularios y los puntos.',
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

async function sembrar(): Promise<void> {
  /* eslint-disable no-console */
  console.log(`\nSemilla del Cuadro de Colores · fuente: ${insumo.fuente}\n`);

  const parametros = await sembrarParametros();
  const ventanas = await sembrarVentanas();
  const zonales = await sembrarZonales();
  const tipos = await sembrarTiposControl();
  const instituciones = await sembrarInstituciones();

  console.log('CARGADO');
  console.log(`  ${parametros} parámetros de política`);
  console.log(`  ${ventanas} ventanas de carga`);
  console.log(`  ${zonales} zonales, incluido el ámbito distrital`);
  console.log(`  ${tipos} tipos de control`);
  console.log(`  ${instituciones} instituciones`);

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
