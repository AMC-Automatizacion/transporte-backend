/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Aprobar y firmar el cuadro
 * Archivo: aprobacion-cuadro.service.ts
 * Responsabilidad: Aprobar el cuadro del día con la firma electrónica de la Dirección.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-11-14
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 * «APROBAR CUADRO» REEMPLAZA A «CERRAR CUADRO» (decisión del 2026-11-14).
 *
 * Aprobar es cerrar con la firma: el estado interno sigue siendo CERRADO —bloquea toda edición,
 * habilita las órdenes y consolida el historial— y la firma vive en `t_cuadro_firma`. El orden
 * importa, y es lo que hace que un fallo de firma no deje nada a medias:
 *
 *   1. Las comprobaciones del cierre (`CuadroDiarioService.prepararCierre`), sin escribir nada:
 *      estado, condicionante nocturno, aporte compartido y el motivo si hay departamentos sin
 *      aprobar. Un cuadro que no se puede cerrar no llega a firmarse.
 *   2. El PDF «aprobado y firmado» y la firma, con el MISMO servicio de las órdenes (el `.p12` del
 *      Director desde Auth, con su token; el sello lo estampa Auth). La clave vive solo en memoria
 *      durante esta petición y se llama `contrasena`, que la bitácora suprime.
 *   3. Solo si la firma salió bien, el cierre en UNA transacción: estado, PDF firmado cifrado con
 *      su SHA-256 y la auditoría (firmante, titular, hash, motivo y pendientes).
 *
 * Si Auth rechaza la clave o no responde, el cuadro no cambia y el motivo vuelve tal cual.
 * ═══════════════════════════════════════════════════════════════════════════════
 */

import { createHash } from 'node:crypto';

import { Injectable } from '@nestjs/common';
import {
  EstadoAprobacion,
  EstadoCuadro,
  RolDepartamental,
  type CuadroDiario,
} from '@prisma/client';

import type { UsuarioAutenticado } from '../../../common/auth/interfaces/usuario-autenticado.interface';
import {
  cifrarArchivo,
  descifrarArchivo,
} from '../../../common/cifrado/cifrado-archivos';
import { LoggerService } from '../../../common/logger/logger.service';
import { NOMBRE_ROL } from '../../../common/roles/catalogo-roles';
import { ParametroPoliticaService } from '../../configuracion/application/parametro-politica.service';
import { CuadroDiarioService } from '../../cuadro-diario/application/cuadro-diario.service';
import {
  FirmaDigitalClient,
  nombreDelFirmante,
} from '../infrastructure/firma-digital.client';
import { exportarMatrizParaFirmar } from './exportador-matriz-pdf';
import {
  operativosDelDepartamento,
  operativosParciales,
} from './aprobacion-por-persona';
import { MatrizConsolidadaService } from './matriz-consolidada.service';

/** Los tres departamentos que llenan el cuadro, en el orden del organigrama. */
const DEPARTAMENTOS: RolDepartamental[] = [
  RolDepartamental.DMIP_OPERATIVOS,
  RolDepartamental.DMIP_INSPECCIONES,
  RolDepartamental.DMIT_INSTRUCTOR,
];

/** El estado de un departamento en el resumen del modal. */
export type EstadoDepartamentoResumen =
  | EstadoAprobacion
  | 'SIN_INFORMACION'
  | 'SIN_APROBADOR';

/** Lo que muestra el modal «Aprobar cuadro» antes de pedir la clave. */
export interface ResumenAprobacionCuadro {
  estadoCuadro: EstadoCuadro;
  /** Se puede aprobar ahora: las ventanas vencieron y no está firmado. */
  listo: boolean;
  departamentos: {
    departamento: RolDepartamental;
    nombre: string;
    estado: EstadoDepartamentoResumen;
    /** «Aprobado por Pablo Osorio · 09:40», «En revisión», «Sin información registrada»… */
    texto: string;
    operativos: number;
  }[];
  /** Departamentos con operativos que no están APROBADOS: con alguno no se firma (2026-11-17). */
  pendientes: number;
  /**
   * Operativos compartidos con aprobación parcial (2026-11-19): el modal los advierte. Con alguno
   * siempre hay un departamento sin aprobar, así que tampoco se firma.
   */
  operativosParciales: {
    identificador: string;
    aprobados: number;
    total: number;
    texto: string;
    faltan: string[];
  }[];
  formulariosSinInformacion: number;
  operativosConAlerta: number;
  firma: FirmaDelCuadro | null;
}

/** La firma vigente del cuadro, como la ven la pantalla y la auditoría. */
export interface FirmaDelCuadro {
  firmadoEn: string;
  titular: string;
  sha256: string;
}

@Injectable()
export class AprobacionCuadroService {
  constructor(
    private readonly cuadros: CuadroDiarioService,
    private readonly matriz: MatrizConsolidadaService,
    private readonly firma: FirmaDigitalClient,
    private readonly parametros: ParametroPoliticaService,
    private readonly logger: LoggerService,
  ) {}

  /** El resumen del modal: departamentos, formularios sin información y alertas. */
  async resumen(fecha: Date): Promise<ResumenAprobacionCuadro> {
    const [matriz, firma] = await Promise.all([
      this.matriz.componer(fecha),
      this.firmaVigente(fecha),
    ]);

    // Por persona desde el 2026-11-19: cuenta el departamento que solo aporta en un compartido.
    const operativosDe = (departamento: RolDepartamental): number =>
      operativosDelDepartamento(matriz.secciones, departamento);

    const departamentos = DEPARTAMENTOS.map((departamento) => {
      const aprobacion = matriz.aprobaciones.find(
        (fila) => fila.departamento === departamento,
      );
      const operativos = operativosDe(departamento);
      const estado: EstadoDepartamentoResumen = aprobacion
        ? aprobacion.estado
        : operativos === 0
          ? 'SIN_INFORMACION'
          : 'SIN_APROBADOR';
      const texto = aprobacion
        ? aprobacion.texto
        : operativos === 0
          ? 'Sin información registrada'
          : 'Sin Aprobador asignado: no se puede firmar';
      return {
        departamento,
        nombre: NOMBRE_ROL[departamento],
        estado,
        texto,
        operativos,
      };
    });

    return {
      estadoCuadro: matriz.cuadro.estado,
      listo: matriz.cuadro.estado === EstadoCuadro.APROBADO && firma === null,
      departamentos,
      // Desde el 2026-11-17: los departamentos CON operativos que no están aprobados (también los
      // que no tienen Aprobador). Con alguno, no se firma.
      pendientes: departamentos.filter(
        (fila) =>
          fila.operativos > 0 && fila.estado !== EstadoAprobacion.APROBADO,
      ).length,
      operativosParciales: operativosParciales(matriz.secciones),
      formulariosSinInformacion: matriz.totales.formulariosSinCarga,
      operativosConAlerta: matriz.totales.alertas,
      firma,
    };
  }

  /**
   * Aprueba y firma el cuadro de esa fecha. Devuelve el cuadro ya cerrado y su firma. Un fallo de
   * firma (`FirmaRechazadaError`) sale tal cual y el cuadro no cambia.
   */
  async aprobarYFirmar(
    fecha: Date,
    usuario: UsuarioAutenticado,
    contrasena: string,
    motivo: string | null,
  ): Promise<{ cuadro: CuadroDiario; firma: FirmaDelCuadro }> {
    // 1. Que se pueda cerrar, antes de pedir nada a Auth.
    const preparado = await this.cuadros.prepararCierre(fecha, motivo);

    // 2. El PDF aprobado y firmado.
    const firmadoEn = new Date();
    const [matriz, cargo, dependencia, sesion] = await Promise.all([
      this.matriz.componer(fecha),
      this.parametros.obtenerTextoOpcional('MATRIZ_FIRMANTE_CARGO'),
      this.parametros.obtenerTextoOpcional('MATRIZ_FIRMANTE_DEPENDENCIA'),
      this.firma.abrirSesionDeFirma(usuario.tokenAuth ?? null),
    ]);
    const { pdf, ubicacionSello } = await exportarMatrizParaFirmar(matriz, {
      nombre: usuario.nombre,
      cargo,
      dependencia,
      firmadoEn,
    });
    const firmado = await this.firma.firmar(
      sesion,
      contrasena,
      pdf,
      ubicacionSello,
    );
    const sha256 = huella(firmado);
    const titular =
      (await nombreDelFirmante(firmado)) ?? 'Firmado electrónicamente';
    const pendientes =
      preparado.pendientes.length > 0
        ? preparado.pendientes
            .map((fila) => `${fila.departamentoNombre}: ${fila.texto}`)
            .join('; ')
        : null;

    // 3. El cierre, con la firma en la misma transacción.
    const cuadro = await this.cuadros.cerrar(
      fecha,
      usuario.usuarioId,
      motivo,
      async (cliente, abierto) => {
        await this.cuadros.guardarFirma(
          {
            cuadroId: abierto.id,
            pdfCifrado: cifrarArchivo(firmado),
            bytes: firmado.length,
            sha256,
            titular,
            firmadoPor: usuario.usuarioId,
            firmadoEn,
            motivo: preparado.motivo,
            pendientes,
          },
          cliente,
        );
        return [
          { campo: 'firma_sha256', valorNuevo: sha256 },
          { campo: 'firma_titular', valorNuevo: titular },
          { campo: 'firmado_en', valorNuevo: firmadoEn.toISOString() },
        ];
      },
    );

    this.logger.log('Cuadro aprobado y firmado', {
      fecha: fecha.toISOString().slice(0, 10),
      usuario: usuario.usuarioId,
      sha256,
      bytes: firmado.length,
      conPendientes: preparado.pendientes.length,
    });

    return {
      cuadro,
      firma: { firmadoEn: firmadoEn.toISOString(), titular, sha256 },
    };
  }

  /** La firma vigente del cuadro de esa fecha, sin el PDF. */
  async firmaVigente(fecha: Date): Promise<FirmaDelCuadro | null> {
    const fila = await this.cuadros.firmaVigente(fecha);
    return fila
      ? {
          firmadoEn: fila.firmadoEn.toISOString(),
          titular: fila.titular,
          sha256: fila.sha256,
        }
      : null;
  }

  /** El PDF firmado guardado, tal cual (sin regenerarlo), o `null` si no hay firma vigente. */
  async pdfFirmado(fecha: Date): Promise<Buffer | null> {
    const fila = await this.cuadros.firmaVigente(fecha);
    return fila ? descifrarArchivo(Buffer.from(fila.pdfCifrado)) : null;
  }
}

/** SHA-256 en hexadecimal: lo que se guarda y se compara al descargar. */
export function huella(contenido: Buffer): string {
  return createHash('sha256').update(contenido).digest('hex');
}
