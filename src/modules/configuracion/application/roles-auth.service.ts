/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Homologación de roles
 * Archivo: roles-auth.service.ts
 * Responsabilidad: Gobernar la correspondencia entre los roles de Auth central y los del módulo.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-08-19
 *
 * QUÉ SE PUEDE HACER AQUÍ Y QUÉ NO, porque la distinción es el fondo de esta pieza:
 *
 *   · Registrar un rol de Auth que corresponda a un rol que YA existe en el módulo es un
 *     alta. Si mañana Auth separa la DAF en dos zonas, son dos filas apuntando a `DAF`.
 *     No hace falta migración ni desplegar.
 *
 *   · Un actor genuinamente NUEVO —un «Auditor» que solo lee— NO se crea desde aquí, y
 *     no es una limitación que haya que sortear: un rol del módulo necesita que alguien
 *     defina qué formularios posee, si tiene ventana de carga y qué le permiten las
 *     cuatro guardas. Si bastara una fila, existirían roles cuyo comportamiento no está
 *     escrito en ninguna parte y las guardas los tratarían como desconocidos.
 *
 * LA AUDITORÍA SE ESCRIBE DENTRO DE LA TRANSACCIÓN, como toda escritura del módulo: una
 * evidencia que puede perderse ante un fallo parcial no sirve como evidencia (DA-09).
 */

import { Injectable, Logger } from '@nestjs/common';
import { RolDepartamental, type RolAuth } from '@prisma/client';

import { AuditoriaService } from '../../../common/auditoria/auditoria.service';
import { CODIGOS_ERROR } from '../../../common/errors/codigos-error';
import {
  RecursoNoEncontradoError,
  ReglaNegocioError,
  ValidacionError,
} from '../../../common/errors/errores-dominio';
import { appConfig } from '../../../config/app.config';
import {
  RolesAuthCentralClient,
  type RolDeAuth,
} from '../infrastructure/roles-auth-central.client';
import {
  RolesAuthRepository,
  type CambiosRolAuth,
} from '../infrastructure/roles-auth.repository';
import { ParametroPoliticaService } from './parametro-politica.service';

/** El prefijo con que se reconocen en Auth los roles de Transporte, si el parámetro falta. */
const PREFIJO_POR_OMISION = 'Transporte - ';

/** Lo que devuelve «roles disponibles»: los de Transporte en Auth aún sin correspondencia. */
export interface RolesDisponibles {
  disponible: boolean;
  /** Por qué no se pudo consultar Auth, si no se pudo. */
  motivo: string | null;
  /** Del más nuevo al más antiguo (por id: Auth no entrega la fecha de creación). */
  roles: { id: number; nombre: string }[];
}

/** El veredicto sobre un id escrito a mano, para decirlo junto al campo. */
export type VerificacionIdAuth =
  | { estado: 'disponible'; nombre: string }
  | {
      estado: 'registrado';
      nombre: string;
      rol: RolDepartamental;
    }
  | { estado: 'inexistente' }
  | { estado: 'otro-modulo'; nombre: string }
  | { estado: 'sin-prefijo'; nombre: string }
  | { estado: 'sin-auth'; motivo: string };

/** Lo que ve la pantalla de administración: la correspondencia y sus huecos. */
export interface PanoramaRolesAuth {
  correspondencias: RolAuth[];
  /** Roles del módulo sin rol de Auth activo. Hoy: `FUNCIONARIO`. */
  sinCorrespondencia: RolDepartamental[];
}

@Injectable()
export class RolesAuthService {
  private readonly logger = new Logger(RolesAuthService.name);

  constructor(
    private readonly repositorio: RolesAuthRepository,
    private readonly auditoria: AuditoriaService,
    private readonly parametros: ParametroPoliticaService,
    private readonly authCentral: RolesAuthCentralClient,
  ) {}

  /**
   * LOS ROLES DE TRANSPORTE EN AUTH QUE AÚN NO TIENEN CORRESPONDENCIA (2026-11-12): del subsistema
   * del cuadro y con el prefijo del parámetro `ROLES_AUTH_PREFIJO`. Se excluye todo id ya
   * registrado aquí, activo o no: uno desactivado se reactiva o se edita, no se duplica. Del más
   * nuevo al más antiguo, por id. `actualizar` salta la caché de 60 s del cliente.
   */
  async disponibles(
    tokenAuth: string | null | undefined,
    actualizar = false,
  ): Promise<RolesDisponibles> {
    const lectura = await this.authCentral.listar(tokenAuth, actualizar);
    if (!lectura.disponible) {
      return { disponible: false, motivo: lectura.motivo, roles: [] };
    }
    const prefijo = await this.prefijo();
    const registrados = new Set(
      (await this.repositorio.listar()).map((fila) => fila.idAuth),
    );
    return {
      disponible: true,
      motivo: null,
      roles: lectura.datos
        .filter(
          (rol) =>
            this.clasificar(rol, prefijo) === 'transporte' &&
            !registrados.has(rol.id),
        )
        .sort((a, b) => b.id - a.id)
        .map((rol) => ({ id: rol.id, nombre: rol.nombre })),
    };
  }

  /** El veredicto sobre un id escrito a mano: libre, ya registrado, inexistente u otro módulo. */
  async verificar(
    idAuth: number,
    tokenAuth: string | null | undefined,
  ): Promise<VerificacionIdAuth> {
    const existente = await this.repositorio.buscarPorIdAuth(idAuth);
    if (existente) {
      return {
        estado: 'registrado',
        nombre: existente.nombreAuth,
        rol: existente.rol,
      };
    }
    const lectura = await this.authCentral.buscar(tokenAuth, idAuth);
    if (!lectura.disponible)
      return { estado: 'sin-auth', motivo: lectura.motivo };
    if (!lectura.datos) return { estado: 'inexistente' };
    const clase = this.clasificar(lectura.datos, await this.prefijo());
    if (clase !== 'transporte') {
      return { estado: clase, nombre: lectura.datos.nombre };
    }
    return { estado: 'disponible', nombre: lectura.datos.nombre };
  }

  async consultar(): Promise<PanoramaRolesAuth> {
    const [correspondencias, sinCorrespondencia] = await Promise.all([
      this.repositorio.listar(),
      this.repositorio.rolesSinCorrespondencia(),
    ]);
    // El Aprobador genérico se retiró el 2026-11-13: no se pide crearlo en Auth. Los tres de
    // ahora sí aparecen, cada uno por separado, mientras no tengan correspondencia.
    return {
      correspondencias,
      sinCorrespondencia: sinCorrespondencia.filter(
        (rol) => rol !== RolDepartamental.APROBADOR,
      ),
    };
  }

  async crear(
    usuarioId: number,
    rolUsuario: RolDepartamental,
    datos: {
      idAuth: number;
      nombreAuth: string;
      rol: RolDepartamental;
      subsistema: number;
    },
    tokenAuth?: string | null,
  ): Promise<RolAuth> {
    exigirRolVigente(datos.rol);
    const existente = await this.repositorio.buscarPorIdAuth(datos.idAuth);
    if (existente) {
      throw new ReglaNegocioError(
        CODIGOS_ERROR.ROL_AUTH_YA_REGISTRADO,
        `El identificador ${datos.idAuth} ya está registrado y corresponde a ${existente.rol}. ` +
          'Si el rol cambió de significado en Auth, edite la correspondencia en lugar de crear otra.',
        { idAuth: datos.idAuth },
      );
    }

    // CON AUTH LEGIBLE, AUTH MANDA (2026-11-12): el id tiene que existir allí, ser del subsistema
    // del cuadro y llevar el prefijo, y el nombre es el de Auth, no el que se escribió. Si Auth no
    // se puede leer, se guarda con el control de duplicados y queda dicho en el registro.
    let nombreAuth = datos.nombreAuth;
    const enAuth = await this.authCentral.buscar(tokenAuth, datos.idAuth);
    if (enAuth.disponible) {
      if (!enAuth.datos) {
        throw new ValidacionError(
          `El ${datos.idAuth} no existe en Auth central.`,
          { idAuth: datos.idAuth },
        );
      }
      const clase = this.clasificar(enAuth.datos, await this.prefijo());
      if (clase === 'otro-modulo') {
        throw new ValidacionError(
          `El ${datos.idAuth} (${enAuth.datos.nombre}) es de otro subsistema de Auth, no de SIGOC.`,
          { idAuth: datos.idAuth },
        );
      }
      if (clase === 'sin-prefijo') {
        throw new ValidacionError(
          `El ${datos.idAuth} (${enAuth.datos.nombre}) no es un rol de Transporte: su nombre no empieza por «${await this.prefijo()}».`,
          { idAuth: datos.idAuth },
        );
      }
      nombreAuth = enAuth.datos.nombre;
    } else {
      this.logger.warn(
        `Correspondencia del rol ${datos.idAuth} guardada SIN verificar en Auth central (no se pudo leer).`,
      );
    }

    return this.repositorio.ejecutarEnTransaccion(async (cliente) => {
      const creado = await this.repositorio.crear(
        { ...datos, nombreAuth },
        cliente,
      );
      await this.auditoria.registrar(
        {
          entidad: 't_rol_auth',
          entidadId: creado.idAuth,
          accion: 'CREAR',
          usuario: usuarioId,
          rol: rolUsuario,
          cambios: [
            { campo: 'nombreAuth', valorNuevo: creado.nombreAuth },
            { campo: 'rol', valorNuevo: creado.rol },
          ],
        },
        cliente,
      );
      return creado;
    });
  }

  async actualizar(
    usuarioId: number,
    rolUsuario: RolDepartamental,
    idAuth: number,
    cambios: CambiosRolAuth,
  ): Promise<RolAuth> {
    const previo = await this.exigir(idAuth);
    if (cambios.rol) exigirRolVigente(cambios.rol);

    return this.repositorio.ejecutarEnTransaccion(async (cliente) => {
      const actualizado = await this.repositorio.actualizar(
        idAuth,
        cambios,
        cliente,
      );
      await this.auditoria.registrar(
        {
          entidad: 't_rol_auth',
          entidadId: idAuth,
          accion: 'ACTUALIZAR',
          usuario: usuarioId,
          rol: rolUsuario,
          cambios: [
            {
              campo: 'nombreAuth',
              valorAnterior: previo.nombreAuth,
              valorNuevo: actualizado.nombreAuth,
            },
            {
              campo: 'rol',
              valorAnterior: previo.rol,
              valorNuevo: actualizado.rol,
            },
            {
              campo: 'activo',
              valorAnterior: String(previo.activo),
              valorNuevo: String(actualizado.activo),
            },
          ],
        },
        cliente,
      );
      return actualizado;
    });
  }

  /**
   * Baja lógica.
   *
   * SE AVISA SI ES LA ÚLTIMA de su rol, y no se impide: puede ser precisamente lo que el
   * administrador quiere al retirar un rol de Auth. Pero desactivar la única
   * correspondencia de, por ejemplo, `DIRECTOR` deja a ese perfil sin forma de entrar, y
   * eso debe verse antes y no descubrirse cuando alguien no puede trabajar.
   */
  async desactivar(
    usuarioId: number,
    rolUsuario: RolDepartamental,
    idAuth: number,
  ): Promise<{ rolAuth: RolAuth; eraLaUnica: boolean }> {
    const previo = await this.exigir(idAuth);

    const correspondencias = await this.repositorio.listar();
    const eraLaUnica =
      correspondencias.filter((c) => c.rol === previo.rol && c.activo)
        .length === 1;

    const rolAuth = await this.repositorio.ejecutarEnTransaccion(
      async (cliente) => {
        const desactivado = await this.repositorio.desactivar(idAuth, cliente);
        await this.auditoria.registrar(
          {
            entidad: 't_rol_auth',
            entidadId: idAuth,
            accion: 'ELIMINAR',
            usuario: usuarioId,
            rol: rolUsuario,
            cambios: [
              { campo: 'activo', valorAnterior: 'true', valorNuevo: 'false' },
            ],
          },
          cliente,
        );
        return desactivado;
      },
    );

    return { rolAuth, eraLaUnica };
  }

  private async exigir(idAuth: number): Promise<RolAuth> {
    const fila = await this.repositorio.buscarPorIdAuth(idAuth);
    if (!fila) {
      throw new RecursoNoEncontradoError(
        `No existe una correspondencia registrada para el rol ${idAuth} de Auth central.`,
        { idAuth },
      );
    }
    return fila;
  }

  /** De Transporte: del subsistema del cuadro y con el prefijo. Si no, por qué no. */
  private clasificar(
    rol: RolDeAuth,
    prefijo: string,
  ): 'transporte' | 'otro-modulo' | 'sin-prefijo' {
    if (rol.subsistemaId !== this.subsistema()) return 'otro-modulo';
    return rol.nombre.startsWith(prefijo) ? 'transporte' : 'sin-prefijo';
  }

  private async prefijo(): Promise<string> {
    return (
      (await this.parametros.obtenerTextoOpcional('ROLES_AUTH_PREFIJO')) ||
      PREFIJO_POR_OMISION
    );
  }

  /** El subsistema del cuadro en Auth. SIGOC es el 11 si no está configurado. */
  private subsistema(): number {
    return appConfig.sesion.subsistemaIdAuth || 11;
  }
}

/**
 * El Aprobador genérico se retiró el 2026-11-13: una correspondencia nueva apunta al Aprobador del
 * departamento, que ya trae el departamento fijo. No hay departamento aparte que elegir.
 */
function exigirRolVigente(rol: RolDepartamental): void {
  if (rol === RolDepartamental.APROBADOR) {
    throw new ValidacionError(
      'El rol Aprobador genérico se retiró: elija el Aprobador del departamento (Unidad de Operativos, Inspecciones o Instrucción).',
      { campo: 'rol' },
    );
  }
}
