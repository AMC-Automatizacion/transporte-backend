import {
  agruparRegistros,
  aRepresentantes,
  avisosDelRegistro,
  registroParaDaf,
  type FilaDeRegistro,
} from './registro-agrupado';

const ZONAS = {
  delicia: { id: 4, nombre: 'La Delicia' },
  calderon: { id: 7, nombre: 'Calderón' },
  eugenio: { id: 2, nombre: 'Eugenio Espejo' },
};

const fila = (
  id: number,
  secuencial: number,
  zona: { id: number; nombre: string },
  grupoRegistro = 'g-8',
  variosPorPersona = true,
): FilaDeRegistro => ({
  id,
  identificador: `IG-0${secuencial}`,
  secuencial,
  grupoRegistro,
  origenId: null,
  creadoPorRol: 'DMIP_INSPECCIONES',
  horaInicio: '08:00',
  horaFin: '16:30',
  cruzaMedianoche: false,
  formulario: { variosPorPersona },
  zonales: [{ zonal: zona }],
  puntoEncuentro: { nombre: `AMC ${zona.nombre}` },
  personal: [{ funcionarioId: 900 }],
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

  it('una persona con 14 identificadores es UNA persona', () => {
    const registro = agruparRegistros(
      filas,
      new Map([['g-8', { zonaId: ZONAS.delicia.id }]]),
    ).get(100);
    expect(registro?.funcionarioIds).toEqual([900]);
    expect(registroParaDaf(registro)?.personas).toBe(1);
  });

  it('los formularios que no son de lote no se agrupan', () => {
    const registros = agruparRegistros(
      [
        fila(1, 1, ZONAS.delicia, 'g-1', false),
        fila(2, 2, ZONAS.delicia, 'g-1', false),
      ],
      new Map(),
    );
    expect(registros.size).toBe(0);
  });

  it('el adicional va suelto aunque su formulario sea de lote', () => {
    const registros = agruparRegistros(
      [{ ...fila(1, 1, ZONAS.delicia, 'g-a'), origenId: 50 }],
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

/*
  UNA SOLA ZONA TAMBIÉN ES UNA SOLICITUD (2026-11-06). MARTINEZ CORDERO, Zonal Chocó Andino, IG-001
  a IG-005: la DAF ve UN operativo con un representante, sin «También atiende», y asignar a
  cualquiera de los cinco es asignar al representante (lo mismo vale para la hoja de ruta, que lee
  esa misma agrupación).
*/
describe('DAF · el registro de UNA zona y cinco códigos es UNA solicitud (2026-11-06)', () => {
  const CHOCO = { id: 11, nombre: 'Zonal Chocó Andino' };
  const filas = [1, 2, 3, 4, 5].map((n) => fila(300 + n, n, CHOCO, 'g-choco'));
  const registros = agruparRegistros(
    filas,
    new Map([['g-choco', { zonaId: CHOCO.id }]]),
  );

  it('un solo representante para los cinco, sin «También atiende»', () => {
    const representantes = new Set(
      [...registros.values()].map((r) => r.representanteId),
    );
    expect([...representantes]).toEqual([301]);
    expect(registros.get(305)?.miembroIds).toHaveLength(5);
    expect(registros.get(301)?.tambienAtiende).toEqual([]);
    expect(registroParaDaf(registros.get(301))?.personas).toBe(1);
  });

  it('asignar a cualquiera de los cinco es asignar al representante', () => {
    expect(aRepresentantes([302, 305], (id) => registros.get(id))).toEqual([
      301,
    ]);
  });

  it('sin fila en t_registro_operativo la principal es la zona del primer código', () => {
    const sinPrincipal = agruparRegistros(filas, new Map());
    expect(sinPrincipal.get(304)?.representanteId).toBe(301);
  });
});

describe('DAF · la patrulla 5/6 es UN operativo (2026-11-04)', () => {
  // Patrulla 5 del 05-11: IGECU-001 e ITECU-001 de Inspecciones, e INECU-001 que aporta el DMIT.
  const codigo = (
    id: number,
    identificador: string,
    funcionarioId: number,
    creadoPorRol = 'DMIP_INSPECCIONES',
    horario: [string, string] = ['08:00', '16:30'],
  ): FilaDeRegistro => ({
    id,
    identificador: `${identificador}-05-NOV-2026`,
    secuencial: Number(identificador.slice(-3)),
    grupoRegistro: '63fc0e1c',
    origenId: null,
    creadoPorRol,
    horaInicio: horario[0],
    horaFin: horario[1],
    cruzaMedianoche: false,
    formulario: { variosPorPersona: true },
    zonales: [{ zonal: ZONAS.eugenio }],
    puntoEncuentro: { nombre: 'AMC Eugenio Espejo' },
    personal: [{ funcionarioId }],
  });
  const ig = codigo(10, 'IGECU-001', 1);
  const it_ = codigo(11, 'ITECU-001', 2);

  it('una sola solicitud: el representante es el primer código del dueño', () => {
    const registros = agruparRegistros([ig, it_], new Map());
    expect(registros.get(11)?.representanteId).toBe(10);
    expect(registros.get(10)?.miembroIds).toEqual([10, 11]);
    expect(registros.get(10)?.funcionarioIds).toEqual([1, 2]);
    expect(registros.get(10)?.unidades).toEqual(['DMIP_INSPECCIONES']);
  });

  it('el aporte del DMIT no la representa aunque su secuencial sea menor', () => {
    const ig2 = codigo(12, 'IGECU-002', 3);
    const inecu = codigo(20, 'INECU-001', 4, 'DMIT_INSTRUCTOR');
    const registro = agruparRegistros([ig2, inecu], new Map()).get(20);
    expect(registro?.representanteId).toBe(12);
    expect(registro?.unidades).toEqual([
      'DMIP_INSPECCIONES',
      'DMIT_INSTRUCTOR',
    ]);
  });

  it('cuenta a todas las personas distintas: 2 inspectores + 1 de Instrucción = 3', () => {
    const inecu = codigo(20, 'INECU-001', 4, 'DMIT_INSTRUCTOR');
    const registro = agruparRegistros([ig, it_, inecu], new Map()).get(10);
    expect(registroParaDaf(registro)?.personas).toBe(3);
  });

  it('su horario es la envolvente de los de sus códigos', () => {
    const inecu = codigo(20, 'INECU-001', 4, 'DMIT_INSTRUCTOR', [
      '07:00',
      '15:00',
    ]);
    expect(
      agruparRegistros([ig, it_, inecu], new Map()).get(10)?.horario,
    ).toEqual({
      horaInicio: '07:00',
      horaFin: '16:30',
      cruzaMedianoche: false,
    });
  });

  it('a la DAF no le viaja el UUID como identificador', () => {
    const daf = registroParaDaf(agruparRegistros([ig, it_], new Map()).get(10));
    expect(daf?.identificadores).toEqual([
      'IGECU-001-05-NOV-2026',
      'ITECU-001-05-NOV-2026',
    ]);
  });
});

describe('DAF · avisos del registro (2026-11-04)', () => {
  const completo = [
    { tipo: 'COMPLETO', horaInicio: '08:00', horaFin: '16:30' },
  ];

  it('sin aviso si caben y el horario coincide', () => {
    expect(
      avisosDelRegistro({
        personas: 3,
        vehiculo: { placa: 'PMA-7895', asientos: 4 },
        tramosEsperados: completo,
        tramosAsignados: completo,
      }),
    ).toEqual([]);
  });

  it('un aporte que ya no cabe en la placa', () => {
    expect(
      avisosDelRegistro({
        personas: 3,
        vehiculo: { placa: 'PMA-7895', asientos: 2 },
        tramosEsperados: completo,
        tramosAsignados: completo,
      }),
    ).toEqual([
      'No caben: el registro tiene 3 personas y la PMA-7895 tiene 2 asientos.',
    ]);
  });

  it('el turno de un aporte quedó fuera de los tramos asignados', () => {
    expect(
      avisosDelRegistro({
        personas: 3,
        vehiculo: { placa: 'PMA-7895', asientos: 4 },
        tramosEsperados: [
          { tipo: 'COMPLETO', horaInicio: '07:00', horaFin: '16:30' },
        ],
        tramosAsignados: completo,
      }),
    ).toEqual([
      'El horario del registro ya no coincide con el transporte asignado.',
    ]);
  });

  it('sin asignar no hay aviso de horario', () => {
    expect(
      avisosDelRegistro({
        personas: 3,
        vehiculo: null,
        tramosEsperados: completo,
        tramosAsignados: [],
      }),
    ).toEqual([]);
  });
});
