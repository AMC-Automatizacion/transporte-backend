/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Identidad y acceso
 * Archivo: usuarios-prueba.ts
 * Responsabilidad: Catálogo de perfiles simulados mientras no exista identidad real.
 * Desarrollador: Steven Matute
 * Fecha: 2026-08-05
 *
 * TEMPORAL. Este archivo se ELIMINA en la etapa E12, junto con el modo provisional
 * del IdentidadGuard. Es el espejo en el servidor de `config/usuariosPrueba.ts` del
 * frontend, y los identificadores coinciden con los de allí.
 *
 * POR QUÉ EL ROL NO VIAJA EN LA CABECERA. El cliente indica QUIÉN dice ser; el rol
 * que le corresponde lo decide el servidor con esta tabla. Aunque el modo sea
 * provisional, un cliente no puede reclamar un rol que no le pertenece cambiando una
 * cabecera. Es la misma idea que sostiene toda la cadena: la autorización se verifica
 * en el servidor, con independencia de lo que muestre o envíe la interfaz.
 */

import { RolDepartamental } from '@prisma/client';

import type { UsuarioAutenticado } from './interfaces/usuario-autenticado.interface';

/** Perfil de prueba, sin el arreglo `roles`, que se deriva. */
type PerfilPrueba = Omit<UsuarioAutenticado, 'roles' | 'id'>;

const PERFILES: PerfilPrueba[] = [
  {
    usuarioId: 1,
    nombre: 'Asistente de Operativos',
    email: 'dmip.operativos@amc.gob.ec',
    rol: RolDepartamental.DMIP_OPERATIVOS,
  },
  {
    usuarioId: 2,
    nombre: 'Asistente de Inspecciones',
    email: 'dmip.inspecciones@amc.gob.ec',
    rol: RolDepartamental.DMIP_INSPECCIONES,
  },
  {
    usuarioId: 3,
    nombre: 'Responsable de Instrucción',
    email: 'dmit.instruccion@amc.gob.ec',
    rol: RolDepartamental.DMIT_INSTRUCTOR,
  },
  {
    usuarioId: 4,
    nombre: 'Analista de Transportes',
    email: 'daf.transportes@amc.gob.ec',
    rol: RolDepartamental.DAF,
  },
  {
    usuarioId: 5,
    nombre: 'Dirección',
    email: 'direccion@amc.gob.ec',
    rol: RolDepartamental.DIRECTOR,
  },
  {
    usuarioId: 6,
    nombre: 'Administrador del sistema',
    email: 'administrador@amc.gob.ec',
    rol: RolDepartamental.ADMINISTRADOR,
  },
];

/** Devuelve el perfil de prueba con ese identificador, si existe. */
export function buscarPerfilPrueba(
  usuarioId: number,
): UsuarioAutenticado | undefined {
  const perfil = PERFILES.find(
    (candidato) => candidato.usuarioId === usuarioId,
  );
  if (!perfil) return undefined;

  return {
    ...perfil,
    id: String(perfil.usuarioId),
    roles: [perfil.rol],
  };
}

/** Perfiles disponibles, para diagnóstico. */
export const PERFILES_PRUEBA_DISPONIBLES = PERFILES.map(
  (perfil) => `${perfil.usuarioId}=${perfil.rol}`,
).join(', ');
