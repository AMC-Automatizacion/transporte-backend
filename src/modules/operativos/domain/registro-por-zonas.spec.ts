import {
  indiceZonaPrincipal,
  motivoZonasInvalidas,
  representanteDelRegistro,
  totalDeIdentificadores,
  type ZonaDelRegistro,
} from './registro-por-zonas';

const zona = (zonalId: number, cantidad = 1): ZonaDelRegistro => ({
  zonalId,
  puntoId: zonalId * 10,
  cantidad,
  institucionIds: [1],
  tipoControlIds: [2],
});

describe('registro por zonas · zona principal', () => {
  it('es la que coincide con la zonal del Maestro', () => {
    expect(indiceZonaPrincipal([zona(4), zona(7)], 7)).toBe(1);
  });

  it('sin zonal en el Maestro, es la Zona 1', () => {
    expect(indiceZonaPrincipal([zona(4), zona(7)], null)).toBe(0);
  });

  it('si la zonal del Maestro no está entre las elegidas, es la Zona 1', () => {
    expect(indiceZonaPrincipal([zona(4), zona(7)], 9)).toBe(0);
  });
});

describe('registro por zonas · forma de las zonas', () => {
  it('acepta zonas distintas con cantidad 1 o más', () => {
    expect(motivoZonasInvalidas([zona(4, 13), zona(7, 1)])).toBeUndefined();
  });

  it('exige al menos una zona', () => {
    expect(motivoZonasInvalidas([])).toBe('Indique al menos una zona.');
  });

  it('no repite una zonal', () => {
    expect(motivoZonasInvalidas([zona(4), zona(4)])).toMatch(
      /Zona 2 ya está en otra zona/,
    );
  });

  it('la cantidad mínima es 1', () => {
    expect(motivoZonasInvalidas([zona(4, 0)])).toMatch(/1 o más/);
  });

  it('13 y 1 suman 14 identificadores', () => {
    expect(totalDeIdentificadores([zona(4, 13), zona(7, 1)])).toBe(14);
  });
});

describe('registro por zonas · representante ante la DAF', () => {
  const miembro = (id: number, secuencial: number, zonalId: number) => ({
    id,
    secuencial,
    zonalId,
  });

  it('es el primer identificador de la zona principal', () => {
    const miembros = [miembro(5, 43, 7), miembro(2, 31, 4), miembro(1, 30, 4)];
    expect(representanteDelRegistro(miembros, 4)?.id).toBe(1);
    expect(representanteDelRegistro(miembros, 7)?.id).toBe(5);
  });

  it('si la zona principal quedó vacía, es el primero del registro', () => {
    expect(
      representanteDelRegistro([miembro(5, 43, 7), miembro(2, 31, 9)], 4)?.id,
    ).toBe(2);
  });
});
