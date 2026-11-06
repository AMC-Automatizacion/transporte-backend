/**
 * RANGOS DE IDENTIFICADORES (2026-10-28, registro por zonas del 8).
 *
 * Una zona con 13 identificadores no se lista uno por uno: «IG-030 a IG-042». Se quita la fecha
 * del identificador (`IG-030-28-OCT-2026` → `IG-030`, como `formaCorta` de la matriz), se ordena
 * por prefijo y número, y cada racha consecutiva se escribe como un rango. Un número retirado deja
 * un hueco y parte la racha: «IG-030 a IG-035, IG-037».
 */

const PATRON = /^([A-Z]+)-(\d+)/;

/** `IG-030-28-OCT-2026` → `IG-030`. Lo que no tiene la forma esperada queda igual. */
export function identificadorCorto(identificador: string): string {
  const coincidencia = PATRON.exec(identificador);
  return coincidencia ? `${coincidencia[1]}-${coincidencia[2]}` : identificador;
}

export function compactarIdentificadores(
  identificadores: readonly string[],
): string {
  const partes = identificadores.map((identificador) => {
    const coincidencia = PATRON.exec(identificador);
    return coincidencia
      ? {
          prefijo: coincidencia[1],
          numero: Number(coincidencia[2]),
          ancho: coincidencia[2].length,
          texto: identificadorCorto(identificador),
        }
      : null;
  });
  const sueltos = identificadores.filter(
    (_, indice) => partes[indice] === null,
  );
  const validos = partes
    .filter((parte): parte is NonNullable<typeof parte> => parte !== null)
    .sort((a, b) => a.prefijo.localeCompare(b.prefijo) || a.numero - b.numero);

  const rangos: { prefijo: string; texto: string }[] = [];
  let inicio = validos[0];
  let fin = validos[0];
  const cerrar = () => {
    rangos.push({
      prefijo: inicio.prefijo,
      texto: inicio === fin ? inicio.texto : `${inicio.texto} a ${fin.texto}`,
    });
  };
  for (const actual of validos.slice(1)) {
    if (actual.prefijo === fin.prefijo && actual.numero === fin.numero + 1) {
      fin = actual;
      continue;
    }
    if (actual.prefijo === fin.prefijo && actual.numero === fin.numero)
      continue;
    cerrar();
    inicio = actual;
    fin = actual;
  }
  if (inicio) cerrar();
  return [unirRangos(rangos), ...sueltos].filter(Boolean).join(', ');
}

/**
 * Los huecos de un mismo prefijo van con coma («IG-030 a IG-035, IG-037»); los prefijos distintos
 * de un registro agrupado, con punto medio («IGECU-001 · ITECU-001», 2026-11-04).
 */
function unirRangos(
  rangos: readonly { prefijo: string; texto: string }[],
): string {
  return rangos
    .map((rango, indice) =>
      indice === 0
        ? rango.texto
        : `${rango.prefijo === rangos[indice - 1].prefijo ? ', ' : ' · '}${rango.texto}`,
    )
    .join('');
}
