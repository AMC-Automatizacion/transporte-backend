/**
 * Microservicio: transporte
 * Módulo: Cuadro de Colores
 * Feature: Formularios y catálogos
 * Archivo: zonales.controller.ts
 * Responsabilidad: Exponer el catálogo de zonales administrativas.
 * Desarrollador: Jose Sosa
 * Fecha: 2026-08-05
 *
 * NACIÓ COMO LAS ONCE FILAS FIJAS: las diez del Distrito más el ámbito DMQ. Del 2026-09-04 al
 * 2026-10-13 el administrador creaba zonales aquí desde Catálogos; con la zonal por formulario esa
 * alta pasó a `t_zonal_formulario` y estas filas quedaron como la ZONA DE LA CIUDAD. Desde el
 * 2026-11-05 se administran en su propia pantalla, «Zonas de la ciudad»
 * (`zonas-ciudad.controller.ts`). El ámbito distrital (DMQ) no se administra: es único y ya existe.
 *
 * Desde el 2026-09-02 esta lista ya no es lo que se ofrece al registrar. RN-18 decía que la
 * lista no se filtraba nunca, con fuente en entrevista: el matrizador fue explícito en que
 * no cambia de una pantalla a otra. La revocó el insumo de catálogos de esa fecha, en el
 * que cuatro formularios son distritales: ofrecerles las diez administraciones zonales era
 * ofrecerles diez caminos sin salida, porque el punto de encuentro es obligatorio y ninguno
 * admite captura libre. Para registrar se usa `CatalogosRepository.zonalesDeFormulario`.
 *
 * ESTA SIGUE ENTERA porque la leen personal, flota y la cobertura de Instrucción, que trabajan
 * con las zonas de la ciudad y no con las de un formulario. Con `incluirInactivas` trae también
 * las desactivadas, para mostrar la de una ficha que ya no se ofrece.
 *
 * Endpoint propio y no anidado bajo formularios porque el catálogo no depende de
 * ninguno: la pantalla lo consulta una vez y lo reutiliza.
 */

import { Controller, Get, Query, UseGuards } from '@nestjs/common';

import { IdentidadGuard } from '../../../common/auth/guards/identidad.guard';
import { PermisosGuard } from '../../../common/auth/guards/permisos.guard';
import { CatalogosService } from '../application/catalogos.service';
import {
  aZonalResponse,
  type ZonalResponseDto,
} from './dto/catalogos-response.dto';

@Controller('zonales')
@UseGuards(IdentidadGuard, PermisosGuard)
export class ZonalesController {
  constructor(private readonly catalogos: CatalogosService) {}

  /**
   * `incluirInactivas=true` solo lo pide la pantalla de catálogos, que necesita ver las
   * desactivadas para poder reactivarlas. Por omisión salen solo las vigentes, que es lo
   * que espera cualquier otro consumidor.
   */
  @Get()
  async listar(
    @Query('incluirInactivas') incluirInactivas?: string,
  ): Promise<ZonalResponseDto[]> {
    const zonales = await this.catalogos.listarZonales(
      incluirInactivas === 'true',
    );
    return zonales.map(aZonalResponse);
  }
}
