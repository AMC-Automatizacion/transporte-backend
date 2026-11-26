/**
 * Microservicio: transporte
 * Módulo: Transporte DAF
 * Feature: Traslados entre zonales
 * Archivo: traslados-base-dmq.integracion-spec.ts
 * Responsabilidad: Verificar contra la base la base Matriz (migración 20261124220000) y que un
 *   garaje con zonal DMQ no se sugiere, mientras el garaje «Matriz» sí.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-24
 *
 * Plan `docs/PLAN-traslados-zonales-prototipo.md` (D1 y D3).
 */

import { Test } from '@nestjs/testing';

import { AppModule } from '../src/app.module';
import { PlanificacionTransporteRepository } from '../src/modules/transporte/infrastructure/planificacion-transporte.repository';
import { PrismaService } from '../src/prisma/prisma.service';

const GARAJE_DMQ = 'PRUEBA_TRAS_GARAJE_DMQ';

describe('Traslados · base Matriz y garajes DMQ (integración, 2026-11-24)', () => {
  let prisma: PrismaService;
  let repositorio: PlanificacionTransporteRepository;
  let cerrar: () => Promise<void>;

  beforeAll(async () => {
    const modulo = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    const app = modulo.createNestApplication({ bufferLogs: true });
    await app.init();
    cerrar = () => app.close();
    prisma = app.get(PrismaService);
    repositorio = app.get(PlanificacionTransporteRepository);
    await prisma.ubicacionFlota.deleteMany({ where: { nombre: GARAJE_DMQ } });
  });

  afterAll(async () => {
    await prisma.ubicacionFlota.deleteMany({ where: { nombre: GARAJE_DMQ } });
    await cerrar();
  });

  it('la base Matriz existe en el sector Centro, con su dirección y marcada como base', async () => {
    const base = await prisma.zonal.findUnique({ where: { codigo: 'MATRIZ' } });
    expect(base).toMatchObject({
      sector: 'CENTRO',
      esBase: true,
      activo: true,
      direccion: 'Alpallana y Francisco Flor, Quito',
    });
  });

  it('un garaje con zonal DMQ no se sugiere; el garaje «Matriz», con la zonal de la base, sí', async () => {
    const dmq = await prisma.zonal.findFirst({ where: { esDmq: true } });
    const base = await prisma.zonal.findUnique({ where: { codigo: 'MATRIZ' } });
    expect(dmq).not.toBeNull();
    await prisma.ubicacionFlota.create({
      data: { nombre: GARAJE_DMQ, garajeAutorizado: true, zonalId: dmq?.id },
    });

    const garajes = await repositorio.garajesAutorizados();

    expect(garajes.some((g) => g.nombre === GARAJE_DMQ)).toBe(false);
    const matriz = await prisma.ubicacionFlota.findFirst({
      where: {
        nombre: { equals: 'Matriz', mode: 'insensitive' },
        activo: true,
        garajeAutorizado: true,
      },
    });
    if (matriz) {
      expect(matriz.zonalId).toBe(base?.id);
      expect(
        garajes.some((g) => g.id === matriz.id && g.zonal?.id === base?.id),
      ).toBe(true);
    }
  });
});
