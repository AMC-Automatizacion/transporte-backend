import {
  buscarNombresDistintos,
  formatearReporte,
  type ClienteReporte,
} from './reporte-nombres-zonales.logica';

/** Un cliente que responde a cada consulta, en orden, con la fila indicada. */
const clienteCon = (...respuestas: unknown[]) => {
  const $queryRaw = jest.fn();
  for (const respuesta of respuestas)
    $queryRaw.mockResolvedValueOnce(respuesta);
  return { db: { $queryRaw } as unknown as ClienteReporte, $queryRaw };
};

describe('reporte de nombres de zonales', () => {
  it('después de la migración no consulta los nombres', async () => {
    const { db, $queryRaw } = clienteCon([{ existe: false }]);

    const resultado = await buscarNombresDistintos(db);

    expect(resultado).toEqual({ estado: 'SIN_COLUMNA' });
    expect($queryRaw).toHaveBeenCalledTimes(1);
    expect(formatearReporte(resultado)).toContain('ya se aplicó');
  });

  it('sin diferencias dice que la migración puede aplicarse', async () => {
    const { db } = clienteCon([{ existe: true }], []);

    const resultado = await buscarNombresDistintos(db);

    expect(resultado).toEqual({ estado: 'LISTO', distintos: [] });
    expect(formatearReporte(resultado)).toContain('puede aplicarse');
  });

  it('lista cada zonal con su formulario y los dos nombres', async () => {
    const fila = {
      formulario: 2,
      zonaId: 3,
      nombreEnFormulario: 'Calderón Norte',
      nombreDeLaZona: 'Zonal Calderón',
    };
    const { db } = clienteCon([{ existe: true }], [fila]);

    const texto = formatearReporte(await buscarNombresDistintos(db));

    expect(texto).toContain(
      'Formulario 2, zona 3: «Calderón Norte» (la zona se llama «Zonal Calderón»)',
    );
    expect(texto).toContain('se detendrá');
  });
});
