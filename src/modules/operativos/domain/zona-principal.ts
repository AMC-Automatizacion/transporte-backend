/**
 * ¿Es este identificador de la ZONA PRINCIPAL de su registro? (2026-10-28, registro por zonas).
 *
 * Los listados (Mis operativos, Jornada, Matriz y su PDF) agrupan el bloque de la persona por zona
 * y ponen la principal primero. `zonaPrincipalId` es la zona guardada en `t_registro_operativo`;
 * `null` o ausente: el operativo no es de un registro por zonas, y la respuesta lleva `null`.
 */
export function esZonaPrincipal(operativo: {
  zonales: readonly { zonalId: number }[];
  zonaPrincipalId?: number | null;
}): boolean | null {
  if (operativo.zonaPrincipalId == null) return null;
  return operativo.zonales[0]?.zonalId === operativo.zonaPrincipalId;
}

/** Los registros por zonas de una lista, sin repetir: lo que hay que preguntar a la base. */
export function gruposPorZonas(
  operativos: readonly {
    grupoRegistro: string;
    formulario: { cantidadPorZona: boolean };
  }[],
): string[] {
  return [
    ...new Set(
      operativos
        .filter((operativo) => operativo.formulario.cantidadPorZona)
        .map((operativo) => operativo.grupoRegistro),
    ),
  ];
}
