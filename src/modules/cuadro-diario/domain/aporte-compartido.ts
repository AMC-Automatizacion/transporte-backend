/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Cierre del cuadro diario
 * Archivo: aporte-compartido.ts
 * Responsabilidad: Decidir qué operativos de formulario compartido siguen sin el aporte del otro
 *                  departamento, midiendo POR REGISTRO.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-10-27
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 * EL APORTE SE MIDE POR REGISTRO, NO POR OPERATIVO (2026-10-27, defecto del cierre).
 *
 * Desde el 2026-09-17 el aporte del DMIT a una patrulla (Form 6) NO suma al operativo del
 * inspector: crea su propio operativo (INECU) en el mismo registro. Medido operativo por
 * operativo, el IGNECU y el ITNECU nunca tienen a nadie del DMIT y el cierre quedaba bloqueado
 * con la patrulla completa («falta DMIT_INSTRUCTOR»). Es el mismo defecto que la composición
 * (RN-31/32) corrigió el 2026-10-22.
 *
 * Qué es un registro lo dice `esLoteDeRegistro` (formularios `variosPorPersona`, sin el
 * adicional), la misma vara de la composición y de las pantallas. Un formulario de un operativo
 * —como el 4, donde el DMIT aporta DENTRO del operativo— se sigue midiendo por operativo.
 *
 * Sigue contando a quien aportó EL ROL compartido (`aper_asignado_por_rol`), no a quien sea del
 * área: es el criterio del máximo del cupo.
 * ═══════════════════════════════════════════════════════════════════════════════
 */
import { esLoteDeRegistro } from '../../operativos/domain/registro-operativo';

/** Un operativo de formulario compartido, con lo justo para medir su aporte. */
export interface CandidatoAporte<R extends string> {
  identificador: string;
  grupoRegistro: string;
  origenId: number | null;
  formulario: {
    nombre: string;
    variosPorPersona: boolean;
    /** Los roles que APORTAN a este formulario. */
    roles: readonly { rol: R }[];
  };
  personal: readonly { asignadoPorRol: R }[];
}

/** Un operativo al que le falta el aporte de un rol. */
export interface FaltaDeAporte<R extends string> {
  identificador: string;
  formularioNombre: string;
  rolCompartido: R;
}

/**
 * Los operativos cuyo REGISTRO no tiene a nadie asignado por cada rol que aporta. Un registro
 * completo no deja pendiente a ninguno de sus códigos; uno incompleto los nombra a todos.
 */
export function faltantesDeAporte<R extends string>(
  candidatos: readonly CandidatoAporte<R>[],
): FaltaDeAporte<R>[] {
  const registroDe = (operativo: CandidatoAporte<R>): string =>
    esLoteDeRegistro(operativo)
      ? operativo.grupoRegistro
      : `operativo:${operativo.identificador}`;

  const aportadoPorRegistro = new Map<string, Set<R>>();
  for (const operativo of candidatos) {
    const clave = registroDe(operativo);
    const roles = aportadoPorRegistro.get(clave) ?? new Set<R>();
    for (const fila of operativo.personal) roles.add(fila.asignadoPorRol);
    aportadoPorRegistro.set(clave, roles);
  }

  /*
    UN FORMULARIO PUEDE TENER VARIOS QUE APORTEN. Hoy cada uno tiene uno, pero el modelo lo admite
    desde el 2026-08-25 y contar solo el primero dejaría pasar en silencio al segundo.
  */
  return candidatos.flatMap((operativo) =>
    operativo.formulario.roles
      .filter(
        (participante) =>
          !aportadoPorRegistro
            .get(registroDe(operativo))
            ?.has(participante.rol),
      )
      .map((participante) => ({
        identificador: operativo.identificador,
        formularioNombre: operativo.formulario.nombre,
        rolCompartido: participante.rol,
      })),
  );
}
