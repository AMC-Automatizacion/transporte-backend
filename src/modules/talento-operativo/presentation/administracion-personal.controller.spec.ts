/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Personal y disponibilidad (P-07)
 * Archivo: administracion-personal.controller.spec.ts
 * Responsabilidad: Que el maestro se acote por quien pregunta y no por lo que pida.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-08-27
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 * PER-09 · CADA DEPARTAMENTO VE A SU GENTE. EL ADMINISTRADOR, A TODA.
 *
 * Hasta el 2026-08-27 este endpoint tomaba `direccion` y `area` del `query` **tal cual y
 * sin mirar al usuario**: los tres roles departamentales se descargaban el maestro entero
 * —cédulas y teléfonos de toda la AMC— y la pantalla se limitaba a filtrar en memoria lo
 * que ya tenía en el navegador. Un filtro de cliente no es una restricción: basta con
 * mirar la respuesta de red.
 *
 * ESTAS PRUEBAS SON UNITARIAS **A PROPÓSITO**, aunque exista la batería de integración.
 * `npm test` corre `*.spec.ts` y **no** los `*.integracion-spec.ts`, que necesitan la base
 * aislada. Una restricción de lectura de datos personales no puede depender de que alguien
 * se acuerde de levantar un contenedor.
 *
 * La segunda es la que discrimina: la primera pasaría con el filtro que ya había —tomado
 * del `query`—, y solo la segunda distingue «acotado por quién pregunta» de «acotado por
 * lo que pide».
 * ═══════════════════════════════════════════════════════════════════════════════
 */

import { RolDepartamental } from '@prisma/client';

import { AdministracionPersonalController } from './administracion-personal.controller';
import type { UsuarioAutenticado } from '../../../common/auth/interfaces/usuario-autenticado.interface';
import type { DisponibilidadService } from '../application/disponibilidad.service';
import type { FuncionariosService } from '../application/funcionarios.service';

/** Quien pregunta, con los roles que le dio Auth. */
const usuario = (...roles: RolDepartamental[]): UsuarioAutenticado =>
  ({ usuarioId: 1, rol: roles[0], roles }) as unknown as UsuarioAutenticado;

const armar = () => {
  const listar = jest.fn().mockResolvedValue([]);

  const controlador = new AdministracionPersonalController(
    { listar } as unknown as FuncionariosService,
    {} as unknown as DisponibilidadService,
  );

  return { controlador, listar };
};

/** El filtro con el que el controlador acabó llamando al servicio. */
const filtroUsado = (listar: jest.Mock): { direccion?: unknown } => {
  const [primeraLlamada] = listar.mock.calls as [{ direccion?: unknown }][];

  return primeraLlamada[0];
};

describe('P-07 · el maestro se acota al departamento de quien consulta', () => {
  it('un rol departamental solo pide su propia dirección', async () => {
    const { controlador, listar } = armar();

    await controlador.listar(usuario(RolDepartamental.DMIP_OPERATIVOS));

    expect(filtroUsado(listar).direccion).toEqual([
      RolDepartamental.DMIP_OPERATIVOS,
    ]);
  });

  /**
   * ES LA QUE DISCRIMINA. Si el filtro volviera a salir del `query`, esta cae y las
   * demás no: son 200 con datos ajenos dentro, que es la forma en que estas fugas pasan
   * inadvertidas.
   */
  it('y pedir a mano la dirección de otro no le ensancha la vista', async () => {
    const { controlador, listar } = armar();

    await controlador.listar(
      usuario(RolDepartamental.DMIP_OPERATIVOS),
      RolDepartamental.DMIP_INSPECCIONES,
    );

    expect(filtroUsado(listar).direccion).toEqual([
      RolDepartamental.DMIP_OPERATIVOS,
    ]);
  });

  it('quien tiene dos departamentos ve la unión de los dos', async () => {
    // Es lo que este sistema hace en todas partes con las personas de varios roles.
    const { controlador, listar } = armar();

    await controlador.listar(
      usuario(
        RolDepartamental.DMIP_OPERATIVOS,
        RolDepartamental.DMIT_INSTRUCTOR,
      ),
    );

    expect(filtroUsado(listar).direccion).toEqual([
      RolDepartamental.DMIP_OPERATIVOS,
      RolDepartamental.DMIT_INSTRUCTOR,
    ]);
  });

  it('el administrador no queda acotado', async () => {
    const { controlador, listar } = armar();

    await controlador.listar(usuario(RolDepartamental.ADMINISTRADOR));

    expect(filtroUsado(listar).direccion).toBeUndefined();
  });

  it('y el administrador sí puede acotar a mano, que es su desplegable', async () => {
    const { controlador, listar } = armar();

    await controlador.listar(
      usuario(RolDepartamental.ADMINISTRADOR),
      RolDepartamental.DMIT_INSTRUCTOR,
    );

    expect(filtroUsado(listar).direccion).toBe(
      RolDepartamental.DMIT_INSTRUCTOR,
    );
  });

  /**
   * UN PERFIL SIN DEPARTAMENTO NO VE A NADIE, y no debe caer en «sin filtro».
   *
   * Hoy no llega hasta aquí —el `@Roles` de la clase lo corta antes— pero el día que se
   * añada un rol a esa lista, la diferencia entre lista vacía y maestro completo es la
   * diferencia entre un hueco visible y una fuga silenciosa.
   */
  it('un rol sin personal propio no recibe el maestro entero', async () => {
    const { controlador, listar } = armar();

    await controlador.listar(usuario(RolDepartamental.DAF));

    expect(filtroUsado(listar).direccion).toEqual([]);
  });
});
