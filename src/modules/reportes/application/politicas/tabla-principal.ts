/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Reportes · generador
 * Archivo: tabla-principal.ts
 * Responsabilidad: Armar la tabla de cada reporte, una fila por su grano, con todas las columnas del catálogo.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-10
 *
 * EL GRANO DE CADA TABLA (plan del 2026-11-10, §2):
 *   · Operativos: un REGISTRO (la patrulla 5/6 y el registro por zonas del 8 son una fila, como
 *     cuentan en el cuadro). Es nuevo: hasta hoy solo había agregados.
 *   · Personal: una persona (la misma fila de «Carga por persona»).
 *   · Transporte: una placa (la misma fila de «Uso por vehículo»).
 *   · Zonas: una zonal del maestro, también las que no tuvieron operativos.
 *
 * Cada fila trae TODAS las columnas del catálogo como un objeto `clave → valor`; `proyectar` deja
 * solo las elegidas y en su orden. Puras: no leen la base.
 */

import type { TipoTransporteValor } from '../../../operativos/domain/tipo-transporte';
import { pideVehiculoDaf } from '../../../operativos/domain/tipo-transporte';
import type { FormularioDelAlcance } from './alcance-reporte';
import type { ColumnaCatalogo } from './catalogo-reporte';
import {
  NOMBRE_AREA,
  NOMBRE_DEPARTAMENTO,
  fechaCorta,
} from './documento-reporte';
import type { RegistroDelReporte } from './reporte-operativos';
import type { FilaPorPersona, NivelCarga } from './reporte-personal';
import type { FilaPorVehiculo, TramoDelReporte } from './reporte-transporte';
import type { ReporteZonas } from './reporte-zonas';

/** Lo que va en una celda: texto o número. */
export type Celda = string | number;

/** Una fila con todas las columnas de su catálogo. */
export type FilaTabla = Record<string, Celda>;

export const SIN_DATO = '—';

/** Los mismos nombres que `OPCIONES_TRANSPORTE` del frontend (`utils/tipoTransporte.util.ts`). */
export const NOMBRE_TIPO_TRANSPORTE: Record<TipoTransporteValor, string> = {
  COMPLETO: 'Completo',
  SOLO_MOVILIZACION: 'Solo movilización',
  SOLO_INICIO: 'Solo dejar',
  SOLO_FIN: 'Solo retirar',
  INICIO_Y_FIN: 'Dejar y retirar',
  PROPIOS_MEDIOS: 'Propios medios',
  OTRA_INSTITUCION: 'Vehículo de otra institución',
};

const NOMBRE_NIVEL: Record<NivelCarga, string> = {
  BAJA: 'Baja',
  MEDIA: 'Media',
  ALTA: 'Alta',
};

const NOMBRE_SECTOR: Record<string, string> = {
  NORTE: 'Norte',
  SUR: 'Sur',
  CENTRO: 'Centro',
  VALLE: 'Valle',
};

const NOMBRE_GUARDA: Record<string, string> = {
  GARAJE: 'Garaje',
  DOMICILIO: 'Domicilio',
  TALLER: 'Taller',
};

/** Un número con un decimal, como número (Excel lo trata como tal). */
const unDecimal = (valor: number): number => Math.round(valor * 10) / 10;

const unidos = (valores: readonly string[]): string =>
  valores.length ? valores.join(', ') : SIN_DATO;

/** Las columnas elegidas, en su orden, de cada fila. */
export const proyectar = (
  filas: readonly FilaTabla[],
  columnas: readonly ColumnaCatalogo[],
): Celda[][] =>
  filas.map((fila) => columnas.map((c) => fila[c.clave] ?? SIN_DATO));

// ─── Operativos ──────────────────────────────────────────────────────────────

/** El detalle de un código (`oper_id`), para la fila de su registro. */
export interface DetalleCodigo {
  id: number;
  identificador: string;
  horaInicio: string;
  horaFin: string;
  punto: string | null;
  tipoControl: string | null;
  conductor: string | null;
  placa: string | null;
  zonas: string[];
}

/** «Asignado», «Pendiente», «Propios medios (DAF)» o «No pide vehículo». */
export function estadoDelTransporte(registro: RegistroDelReporte): string {
  if (!pideVehiculoDaf(registro.tipoTransporte)) return 'No pide vehículo';
  if (registro.propiosMedios) return 'Propios medios (DAF)';
  return registro.asignado ? 'Asignado' : 'Pendiente';
}

export function filasOperativos(entrada: {
  registros: readonly RegistroDelReporte[];
  detalles: readonly DetalleCodigo[];
  formularios: readonly FormularioDelAlcance[];
}): FilaTabla[] {
  const detalle = new Map(entrada.detalles.map((d) => [d.id, d]));
  const formulario = new Map(entrada.formularios.map((f) => [f.id, f]));
  return entrada.registros
    .map((registro) => {
      const codigos = registro.operativoIds
        .map((id) => detalle.get(id))
        .filter((d): d is DetalleCodigo => d !== undefined);
      const [primero] = codigos;
      const conVehiculo = codigos.find((c) => c.conductor || c.placa);
      const form = formulario.get(registro.formularioId);
      const fila: FilaTabla = {
        identificador: unidos(codigos.map((c) => c.identificador)),
        fecha: fechaCorta(registro.fecha),
        formulario: form ? `${form.numero} · ${form.codigo}` : SIN_DATO,
        departamento: registro.departamento
          ? NOMBRE_DEPARTAMENTO[registro.departamento]
          : SIN_DATO,
        horario: primero
          ? `${primero.horaInicio}–${primero.horaFin}`
          : SIN_DATO,
        personal: registro.personas.size,
        zonal: unidos([...new Set(codigos.flatMap((c) => c.zonas))]),
        punto: primero?.punto ?? SIN_DATO,
        tipoControl: primero?.tipoControl ?? SIN_DATO,
        transporte: NOMBRE_TIPO_TRANSPORTE[registro.tipoTransporte],
        conductor: conVehiculo?.conductor ?? SIN_DATO,
        placa: conVehiculo?.placa ?? SIN_DATO,
        estado: estadoDelTransporte(registro),
      };
      // Por fecha y, dentro del día, por identificador.
      return {
        orden: `${registro.fecha}|${primero?.identificador ?? ''}`,
        fila,
      };
    })
    .sort((a, b) => a.orden.localeCompare(b.orden, 'es'))
    .map(({ fila }) => fila);
}

// ─── Personal ────────────────────────────────────────────────────────────────

export function filasPersonal(entrada: {
  porPersona: readonly FilaPorPersona[];
  /** Días de ausencia dentro del periodo, por `func_id`. */
  ausencias: ReadonlyMap<number, number>;
}): FilaTabla[] {
  return entrada.porPersona.map((p) => ({
    persona: p.nombre,
    cargo: p.cargo ?? SIN_DATO,
    area: NOMBRE_AREA[p.area] ?? p.area,
    operativos: p.operativos,
    horas: unDecimal(p.horas),
    nivelCarga: NOMBRE_NIVEL[p.nivelCarga],
    ausencias: entrada.ausencias.get(p.id) ?? 0,
  }));
}

// ─── Transporte ──────────────────────────────────────────────────────────────

/** La última guarda final de una placa en el periodo. */
export interface GuardaDelReporte {
  placa: string;
  fecha: string;
  tipo: string | null;
  domicilio: boolean;
  ubicacion: string | null;
}

/** «Garaje (Bodega norte) · 08/11/2026». */
export function textoDeGuarda(guarda: GuardaDelReporte | undefined): string {
  if (!guarda) return SIN_DATO;
  const tipo = guarda.tipo ?? (guarda.domicilio ? 'DOMICILIO' : null);
  const nombre = tipo ? (NOMBRE_GUARDA[tipo] ?? tipo) : 'Sin tipo';
  const lugar = guarda.ubicacion ? ` (${guarda.ubicacion})` : '';
  return `${nombre}${lugar} · ${fechaCorta(guarda.fecha)}`;
}

export function filasTransporte(entrada: {
  porVehiculo: readonly FilaPorVehiculo[];
  tramos: readonly TramoDelReporte[];
  registros: readonly RegistroDelReporte[];
  guardas: readonly GuardaDelReporte[];
}): FilaTabla[] {
  // Un registro con varios códigos se cuenta una vez por placa.
  const registroDe = new Map<number, number>();
  entrada.registros.forEach((registro, indice) => {
    for (const id of registro.operativoIds) registroDe.set(id, indice);
  });
  const atendidos = new Map<string, Set<number>>();
  for (const tramo of entrada.tramos) {
    if (!tramo.placa || tramo.operativoId === null) continue;
    const indice = registroDe.get(tramo.operativoId);
    if (indice === undefined) continue;
    const suyos = atendidos.get(tramo.placa) ?? new Set<number>();
    suyos.add(indice);
    atendidos.set(tramo.placa, suyos);
  }
  // La guarda más reciente del periodo por placa.
  const guarda = new Map<string, GuardaDelReporte>();
  for (const g of entrada.guardas) {
    const previa = guarda.get(g.placa);
    if (!previa || g.fecha > previa.fecha) guarda.set(g.placa, g);
  }
  return entrada.porVehiculo.map((v) => ({
    placa: v.placa,
    conductor:
      v.conductores > 1
        ? `${v.conductor} (+${v.conductores - 1})`
        : v.conductor,
    traslados: v.traslados,
    horas: unDecimal(v.horas),
    operativosAtendidos: atendidos.get(v.placa)?.size ?? 0,
    hojaRuta: `${v.hojasEmitidas} de ${v.hojasTotal} emitidas`,
    guardaFinal: textoDeGuarda(guarda.get(v.placa)),
  }));
}

// ─── Zonas ───────────────────────────────────────────────────────────────────

export function filasZonas(entrada: {
  reporte: ReporteZonas;
  registros: readonly RegistroDelReporte[];
  cobertura: readonly { operativoId: number; zonaId: number }[];
  formularios: readonly FormularioDelAlcance[];
  /** Sector de cada zonal (`zona_sector`), si lo tiene. */
  sectores: ReadonlyMap<number, string | null>;
}): FilaTabla[] {
  const numero = new Map(entrada.formularios.map((f) => [f.id, f.numero]));
  const zonasDe = new Map<number, Set<number>>();
  for (const { operativoId, zonaId } of entrada.cobertura) {
    const suyas = zonasDe.get(operativoId) ?? new Set<number>();
    suyas.add(zonaId);
    zonasDe.set(operativoId, suyas);
  }
  const formulariosDe = new Map<number, Set<number>>();
  for (const registro of entrada.registros) {
    const zonas = new Set(
      registro.operativoIds.flatMap((id) => [...(zonasDe.get(id) ?? [])]),
    );
    for (const zonaId of zonas) {
      const suyos = formulariosDe.get(zonaId) ?? new Set<number>();
      const n = numero.get(registro.formularioId);
      if (n !== undefined) suyos.add(n);
      formulariosDe.set(zonaId, suyos);
    }
  }
  const sector = (zonaId: number): string => {
    const valor = entrada.sectores.get(zonaId);
    return valor ? (NOMBRE_SECTOR[valor] ?? valor) : SIN_DATO;
  };
  const formularios = (zonaId: number): string =>
    unidos(
      [...(formulariosDe.get(zonaId) ?? [])].sort((a, b) => a - b).map(String),
    );
  return [
    ...entrada.reporte.porZonal.map((z) => ({
      zonal: z.zona,
      sector: sector(z.zonaId),
      operativos: z.operativos,
      personas: z.personas,
      pct: z.pct ?? SIN_DATO,
      formularios: formularios(z.zonaId),
    })),
    ...entrada.reporte.zonasSinOperativos.map((z) => ({
      zonal: z.zona,
      sector: sector(z.zonaId),
      operativos: 0,
      personas: 0,
      pct: 0,
      formularios: SIN_DATO,
    })),
  ];
}
