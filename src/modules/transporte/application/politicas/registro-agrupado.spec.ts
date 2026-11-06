import {
  agruparRegistros,
  aRepresentantes,
  type FilaDeRegistro,
} from './registro-agrupado';

const ZONAS = {
  delicia: { id: 4, nombre: 'La Delicia' },
  calderon: { id: 7, nombre: 'Calderón' },
};

const fila = (
  id: number,
  secuencial: number,
  zona: { id: number; nombre: string },
  grupoRegistro = 'g-8',
  cantidadPorZona = true,
): FilaDeRegistro => ({
  id,
  identificador: `IG-0${secuencial}`,
  secuencial,
  grupoRegistro,
  formulario: { cantidadPorZona },
  zonales: [{ zonal: zona }],
  puntoEncuentro: { nombre: `AMC ${zona.nombre}` },
});

describe('DAF · el registro por zonas es UN operativo (2026-10-28)', () => {
  // SALTOS NICOLE: La Delicia 13 (IG-030 a IG-042) y Calderón 1 (IG-043).
  const filas = [
    ...Array.from({ length: 13 }, (_, i) =>
      fila(100 + i, 30 + i, ZONAS.delicia),
    ),
    fila(200, 43, ZONAS.calderon),
  ];

  it('un solo representante, el primer identificador de la zona principal', () => {
    const registros = agruparRegistros(
      filas,
      new Map([['g-8', { zonaId: ZONAS.delicia.id }]]),
    );
    const representantes = new Set(
      [...registros.values()].map((r) => r.representanteId),
    );
    expect([...representantes]).toEqual([100]);
    expect(registros.get(200)?.miembroIds).toHaveLength(14);
  });

  it('las demás zonas se muestran como «También atiende»', () => {
    const registro = agruparRegistros(
      filas,
      new Map([['g-8', { zonaId: ZONAS.delicia.id }]]),
    ).get(100);
    expect(registro?.tambienAtiende).toEqual([
      { zonal: 'Calderón', punto: 'AMC Calderón' },
    ]);
  });

  it('con principal en Calderón, el representante es el de Calderón', () => {
    const registro = agruparRegistros(
      filas,
      new Map([['g-8', { zonaId: ZONAS.calderon.id }]]),
    ).get(100);
    expect(registro?.representanteId).toBe(200);
    expect(registro?.tambienAtiende[0].zonal).toBe('La Delicia');
  });

  it('los demás formularios no se agrupan', () => {
    const registros = agruparRegistros(
      [
        fila(1, 1, ZONAS.delicia, 'g-5', false),
        fila(2, 2, ZONAS.delicia, 'g-5', false),
      ],
      new Map(),
    );
    expect(registros.size).toBe(0);
  });

  it('asignar a cualquier identificador del registro es asignar a su representante', () => {
    const registros = agruparRegistros(
      filas,
      new Map([['g-8', { zonaId: ZONAS.delicia.id }]]),
    );
    expect(aRepresentantes([105, 200, 999], (id) => registros.get(id))).toEqual(
      [100, 999],
    );
  });
});
