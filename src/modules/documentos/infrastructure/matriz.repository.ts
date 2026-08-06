/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Matriz consolidada
 * Archivo: matriz.repository.ts
 * Responsabilidad: Leer la jornada completa en una sola consulta.
 * Desarrollador: Steven Matute
 * Fecha: 2026-08-06
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 * DE SOLO LECTURA, Y CON UNA SOLA CONSULTA POR COLECCIÓN.
 *
 * Es el caso 7 del plan —«número de consultas acotado; sin consulta por fila»— y el
 * motivo de que este submódulo tenga repositorio propio en lugar de pedirle los datos a
 * `operativos` pieza por pieza: nueve formularios con hasta cincuenta operativos, cada
 * uno con personal, zonales, instituciones, conductor y vehículo. Compuesto a base de
 * llamadas por fila serían **cientos de consultas** para dibujar una pantalla.
 *
 * La licencia es la misma que declararon M-11, M-12 y M-13: una lectura, sin importar el
 * repositorio de otro submódulo y sin escribir nada. `MatrizRepository` **no tiene un
 * solo método de escritura**, y esa ausencia es la garantía.
 * ═══════════════════════════════════════════════════════════════════════════════
 *
 * TRAE CONDUCTOR Y VEHÍCULO, que la carga anticipada de `operativos` no incluye. Ahí se
 * dejaron fuera a propósito —dos `JOIN` en cada listado de la jornada para un dato que
 * solo la matriz y la pantalla de transporte usan—, y aquí sí hacen falta: son dos de las
 * diez columnas del documento.
 */

import { Injectable } from '@nestjs/common';
import type { CuadroDiario, Prisma } from '@prisma/client';

import { PrismaService } from '../../../prisma/prisma.service';

/** Operativo con todo lo que la matriz imprime. */
export type OperativoDeMatriz = Prisma.OperativoGetPayload<{
  include: {
    formulario: true;
    puntoEncuentro: { include: { zonal: true } };
    tipoControl: true;
    zonales: { include: { zonal: true } };
    instituciones: { include: { institucion: true } };
    personal: { include: { funcionario: true } };
    conductor: true;
    vehiculo: true;
  };
}>;

/** Formulario con sus prefijos, para la cabecera de cada sección. */
export type FormularioDeMatriz = Prisma.FormularioGetPayload<{
  include: { areas: true };
}>;

const RELACIONES = {
  formulario: true,
  puntoEncuentro: { include: { zonal: true } },
  tipoControl: true,
  zonales: { include: { zonal: true }, orderBy: { orden: 'asc' } },
  instituciones: { include: { institucion: true } },
  personal: {
    include: { funcionario: true },
    orderBy: [{ esResponsable: 'desc' }, { id: 'asc' }],
  },
  conductor: true,
  vehiculo: true,
} satisfies Prisma.OperativoInclude;

@Injectable()
export class MatrizRepository {
  constructor(private readonly prisma: PrismaService) {}

  async buscarCuadro(fecha: Date): Promise<CuadroDiario | null> {
    return this.prisma.cuadroDiario.findUnique({ where: { fecha } });
  }

  /**
   * Los nueve formularios vigentes, en el orden de presentación del cuadro.
   *
   * Se traen TODOS, tengan o no operativos: los vacíos son precisamente los que pueden
   * llevar fila de evidencia (RN-53).
   */
  async listarFormularios(): Promise<FormularioDeMatriz[]> {
    return this.prisma.formulario.findMany({
      where: { activo: true },
      include: { areas: true },
      orderBy: { orden: 'asc' },
    });
  }

  /**
   * Todos los operativos de la jornada, con sus relaciones. **Una consulta.**
   *
   * Sin paginar, y es deliberado: la matriz es el documento del día completo. Paginarla
   * produciría un PDF con la mitad del cuadro, que es peor que no tenerlo.
   */
  async listarOperativos(fecha: Date): Promise<OperativoDeMatriz[]> {
    return this.prisma.operativo.findMany({
      where: { activo: true, cuadro: { fecha } },
      include: RELACIONES,
      orderBy: [{ formularioId: 'asc' }, { secuencial: 'asc' }],
    });
  }
}
