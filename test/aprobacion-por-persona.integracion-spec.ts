/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Aprobación por persona
 * Archivo: aprobacion-por-persona.integracion-spec.ts
 * Responsabilidad: El caso OCECU-001-20-NOV-2026 atravesando guardas, servicio, DTO y base: cada
 *   Aprobador aprueba solo a su personal en el formulario compartido.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-19
 *
 * EXIGE LA BASE LEVANTADA. Se ejecuta con `npm run test:integracion`.
 *
 * El 20/11/2026 Navarrete (Aprobador DMIP Unidad de Operativos) aprobó OCECU-001 entero, también a
 * Camila Ayala, que es de Instrucción, y Salazar (Aprobador DMIT Instrucción) veía 0 operativos.
 * Aquí se fija la regla nueva: en el formulario compartido cada persona la aprueba el departamento
 * de su área; el cruce es 403; el operativo pasa por «Aprobación parcial · 1 de 2» y «Aprobado por
 * todos»; devolver o reabrir una parte no toca la otra; editar reabre solo lo editado.
 *
 * FIXTURE DIRECTO, como `jornada.integracion-spec.ts`: lo que se prueba es la aprobación, no el
 * registro. Las ediciones se simulan en la base y se reconcilia como lo hace el interceptor.
 */

import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import {
  AreaPersonal,
  PoliticaVehiculo,
  RolDepartamental,
  type VentanaCarga,
} from '@prisma/client';
import type { Server } from 'node:http';
import cookieParser from 'cookie-parser';
import request from 'supertest';

import { AppModule } from '../src/app.module';
import { AllExceptionsFilter } from '../src/common/filters/http-exception.filter';
import { correlacionMiddleware } from '../src/common/interceptors/correlacion.middleware';
import { LoggerService } from '../src/common/logger/logger.service';
import { AprobacionJornadaService } from '../src/modules/aprobacion/application/aprobacion-jornada.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { como } from './identidad-de-prueba';
import { cargarJornadas, JORNADAS } from './jornadas-de-prueba';

const OPERATIVOS = '1';
const INSTRUCCION = '3';
const DIRECTOR = '5';
const NAVARRETE = '10';
const SALAZAR = '11';

const API = '/api/v1';
const PREFIJO = 'PRUEBA_APP';
const FECHA = '2027-05-20';
const OPS = RolDepartamental.DMIP_OPERATIVOS;
const DMIT = RolDepartamental.DMIT_INSTRUCTOR;

interface Persona {
  asignacionId: number;
  funcionarioId: number;
  nombre: string;
  departamento: RolDepartamental;
  aprobacion: { estado: string };
}
interface Fila {
  id: number;
  identificador: string;
  personal: Persona[];
  aprobacionCompartida: { texto: string; estado: string } | null;
}
interface Seccion {
  numero: number;
  compartido: boolean;
  personasDelDepartamento: number | null;
  filas: Fila[];
}

describe('Aprobación por persona · OCECU-001 (integración)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let ventanasIniciales: VentanaCarga[] = [];
  let ocecuId = 0;
  let camila = 0;
  let bolanos = 0;
  let fijo = 0;

  const servidor = (): Server => app.getHttpServer() as Server;

  beforeAll(async () => {
    const modulo = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = modulo.createNestApplication({ bufferLogs: true });
    app.use(correlacionMiddleware);
    app.use(cookieParser());
    app.setGlobalPrefix('api/v1');
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    app.useGlobalFilters(new AllExceptionsFilter(app.get(LoggerService)));
    await app.init();

    prisma = app.get(PrismaService);
    await cargarJornadas(prisma);
    await limpiar();

    if ((await prisma.usuario.count({ where: { id: { in: [10, 11] } } })) > 0) {
      throw new Error(
        't_usuario ya tiene filas con los identificadores 10 u 11, que esta prueba necesita para los Aprobadores de test/identidad-de-prueba.ts.',
      );
    }
    await prisma.usuario.create({
      data: {
        id: 10,
        correo: `${PREFIJO.toLowerCase()}.navarrete@amc.gob.ec`,
        nombre: 'Navarrete Jungal Franklin Fernando',
        roles: {
          create: [{ rol: RolDepartamental.APROBADOR_DMIP_OPERATIVOS }],
        },
      },
    });
    await prisma.usuario.create({
      data: {
        id: 11,
        correo: `${PREFIJO.toLowerCase()}.salazar@amc.gob.ec`,
        nombre: 'Salazar Villavicencio Daniela Shantale',
        roles: {
          create: [{ rol: RolDepartamental.APROBADOR_DMIT_INSTRUCCION }],
        },
      },
    });

    // Sin ventanas: enviar exige la ventana abierta y aquí no se prueba el horario.
    ventanasIniciales = await prisma.ventanaCarga.findMany();
    await prisma.ventanaCarga.updateMany({ data: { activo: false } });

    const cuadro = await prisma.cuadroDiario.create({
      data: {
        fecha: new Date(`${FECHA}T00:00:00.000Z`),
        ordenTrabajo: `${PREFIJO}-OT`,
        nroSemana: 20,
        anioSemana: 2027,
      },
    });

    const formulario = (numero: number, roles: RolDepartamental[]) =>
      prisma.formulario.create({
        data: {
          numero,
          codigo: `${PREFIJO}_${numero}`,
          nombre: `FORMULARIO DE PRUEBA APP ${numero}`,
          colorFondo: '#D9D9D9',
          colorAcento: '#000000',
          colorNombre: 'gris',
          rolDueno: OPS,
          politicaVehiculo: PoliticaVehiculo.CONDICIONAL,
          condicionanteNoct: false,
          esPatrulla: false,
          orden: numero,
          areas: {
            create: [
              { area: AreaPersonal.OPERATIVOS },
              ...(roles.includes(DMIT)
                ? [{ area: AreaPersonal.INSTRUCCION, esCompartida: true }]
                : []),
            ],
          },
          roles: {
            create: roles.map((rol) =>
              rol === OPS
                ? { rol, acceso: 'ESCRITURA' as const }
                : { rol, acceso: 'APORTA' as const, cupo: 2 },
            ),
          },
        },
      });
    const [ecu, fijos] = [
      await formulario(4, [OPS, DMIT]),
      await formulario(1, [OPS]),
    ];

    const persona = (cedula: string, apellidos: string, area: AreaPersonal) =>
      prisma.funcionario.create({
        data: {
          cedula,
          apellidos: `${PREFIJO}_${apellidos}`,
          nombres: 'PERSONA',
          area,
          jornadaLaboralId: JORNADAS.lv,
          direccion: area === AreaPersonal.INSTRUCCION ? DMIT : OPS,
        },
      });
    // Compuestas con el algoritmo de módulo 10. No pertenecen a ninguna persona.
    const deCamila = await persona(
      '1710034065',
      'AYALA',
      AreaPersonal.INSTRUCCION,
    );
    const deBolanos = await persona(
      '1713175146',
      'BOLANOS',
      AreaPersonal.OPERATIVOS,
    );
    const deFijo = await persona('1700000001', 'FIJO', AreaPersonal.OPERATIVOS);

    const operativo = (
      formularioId: number,
      sufijo: string,
      personal: { funcionarioId: number; departamento: RolDepartamental }[],
    ) =>
      prisma.operativo.create({
        data: {
          cuadroId: cuadro.id,
          formularioId,
          identificador: `${PREFIJO}-${sufijo}`,
          secuencial: 1,
          horaInicio: '08:00',
          horaFin: '16:30',
          esNocturno: false,
          cruzaMedianoche: false,
          duracionHoras: 8.5,
          puntoLibre: 'AMC Eloy Alfaro',
          tipoLibre: 'Tipo de prueba',
          creadoPorRol: OPS,
          creadoPor: 1,
          modificadoPorRol: OPS,
          modificadoPor: 1,
          personal: {
            create: personal.map((p) => ({
              ...p,
              asignadoPorRol: p.departamento,
            })),
          },
        },
        include: { personal: true },
      });

    const ocecu = await operativo(ecu.id, 'OCECU-001', [
      { funcionarioId: deCamila.id, departamento: DMIT },
      { funcionarioId: deBolanos.id, departamento: OPS },
    ]);
    const unFijo = await operativo(fijos.id, 'OCF-001', [
      { funcionarioId: deFijo.id, departamento: OPS },
    ]);
    ocecuId = ocecu.id;
    camila = ocecu.personal.find((p) => p.funcionarioId === deCamila.id)!.id;
    bolanos = ocecu.personal.find((p) => p.funcionarioId === deBolanos.id)!.id;
    fijo = unFijo.personal[0].id;
  });

  afterAll(async () => {
    await limpiar();
    for (const original of ventanasIniciales) {
      await prisma.ventanaCarga.update({
        where: { id: original.id },
        data: { activo: original.activo },
      });
    }
    await app.close();
  });

  const limpiar = async (): Promise<void> => {
    await prisma.notificacion.deleteMany({
      where: { usuarioId: { in: [10, 11] } },
    });
    await prisma.usuario.deleteMany({
      where: { correo: { startsWith: PREFIJO.toLowerCase() } },
    });
    await prisma.operativo.deleteMany({
      where: { identificador: { startsWith: PREFIJO } },
    });
    await prisma.formulario.deleteMany({
      where: { codigo: { startsWith: PREFIJO } },
    });
    await prisma.funcionario.deleteMany({
      where: { apellidos: { startsWith: PREFIJO } },
    });
    await prisma.cuadroDiario.deleteMany({
      where: { ordenTrabajo: { startsWith: PREFIJO } },
    });
  };

  const accion = (
    quien: string,
    nombre: string,
    departamento: RolDepartamental,
    extra: Record<string, unknown> = {},
  ) =>
    request(servidor())
      .post(`${API}/jornada/${FECHA}/aprobacion/${nombre}`)
      .set(como(quien))
      .send({ departamento, ...extra });

  const jornadaDe = async (quien: string, departamento?: RolDepartamental) => {
    const respuesta = await request(servidor())
      .get(
        `${API}/jornada/${FECHA}${departamento ? `?departamento=${departamento}` : ''}`,
      )
      .set(como(quien))
      .expect(200);
    return respuesta.body as {
      cabecera: { personasDelDepartamento: number | null };
      secciones: Seccion[];
      aprobacion: {
        estado: string;
        parte: { asignaciones: { asignacionId: number }[] };
      };
    };
  };

  const ocecuEnMatriz = async (): Promise<Fila> => {
    const respuesta = await request(servidor())
      .get(`${API}/matriz/${FECHA}`)
      .set(como(DIRECTOR))
      .expect(200);
    const secciones = (respuesta.body as { secciones: Seccion[] }).secciones;
    return secciones
      .flatMap((s) => s.filas)
      .find((f) => f.identificador === `${PREFIJO}-OCECU-001`)!;
  };

  it('OCECU-001 aparece en la jornada de Instrucción como aporte, con Camila', async () => {
    const jornada = await jornadaDe(SALAZAR);
    const ecu = jornada.secciones.find((s) => s.numero === 4)!;
    expect(ecu.compartido).toBe(true);
    // Ya no «DMIT · Instrucción no aportó personal»: tiene una persona.
    expect(ecu.personasDelDepartamento).toBe(1);
    const fila = ecu.filas.find((f) => f.id === ocecuId)!;
    expect(
      fila.personal.map((p) => [p.funcionarioId > 0, p.departamento]),
    ).toEqual([
      [true, DMIT],
      [true, OPS],
    ]);
    expect(fila.aprobacionCompartida?.texto).toBe('Pendiente de aprobación');
    expect(
      jornada.aprobacion.parte.asignaciones.map((a) => a.asignacionId),
    ).toEqual([camila]);
  });

  it('Navarrete solo puede aprobar a Bolaños y Salazar solo a Camila (403 en el cruce)', async () => {
    await accion(OPERATIVOS, 'enviar', OPS).expect(200);
    await accion(INSTRUCCION, 'enviar', DMIT).expect(200);

    await accion(NAVARRETE, 'aprobar', OPS, {
      asignacionIds: [bolanos, fijo, camila],
    }).expect(403);
    await accion(SALAZAR, 'aprobar', DMIT, { asignacionIds: [bolanos] }).expect(
      403,
    );
    await accion(SALAZAR, 'aprobar', OPS, {
      asignacionIds: [bolanos, fijo],
    }).expect(403);
  });

  it('aprobación parcial 1 de 2 en la Matriz y luego «Aprobado por todos»', async () => {
    await accion(NAVARRETE, 'aprobar', OPS, {
      asignacionIds: [bolanos, fijo],
    }).expect(200);
    expect((await ocecuEnMatriz()).aprobacionCompartida?.texto).toBe(
      'Aprobación parcial · 1 de 2',
    );

    // La Dirección ve la advertencia antes de firmar.
    const resumen = await request(servidor())
      .get(`${API}/cuadros/${FECHA}/aprobacion`)
      .set(como(DIRECTOR))
      .expect(200);
    expect(
      (
        resumen.body as { operativosParciales: { texto: string }[] }
      ).operativosParciales.map((o) => o.texto),
    ).toEqual(['Aprobación parcial · 1 de 2']);

    await accion(SALAZAR, 'aprobar', DMIT, { asignacionIds: [camila] }).expect(
      200,
    );
    expect((await ocecuEnMatriz()).aprobacionCompartida?.texto).toBe(
      'Aprobado por todos',
    );
    // Un solo aviso sin leer por operativo (2026-11-19, ciclo de vida): el «aprobado por todos»
    // deja OBSOLETO el «parcial» de Salazar (no se borra); y Salazar, que aprobó, no recibe el suyo.
    const texto = `Operativo ${PREFIJO}-OCECU aprobado por todos los departamentos`;
    const avisos = await prisma.notificacion.findMany({
      where: {
        usuarioId: { in: [10, 11] },
        clave: { startsWith: 'compartido:' },
      },
    });
    expect(
      avisos
        .map((a) => [a.usuarioId, a.tipo, a.motivoCierre])
        .sort((x, y) => Number(x[0]) - Number(y[0])),
    ).toEqual([
      [10, 'APROBADO', null],
      [11, 'PARCIAL', 'OBSOLETA'],
    ]);
    expect(avisos.find((a) => a.tipo === 'APROBADO')?.texto).toBe(texto);
  });

  it('reabrir la parte de Instrucción no toca la de Operativos', async () => {
    // Sin motivo, 400 (2026-11-19).
    await accion(SALAZAR, 'reabrir', DMIT, { comentario: '   ' }).expect(400);
    await accion(SALAZAR, 'reabrir', DMIT, {
      comentario: 'Falta corregir el turno',
    }).expect(200);
    expect((await jornadaDe(NAVARRETE)).aprobacion.estado).toBe('APROBADO');
    const fila = await ocecuEnMatriz();
    expect(fila.aprobacionCompartida?.texto).toBe(
      'Aprobación parcial · 1 de 2',
    );
    expect(
      fila.personal.map((p) => [p.departamento, p.aprobacion.estado]),
    ).toEqual([
      [DMIT, 'PENDIENTE'],
      [OPS, 'APROBADA'],
    ]);
  });

  it('editar el turno de Camila no reabre a Operativos; editar el horario sí', async () => {
    const servicio = app.get(AprobacionJornadaService);

    await prisma.asignacionPersonal.update({
      where: { id: camila },
      data: { horaInicio: '09:00', horaFin: '16:00' },
    });
    await servicio.reconciliarRecientes();
    expect((await jornadaDe(NAVARRETE)).aprobacion.estado).toBe('APROBADO');

    await prisma.operativo.update({
      where: { id: ocecuId },
      data: { horaFin: '17:00' },
    });
    await servicio.reconciliarRecientes();
    expect((await jornadaDe(NAVARRETE)).aprobacion.estado).toBe('EN_REVISION');
    const avisos = await prisma.notificacion.findMany({
      where: { usuarioId: 10 },
    });
    expect(avisos.map((a) => a.texto)).toContain(
      `Se editó ${PREFIJO}-OCECU-001: su parte vuelve a revisión`,
    );
  });

  it('el formulario no compartido sigue igual (regresión)', async () => {
    const jornada = await jornadaDe(NAVARRETE);
    const fijos = jornada.secciones.find((s) => s.numero === 1)!;
    expect(fijos.compartido).toBe(false);
    expect(fijos.filas[0].aprobacionCompartida).toBeNull();
    expect(fijos.filas[0].personal[0].departamento).toBe(OPS);
  });

  it('ciclo de vida de los avisos: devolver, reenviar y aprobar cierran lo que ya no pide acción', async () => {
    // Por id y no por hora: el reloj de la base puede no coincidir con el de la prueba.
    const { _max } = await prisma.notificacion.aggregate({
      _max: { id: true },
    });
    const desdeId = _max.id ?? 0;
    // Una cuenta que llena Operativos, para que la devuelta tenga destinatario.
    const llena = await prisma.usuario.create({
      data: {
        correo: `${PREFIJO.toLowerCase()}.llena-operativos@amc.gob.ec`,
        nombre: 'De La Guerra Portugal Lider Franklin',
        roles: { create: [{ rol: OPS }] },
      },
    });
    const clave = `jornada:${FECHA}:${OPS}`;
    const avisosDesde = () =>
      prisma.notificacion.findMany({
        where: { clave, id: { gt: desdeId } },
        orderBy: { id: 'asc' },
      });

    // La edición del horario dejó a Operativos en revisión: Navarrete la devuelve.
    await accion(NAVARRETE, 'devolver', OPS, {
      comentario: 'Falta conductor',
    }).expect(200);
    await accion(OPERATIVOS, 'enviar', OPS, {
      comentario: 'Conductor agregado',
    }).expect(200);

    // La devuelta se resolvió al reenviar, para todos los que la recibieron.
    const trasReenviar = (await avisosDesde()).filter(
      (a) => a.tipo === 'DEVUELTO',
    );
    expect(trasReenviar.map((a) => a.usuarioId)).toContain(llena.id);
    expect(trasReenviar.every((a) => a.motivoCierre === 'RESUELTA')).toBe(true);
    expect(trasReenviar[0].texto).toBe('Navarrete devolvió la jornada');
    expect(trasReenviar[0].detalle).toBe(
      'DMIP · Unidad de Operativos · jornada 20/05 · «Falta conductor»',
    );

    await accion(NAVARRETE, 'aprobar', OPS).expect(200);
    const avisos = await avisosDesde();
    // La aprobación a quien llena deja obsoleta su devuelta y la apunta (D2).
    const aprobacion = avisos.find(
      (a) => a.tipo === 'APROBADO' && a.usuarioId === llena.id,
    );
    expect(
      avisos.find((a) => a.tipo === 'DEVUELTO' && a.usuarioId === llena.id),
    ).toMatchObject({
      motivoCierre: 'OBSOLETA',
      reemplazadaPorId: aprobacion?.id,
    });
    // El reenvío al Aprobador se resolvió al aprobar y él lo sigue viendo como «Resuelta».
    const envios = avisos.filter((a) => a.tipo === 'ENVIO');
    expect(envios.map((a) => [a.usuarioId, a.motivoCierre])).toEqual([
      [10, 'RESUELTA'],
    ]);
    expect(envios[0].texto).toMatch(
      /^Operativos reenvió la jornada · envío \d+$/,
    );
    // Solo queda sin leer la aprobación, y nunca a Navarrete, que aprobó.
    const sinLeer = avisos.filter((a) => a.leidaEn === null);
    expect(sinLeer.map((a) => a.usuarioId)).toContain(llena.id);
    expect(sinLeer.every((a) => a.tipo === 'APROBADO')).toBe(true);
    expect(sinLeer.find((a) => a.usuarioId === llena.id)?.texto).toBe(
      'Navarrete aprobó la jornada',
    );
    expect(sinLeer.map((a) => a.usuarioId)).not.toContain(10);

    // La devuelta pedía corregir a quien llena (panel compacto, 2026-11-23); el envío, revisar a
    // Navarrete. Los dos quedaron cerrados.
    expect(
      avisos.find((a) => a.tipo === 'DEVUELTO' && a.usuarioId === llena.id)
        ?.requiereAccion,
    ).toBe(true);
    expect(envios[0].requiereAccion).toBe(true);

    // El panel de Navarrete en tres secciones: nada de esta jornada le pide atención y su envío
    // sigue a la vista como «Resuelta».
    type Item = {
      clave?: string;
      leida: boolean;
      motivoCierre: string | null;
      eventos: number;
    };
    const panel = await request(servidor())
      .get(`${API}/campana`)
      .set(como(NAVARRETE))
      .expect(200);
    const cuerpo = panel.body as {
      atencion: Item[];
      hoy: Item[];
      anteriores: { total: number; items: Item[] };
      masEnVerTodas: number;
      sinLeer: number;
    };
    expect(typeof cuerpo.sinLeer).toBe('number');
    expect(typeof cuerpo.masEnVerTodas).toBe('number');
    expect(
      [...cuerpo.hoy, ...cuerpo.anteriores.items].some(
        (a) => a.motivoCierre === 'RESUELTA' && a.leida && a.eventos >= 1,
      ),
    ).toBe(true);

    const todas = await request(servidor())
      .get(`${API}/campana/todas?pagina=1&tamano=2&estado=RESUELTA`)
      .set(como(NAVARRETE))
      .expect(200);
    const pagina = todas.body as {
      pagina: number;
      retencionDias: number;
      semanas: { items: Item[] }[];
    };
    expect(pagina).toMatchObject({ pagina: 1, retencionDias: 30 });
    const filas = pagina.semanas.flatMap((s) => s.items);
    expect(filas.length).toBeLessThanOrEqual(2);
    expect(filas.every((a) => a.motivoCierre === 'RESUELTA')).toBe(true);

    // Marcar: la propia con PATCH; la ajena, 404.
    const propia = avisos.find(
      (a) => a.tipo === 'APROBADO' && a.usuarioId === llena.id,
    ) as { id: number };
    await request(servidor())
      .patch(`${API}/campana/${propia.id}/leida`)
      .set(como(NAVARRETE))
      .expect(404);
    await request(servidor())
      .get(`${API}/campana/todas?tamano=500`)
      .set(como(NAVARRETE))
      .expect(400);
  });
});
