import {
  formatearReporte,
  leerOpciones,
  tramosSobrantes,
  type MiembroDeRegistro,
} from './tramos-registro-agrupado.logica';

const miembro = (
  id: number,
  secuencial: number,
  zonalId: number,
  tramos: MiembroDeRegistro['tramos'] = [],
): MiembroDeRegistro => ({
  id,
  identificador: `IG-0${secuencial}`,
  secuencial,
  grupoRegistro: 'g-8',
  zonalId,
  tramos,
});

describe('tramos de un registro por zonas (2026-10-28)', () => {
  it('sobran los tramos de los identificadores que no son el representante', () => {
    const sobrantes = tramosSobrantes(
      [
        miembro(1, 30, 4, [{ id: 10, conductorId: 7 }]),
        miembro(2, 31, 4, [{ id: 11, conductorId: null }]),
        miembro(3, 43, 9, [{ id: 12, conductorId: 7 }]),
      ],
      new Map([['g-8', 4]]),
    );
    expect(sobrantes.map((t) => [t.tramoId, t.asignado])).toEqual([
      [11, false],
      [12, true],
    ]);
  });

  it('el reporte separa lo que se borra de lo que revisa la DAF', () => {
    const reporte = formatearReporte([
      {
        tramoId: 11,
        operativoId: 2,
        identificador: 'IG-031',
        representante: 'IG-030',
        asignado: false,
      },
      {
        tramoId: 12,
        operativoId: 3,
        identificador: 'IG-043',
        representante: 'IG-030',
        asignado: true,
      },
    ]);
    expect(reporte).toContain('Sin conductor (se borran con --aplicar): 1');
    expect(reporte).toContain('tramo 12 de IG-043');
  });

  it('sin --aplicar solo reporta', () => {
    expect(leerOpciones([])).toEqual({ aplicar: false, usuarioId: null });
    expect(leerOpciones(['--aplicar', '--usuario=5'])).toEqual({
      aplicar: true,
      usuarioId: 5,
    });
  });
});
