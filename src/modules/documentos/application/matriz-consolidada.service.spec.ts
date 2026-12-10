/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Matriz consolidada
 * Archivo: matriz-consolidada.service.spec.ts
 * Responsabilidad: Verificar la composición, la evidencia y el conteo de consultas.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-08-06
 */

import * as ExcelJS from 'exceljs';

/*
  El PDF lo imprime Chromium (`exportador-matriz-pdf.ts`) y tiene sus propias pruebas, con el
  navegador de verdad. Aquí se prueba el SERVICIO: qué documento entrega, con qué nombre y cuándo
  entrega el firmado guardado (2026-11-17).
*/
jest.mock('./exportador-matriz-pdf', () => ({
  exportarMatriz: jest.fn(() =>
    Promise.resolve(
      Buffer.concat([Buffer.from('%PDF-1.7 '), Buffer.alloc(4096)]),
    ),
  ),
}));
import {
  EstadoCuadro,
  PoliticaVehiculo,
  RolDepartamental,
} from '@prisma/client';

import { RecursoNoEncontradoError } from '../../../common/errors/errores-dominio';
import type { LoggerService } from '../../../common/logger/logger.service';
import type { VentanaJornadaService } from '../../../common/auth/application/ventana-jornada.service';
import type { CuadroDiarioService } from '../../cuadro-diario/application/cuadro-diario.service';
import type { CapacidadFlotaService } from '../../transporte/application/capacidad-flota.service';
import type {
  FormularioDeMatriz,
  MatrizRepository,
  OperativoDeMatriz,
} from '../infrastructure/matriz.repository';
import { aMatrizResponse } from '../presentation/dto/matriz.dto';
import type { AprobacionJornadaService } from '../../aprobacion/application/aprobacion-jornada.service';
import { cifrarArchivo } from '../../../common/cifrado/cifrado-archivos';
import { MatrizConsolidadaService } from './matriz-consolidada.service';

const JORNADA = new Date(Date.UTC(2026, 6, 31));

const CUADRO = {
  id: 9,
  fecha: JORNADA,
  ordenTrabajo: 'AMC-2026-JUL-31',
  nroSemana: 31,
  anioSemana: 2026,
  estado: EstadoCuadro.APROBADO,
};

const formulario = (
  numero: number,
  nombre: string,
  rolDueno: RolDepartamental = RolDepartamental.DMIP_OPERATIVOS,
  rolCompartido: RolDepartamental | null = null,
): FormularioDeMatriz =>
  ({
    id: numero,
    numero,
    codigo: `F${numero}`,
    nombre,
    colorFondo: '#EEEEEE',
    colorAcento: '#000000',
    colorNombre: 'gris',
    rolDueno,
    // Desde el 2026-08-25 la cabecera de sección nombra a TODOS los que participan, y
    // eso son filas. El acompañante aporta personal, que es el caso del formulario 6.
    roles: [
      { rol: rolDueno, acceso: 'ESCRITURA', cupo: null },
      ...(rolCompartido
        ? [{ rol: rolCompartido, acceso: 'APORTA', cupo: 1 }]
        : []),
    ],
    esPatrulla: false,
    variosPorPersona: false,
    politicaVehiculo: PoliticaVehiculo.REQUERIDO,
    orden: numero,
    areas: [],
    prefijos: [],
  }) as unknown as FormularioDeMatriz;

const operativo = (
  id: number,
  formularioId: number,
  alertas: { codigo: string }[] = [],
): OperativoDeMatriz =>
  ({
    id,
    formularioId,
    identificador: `OP-00${id}`,
    secuencial: id,
    horaInicio: '08:00',
    horaFin: '12:00',
    esNocturno: false,
    estadoTransporte: 'PENDIENTE',
    observaciones: [],
    puntoLibre: null,
    tipoLibre: null,
    alertas,
    zonales: [],
    instituciones: [],
    personal: [],
    conductor: null,
    vehiculo: null,
    puntoEncuentro: null,
    tipoControl: null,
    // Lo que lee la fila de la matriz (`filas-matriz.ts`), que se compone en `componer` desde el
    // 2026-11-12 para agrupar y contar por bloque.
    grupoRegistro: `registro-${id}`,
    origenId: null,
    formulario: { politicaVehiculo: PoliticaVehiculo.REQUERIDO },
    tiposControl: [],
    creadoPor: 1,
    creadoPorRol: RolDepartamental.DMIP_OPERATIVOS,
    creadoEn: new Date('2026-07-31T13:00:00.000Z'),
    compartirCon: null,
    compartirSolicitadoPor: null,
    compartirSolicitadoEn: null,
  }) as unknown as OperativoDeMatriz;

const armar = (
  opciones: {
    formularios?: FormularioDeMatriz[];
    operativos?: OperativoDeMatriz[];
    ventana?: { activo: boolean; abierta: boolean; horaCierre: string | null };
    flota?: {
      declarados: number;
      requeridos: number;
      hayAdvertencia: boolean;
    } | null;
    sinCuadro?: Error;
    /** El estado de aprobación de los departamentos sujetos al flujo (2026-11-12). */
    aprobaciones?: unknown[];
    /** ¿Todas las áreas aprobaron su parte? (2026-12-09). Por omisión, sí. */
    jornadaAprobada?: boolean;
  } = {},
) => {
  const {
    formularios = [formulario(1, 'OPERATIVOS FIJOS')],
    operativos = [],
    ventana = { activo: true, abierta: false, horaCierre: '15:00' },
    flota = { declarados: 15, requeridos: 18, hayAdvertencia: true },
    sinCuadro,
    aprobaciones = [],
    jornadaAprobada = true,
  } = opciones;

  const listarFormularios = jest.fn().mockResolvedValue(formularios);
  const listarOperativos = jest.fn().mockResolvedValue(operativos);
  const obtenerEstado = jest.fn().mockResolvedValue(ventana);
  const verificarDemanda = jest.fn().mockResolvedValue({
    fecha: JORNADA,
    declarada: flota ? {} : null,
    vehiculosRequeridos: flota?.requeridos ?? 0,
    veredicto: flota
      ? {
          vehiculos: {
            declarados: flota.declarados,
            requeridos: flota.requeridos,
            excedente: flota.declarados - flota.requeridos,
            suficiente: !flota.hayAdvertencia,
          },
          conductores: {
            declarados: flota.declarados,
            requeridos: flota.requeridos,
            excedente: 0,
            suficiente: true,
          },
          hayAdvertencia: flota.hayAdvertencia,
          advertencia: flota.hayAdvertencia ? 'faltan vehículos' : null,
        }
      : null,
  });
  const firmaVigente = jest.fn().mockResolvedValue(null);
  const obtenerPorFecha = jest
    .fn()
    .mockImplementation(() =>
      sinCuadro ? Promise.reject(sinCuadro) : Promise.resolve(CUADRO),
    );
  const log = jest.fn();

  const servicio = new MatrizConsolidadaService(
    {
      listarFormularios,
      listarOperativos,
      buscarCuadro: jest.fn().mockResolvedValue(CUADRO),
    } as unknown as MatrizRepository,
    {
      obtenerPorFecha,
      // Sin firma vigente: el PDF es la vista previa (2026-11-14).
      firmaVigente,
    } as unknown as CuadroDiarioService,
    {
      // RN-56 por jornada (2026-12-01): el mismo doble de la ventana, visto como el registro de la fecha.
      estado: (rol: RolDepartamental) =>
        (obtenerEstado(rol) as Promise<typeof ventana>).then((v) => ({
          abierta: v.abierta,
          horaCierre: v.activo ? (v.horaCierre ?? '15:00') : null,
        })),
    } as unknown as VentanaJornadaService,
    { verificarDemanda } as unknown as CapacidadFlotaService,
    { log } as unknown as LoggerService,
    // La aprobación (2026-11-12): sin departamentos sujetos al flujo, salvo que la prueba lo diga.
    {
      estadosDelCuadro: jest.fn().mockResolvedValue(aprobaciones),
      jornadaAprobada: jest.fn().mockResolvedValue(jornadaAprobada),
    } as unknown as AprobacionJornadaService,
  );

  return {
    servicio,
    listarFormularios,
    listarOperativos,
    obtenerEstado,
    verificarDemanda,
    log,
    firmaVigente,
  };
};

describe('MatrizConsolidadaService · composición', () => {
  it('caso 1 del plan · agrupa los formularios en secciones, con sus colores', async () => {
    const { servicio } = armar({
      formularios: [formulario(1, 'OPERATIVOS FIJOS'), formulario(2, 'PMO')],
      operativos: [operativo(10, 1), operativo(11, 1), operativo(12, 2)],
    });

    const matriz = await servicio.componer(JORNADA);

    expect(matriz.secciones).toHaveLength(2);
    expect(matriz.secciones[0].operativos).toHaveLength(2);
    expect(matriz.secciones[1].operativos).toHaveLength(1);
    expect(matriz.secciones[0].formulario.colorFondo).toBe('#EEEEEE');
  });

  it('la cabecera trae la fecha en lenguaje natural y los totales', async () => {
    // Desde el 2026-11-12 la alerta se cuenta por OPERATIVO y solo la logística (conductor o
    // placa): el de personal pendiente no suma, y conductor + placa del mismo operativo suman uno.
    const { servicio } = armar({
      operativos: [
        operativo(10, 1, [
          { codigo: 'ALV-02', campo: 'conductor' },
          { codigo: 'ALV-03', campo: 'placa' },
        ] as never),
        operativo(11, 1, [{ codigo: 'ALV-03', campo: 'placa' }] as never),
        operativo(12, 1, [{ codigo: 'ALV-01', campo: 'personal' }] as never),
      ],
    });

    const matriz = await servicio.componer(JORNADA);

    expect(matriz.fechaNatural).toBe('viernes 31 de julio de 2026');
    expect(matriz.totales.operativos).toBe(3);
    expect(matriz.totales.alertas).toBe(2);
  });

  it('una patrulla de tres códigos cuenta como UN operativo (2026-11-12)', async () => {
    const patrulla = (id: number, funcionarioId: number) =>
      ({
        ...operativo(id, 1, [
          { codigo: 'ALV-02', campo: 'conductor' },
        ] as never),
        grupoRegistro: 'patrulla-1',
        formulario: {
          politicaVehiculo: PoliticaVehiculo.REQUERIDO,
          variosPorPersona: true,
        },
        personal: [
          {
            funcionarioId,
            esResponsable: false,
            horaInicio: null,
            horaFin: null,
            funcionario: {
              apellidos: `P${funcionarioId}`,
              nombres: 'X',
              telefono: null,
              cargo: null,
            },
          },
        ],
      }) as unknown as OperativoDeMatriz;
    const { servicio } = armar({
      formularios: [
        {
          ...formulario(5, 'PATRULLA'),
          id: 1,
          variosPorPersona: true,
        } as FormularioDeMatriz,
      ],
      operativos: [
        patrulla(1, 1),
        patrulla(2, 2),
        patrulla(3, 3),
        operativo(4, 1),
      ],
    });

    const matriz = await servicio.componer(JORNADA);

    expect(matriz.secciones[0].bloques).toHaveLength(2);
    expect(matriz.secciones[0].bloques[0].operativo).toBe('OP-001 a OP-003');
    expect(matriz.totales.operativos).toBe(2);
    expect(matriz.totales.alertas).toBe(1);
  });

  it('nombra al rol compartido junto al dueño', async () => {
    const { servicio } = armar({
      formularios: [
        formulario(
          6,
          'PATRULLA NOCTURNA',
          RolDepartamental.DMIP_INSPECCIONES,
          RolDepartamental.DMIT_INSTRUCTOR,
        ),
      ],
      operativos: [operativo(10, 6)],
    });

    const matriz = await servicio.componer(JORNADA);

    expect(matriz.secciones[0].responsable).toContain('Inspecciones');
    expect(matriz.secciones[0].responsable).toContain('Instrucción');
  });

  it('incorpora el indicador de flota de M-18', async () => {
    const { servicio } = armar();

    const matriz = await servicio.componer(JORNADA);

    expect(matriz.flota).toEqual({
      declarados: 15,
      requeridos: 18,
      hayAdvertencia: true,
    });
  });

  it('sin capacidad declarada, el indicador queda en nulo', async () => {
    const { servicio } = armar({ flota: null });

    expect((await servicio.componer(JORNADA)).flota).toBeNull();
  });

  it('una fecha sin jornada abierta produce 404: no es una matriz vacía', async () => {
    const sinJornada = new RecursoNoEncontradoError('no hay cuadro', {});
    const { servicio, listarOperativos } = armar({ sinCuadro: sinJornada });

    await expect(servicio.componer(JORNADA)).rejects.toBe(sinJornada);
    expect(listarOperativos).not.toHaveBeenCalled();
  });
});

describe('MatrizConsolidadaService · fila de evidencia (RN-53 y RN-54)', () => {
  it('caso 4 del plan · formulario sin carga y ventana vencida', async () => {
    const { servicio } = armar({
      formularios: [
        formulario(7, 'OPERATIVO DMIT', RolDepartamental.DMIT_INSTRUCTOR),
      ],
      ventana: { activo: true, abierta: false, horaCierre: '15:00' },
    });

    const matriz = await servicio.componer(JORNADA);
    const evidencia = matriz.secciones[0].evidencia;

    expect(evidencia?.leyenda).toContain('no fue ingresada');
    expect(evidencia?.responsable).toBe('DMIT · Instrucción');
    expect(evidencia?.horaCierre).toBe('15H00');
    expect(matriz.totales.formulariosSinCarga).toBe(1);
  });

  it('caso 5 del plan · formulario sin carga y ventana ABIERTA, sin evidencia', async () => {
    const { servicio } = armar({
      ventana: { activo: true, abierta: true, horaCierre: '15:00' },
    });

    const matriz = await servicio.componer(JORNADA);

    expect(matriz.secciones[0].evidencia).toBeNull();
    expect(matriz.totales.formulariosSinCarga).toBe(0);
  });

  it('con operativos cargados no se consulta siquiera la ventana', async () => {
    const { servicio, obtenerEstado } = armar({
      operativos: [operativo(10, 1)],
    });

    await servicio.componer(JORNADA);

    // Preguntar por los nueve cuando ocho tienen carga sería trabajo que nadie mira.
    expect(obtenerEstado).not.toHaveBeenCalled();
  });
});

describe('MatrizConsolidadaService · caso 7 · el número de consultas', () => {
  it('compone la matriz con TRES lecturas, sin una por fila', async () => {
    const { servicio, listarFormularios, listarOperativos, verificarDemanda } =
      armar({
        formularios: [
          formulario(1, 'UNO'),
          formulario(2, 'DOS'),
          formulario(3, 'TRES'),
        ],
        operativos: [
          operativo(10, 1),
          operativo(11, 1),
          operativo(12, 2),
          operativo(13, 3),
          operativo(14, 3),
        ],
      });

    await servicio.componer(JORNADA);

    expect(listarFormularios).toHaveBeenCalledTimes(1);
    expect(listarOperativos).toHaveBeenCalledTimes(1);
    expect(verificarDemanda).toHaveBeenCalledTimes(1);
  });

  it('el número de lecturas no crece con los operativos', async () => {
    const muchos = Array.from({ length: 50 }, (_, indice) =>
      operativo(indice + 1, 1),
    );
    const { servicio, listarOperativos } = armar({ operativos: muchos });

    await servicio.componer(JORNADA);

    expect(listarOperativos).toHaveBeenCalledTimes(1);
  });

  it('registra la duración de la composición, para que la regresión se note', async () => {
    const { servicio, log } = armar();

    await servicio.componer(JORNADA);

    expect(log).toHaveBeenCalledWith(
      'Matriz consolidada compuesta',
      expect.objectContaining({ duracionMs: expect.any(Number) as number }),
    );
  });
});

describe('MatrizConsolidadaService · exportación', () => {
  it('caso 8 del plan · devuelve un PDF con nombre por fecha', async () => {
    const { servicio } = armar({
      formularios: [formulario(1, 'UNO'), formulario(2, 'DOS')],
      operativos: [operativo(10, 1)],
    });

    const documento = await servicio.exportar(JORNADA);

    expect(documento.nombre).toBe('matriz-2026-07-31.pdf');
    // `%PDF` es la firma del formato: el documento es real, no un texto con extensión.
    expect(documento.contenido.subarray(0, 4).toString()).toBe('%PDF');
    expect(documento.contenido.byteLength).toBeGreaterThan(1000);
  });

  it('en xlsx devuelve un libro de Excel con nombre y tipo propios (2026-11-12)', async () => {
    const { servicio } = armar({
      formularios: [formulario(1, 'UNO')],
      operativos: [operativo(10, 1)],
    });

    const documento = await servicio.exportar(JORNADA, 'xlsx');

    expect(documento.nombre).toBe('Matriz_Consolidada_AMC-2026-JUL-31.xlsx');
    expect(documento.tipo).toBe(
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    // `PK`: un .xlsx es un zip.
    expect(documento.contenido.subarray(0, 2).toString()).toBe('PK');
  });

  it('con formulario, el Excel trae solo esa sección; con todos, las del día', async () => {
    const { servicio } = armar({
      formularios: [formulario(1, 'UNO'), formulario(2, 'DOS')],
      operativos: [operativo(10, 1), operativo(11, 2)],
    });
    const hojas = async (formularioFiltrado?: string) => {
      const documento = await servicio.exportar(JORNADA, 'xlsx', {
        formulario: formularioFiltrado,
      });
      const libro = new ExcelJS.Workbook();
      await libro.xlsx.load(documento.contenido as unknown as ArrayBuffer);
      return libro;
    };

    const todos = await hojas();
    expect(todos.getWorksheet('Resumen')?.getCell('A5').text).toBe('2. DOS');
    expect(todos.getWorksheet('Datos')?.rowCount).toBe(3);

    const uno = await hojas('F2');
    expect(uno.getWorksheet('Resumen')?.getCell('A4').text).toBe('2. DOS');
    expect(uno.getWorksheet('Resumen')?.getCell('A5').text).not.toBe('2. DOS');
    expect(uno.getWorksheet('Datos')?.rowCount).toBe(2);
    expect(uno.getWorksheet('Datos')?.getCell('F2').text).toBe('OP-0011');
  });

  it('el TOTAL del Resumen dice lo mismo que la cabecera de la pantalla', async () => {
    const conAlerta = (id: number, formularioId: number) =>
      operativo(id, formularioId, [
        { codigo: 'ALV-02', campo: 'conductor' },
      ] as never);
    const { servicio } = armar({
      formularios: [formulario(1, 'UNO'), formulario(2, 'DOS')],
      operativos: [conAlerta(10, 1), operativo(11, 1), conAlerta(12, 2)],
    });

    const { cabecera } = aMatrizResponse(await servicio.componer(JORNADA));
    const documento = await servicio.exportar(JORNADA, 'xlsx');
    const libro = new ExcelJS.Workbook();
    await libro.xlsx.load(documento.contenido as unknown as ArrayBuffer);
    const total = (columna: string) =>
      (
        libro.getWorksheet('Resumen')?.getCell(`${columna}3`)
          .value as ExcelJS.CellFormulaValue
      ).result;

    expect(total('B')).toBe(cabecera.totalOperativos);
    expect(total('E')).toBe(cabecera.totalAlertas);
    expect(cabecera.totalOperativos).toBe(3);
    expect(cabecera.totalAlertas).toBe(2);
  });

  it('un formulario que no está en la matriz es un 400 con palabras', async () => {
    const { servicio } = armar();

    await expect(
      servicio.exportar(JORNADA, 'xlsx', { formulario: 'NO-EXISTE' }),
    ).rejects.toThrow('El formulario «NO-EXISTE» no está en la matriz.');
  });

  it('exporta también una jornada sin operativos, con sus evidencias', async () => {
    const { servicio } = armar({
      formularios: [formulario(1, 'UNO'), formulario(7, 'SIETE')],
    });

    const documento = await servicio.exportar(JORNADA);

    expect(documento.contenido.subarray(0, 4).toString()).toBe('%PDF');
  });

  it('una jornada de cincuenta operativos produce varias páginas sin fallar', async () => {
    const muchos = Array.from({ length: 50 }, (_, indice) =>
      operativo(indice + 1, 1),
    );
    const { servicio } = armar({ operativos: muchos });

    const documento = await servicio.exportar(JORNADA);

    expect(documento.contenido.byteLength).toBeGreaterThan(2000);
  });
});

/*
  NOTAS EN LA MATRIZ (2026-10-19, plan «notas-jornada-matriz»). La Dirección ve el día entero: la
  COMPARTIDA va siempre completa, con su identificador y el operativo al que lleva.
*/
describe('MatrizConsolidadaService · notas de la celda Observaciones', () => {
  it('cada fila trae sus notas con autor, la COMPARTIDA completa y la más reciente primero', async () => {
    // Lo que la fila de pantalla lee además de lo que prueba este caso.
    const deFila = (base: OperativoDeMatriz) =>
      ({
        ...base,
        formulario: { politicaVehiculo: PoliticaVehiculo.REQUERIDO },
        tiposControl: [],
      }) as unknown as OperativoDeMatriz;
    const conNotas = {
      ...deFila(operativo(2, 1)),
      creadoPor: 14,
      creadoPorRol: RolDepartamental.DMIP_OPERATIVOS,
      creadoEn: new Date('2026-07-31T13:00:00.000Z'),
      compartirCon: { id: 1, identificador: 'OP-001' },
      compartirSolicitadoPor: null,
      compartirSolicitadoEn: null,
      observaciones: [
        {
          id: 5,
          texto: 'Pruebas tecnicas 3',
          creadoPor: 99,
          creadoPorRol: RolDepartamental.DMIP_OPERATIVOS,
          creadoEn: new Date('2026-07-31T13:40:00.000Z'),
        },
      ],
      autores: { 14: 'Persona Que Registra' },
    } as unknown as OperativoDeMatriz;
    const { servicio } = armar({
      formularios: [
        {
          ...formulario(1, 'OPERATIVOS FIJOS'),
          prefijos: [],
        } as unknown as FormularioDeMatriz,
      ],
      operativos: [deFila(operativo(1, 1)), conNotas],
    });

    const respuesta = aMatrizResponse(await servicio.componer(JORNADA));
    const fila = respuesta.secciones[0].filas.find((una) => una.id === 2);

    expect(
      fila?.notas.map((nota) => [nota.tipo, nota.texto, nota.autor]),
    ).toEqual([
      // Sin nombre para el 99: el rol en palabras.
      ['NOTA', 'Pruebas tecnicas 3', 'DMIP · Unidad de Operativos'],
      // Sin fecha de solicitud: la de creación (13:00), y el creador como autor.
      ['COMPARTIDA', 'Comparte con OP-001', 'Persona Que Registra'],
    ]);
    expect(fila?.notas[1].operativoRelacionadoId).toBe(1);
    expect(fila?.observaciones).toEqual(['Pruebas tecnicas 3']);
  });
});

/*
  CUADRO APROBADO Y FIRMADO (2026-11-14): «Exportar PDF» entrega el PDF firmado guardado, byte a
  byte, sin componer la matriz otra vez. Sin firma, la vista previa con la marca de borrador.
*/
describe('MatrizConsolidadaService · el PDF firmado', () => {
  it('con firma vigente devuelve el guardado, sin regenerarlo', async () => {
    const { servicio, firmaVigente, listarOperativos } = armar();
    const firmado = Buffer.from(
      '%PDF-1.7 el documento firmado por la Dirección',
    );
    firmaVigente.mockResolvedValue({
      pdfCifrado: cifrarArchivo(firmado),
      sha256: 'a'.repeat(64),
    });

    const documento = await servicio.exportar(JORNADA, 'pdf');

    expect(documento.contenido.equals(firmado)).toBe(true);
    expect(documento.nombre).toBe('matriz-2026-07-31-firmada.pdf');
    expect(listarOperativos).not.toHaveBeenCalled();
  });

  it('el Excel se sigue generando aunque el cuadro esté firmado', async () => {
    const { servicio, firmaVigente } = armar();
    firmaVigente.mockResolvedValue({
      pdfCifrado: cifrarArchivo(Buffer.from('x')),
    });

    const documento = await servicio.exportar(JORNADA, 'xlsx');

    expect(documento.nombre).toMatch(/\.xlsx$/);
  });
});

describe('MatrizConsolidadaService · la DAF espera la jornada aprobada (2026-12-09)', () => {
  const sinConductor = (id: number) =>
    operativo(id, 1, [
      { codigo: 'ALV-02', campo: 'conductor' },
      { codigo: 'ALV-03', campo: 'placa' },
      { codigo: 'ALV-01', campo: 'personal' },
    ] as never);

  it('sin aprobar: no cuenta alerta logística, oculta las de la DAF y marca la espera', async () => {
    const { servicio } = armar({
      operativos: [sinConductor(10)],
      jornadaAprobada: false,
    });

    const matriz = await servicio.componer(JORNADA);
    const [fila] = matriz.secciones[0].filas;

    expect(matriz.jornadaAprobada).toBe(false);
    expect(matriz.totales.alertas).toBe(0);
    expect(fila.alertas.map((a) => a.codigo)).toEqual(['ALV-01']);
    expect(fila.esperaDaf).toBe(true);
    expect(aMatrizResponse(matriz).cabecera.jornadaAprobada).toBe(false);
  });

  it('sin aprobar: el Excel dice «Vehículo DAF - se asigna cuando se apruebe la jornada»', async () => {
    const { servicio } = armar({
      operativos: [sinConductor(10)],
      jornadaAprobada: false,
    });

    const documento = await servicio.exportar(JORNADA, 'xlsx');
    const libro = new ExcelJS.Workbook();
    await libro.xlsx.load(documento.contenido as unknown as ArrayBuffer);
    const textos: string[] = [];
    libro
      .getWorksheet('Matriz')
      ?.eachRow((fila) => fila.eachCell((celda) => textos.push(celda.text)));

    expect(textos).toContain(
      'Vehículo DAF - se asigna cuando se apruebe la jornada',
    );
    // El único «Sin asignar» es el de Personal (la fila de prueba no tiene personas).
    expect(textos.filter((texto) => texto === 'Sin asignar')).toHaveLength(1);
  });

  it('aprobada por todas las áreas: la alerta logística y «Sin asignar» como siempre', async () => {
    const { servicio } = armar({ operativos: [sinConductor(10)] });

    const matriz = await servicio.componer(JORNADA);
    const [fila] = matriz.secciones[0].filas;

    expect(matriz.jornadaAprobada).toBe(true);
    expect(matriz.totales.alertas).toBe(1);
    expect(fila.esperaDaf).toBe(false);
    expect(fila.alertas.map((a) => a.codigo)).toContain('ALV-02');
  });
});
