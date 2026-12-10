/**
 * Trámite por identificador (2026-12-10): filas según la cantidad, campos obligatorios solo sin
 * trámite, el trámite descarta el memorando y el motivo, y lo que imprime la Orden de servicio.
 */

import { columnasDeOrden, decidirTramites } from './tramite-por-identificador';

describe('decidirTramites', () => {
  it('una fila por operativo: con trámite descarta memorando y motivo; sin él los exige', () => {
    expect(
      decidirTramites([
        {
          cantidad: 2,
          tramites: [
            {
              codigoTramite: ' INS-2026-004512 ',
              memorandoOficio: 'X',
              motivoSinTramite: 'Y',
            },
            {
              memorandoOficio: ' GADDMQ-AMC-DMIP-2026-0123-M ',
              motivoSinTramite: 'Denuncia ciudadana',
            },
          ],
        },
      ]),
    ).toEqual({
      filas: [
        [
          {
            operativoId: null,
            codigoTramite: 'INS-2026-004512',
            memorandoOficio: null,
            motivoSinTramite: null,
          },
          {
            operativoId: null,
            codigoTramite: null,
            memorandoOficio: 'GADDMQ-AMC-DMIP-2026-0123-M',
            motivoSinTramite: 'Denuncia ciudadana',
          },
        ],
      ],
    });
  });

  it('las filas deben ser tantas como la cantidad de la zona', () => {
    expect(
      decidirTramites([{ cantidad: 2, tramites: [{ codigoTramite: 'A' }] }]),
    ).toEqual({
      motivo:
        'La zona 1 tiene 2 operativos y llegaron 1 filas de trámite: indique una por operativo.',
    });
  });

  it('sin trámite, falta el memorando o el motivo: dice la fila', () => {
    expect(
      decidirTramites([
        { cantidad: 1, tramites: [{ codigoTramite: 'A' }] },
        {
          cantidad: 2,
          tramites: [
            { codigoTramite: 'B' },
            { memorandoOficio: 'M-1', motivoSinTramite: '  ' },
          ],
        },
      ]),
    ).toEqual({
      motivo:
        'Falta el memorando u oficio y el motivo en la zona 2, fila 2: sin trámite de Inspección los dos son obligatorios.',
    });
  });

  it('un trámite va en un solo operativo del registro (D3)', () => {
    expect(
      decidirTramites([
        { cantidad: 1, tramites: [{ codigoTramite: 'A' }] },
        { cantidad: 1, tramites: [{ codigoTramite: 'A' }] },
      ]),
    ).toEqual({
      motivo:
        'El trámite A ya está en la zona 1, fila 1: un trámite va en un solo operativo.',
    });
  });

  it('rechaza textos más largos que sus columnas', () => {
    const largo = decidirTramites([
      {
        cantidad: 1,
        tramites: [{ memorandoOficio: 'M'.repeat(61), motivoSinTramite: 'x' }],
      },
    ]);
    expect(largo).toEqual({
      motivo:
        'El memorando u oficio de la zona 1, fila 1 supera los 60 caracteres.',
    });
  });
});

describe('columnasDeOrden', () => {
  it('con trámite: código y materia (o el tipo si no hay materia)', () => {
    expect(
      columnasDeOrden({
        tramite: {
          codigoTramite: 'INS-2026-004512',
          materia: null,
          tipoTramite: 'Licencia de funcionamiento',
        },
        memorandoOficio: null,
        motivoSinTramite: null,
      }),
    ).toEqual({
      memorando: 'INS-2026-004512',
      motivo: 'Licencia de funcionamiento',
    });
  });

  it('sin trámite: lo escrito', () => {
    expect(
      columnasDeOrden({
        tramite: null,
        memorandoOficio: 'GADDMQ-AMC-DMIP-2026-0123-M',
        motivoSinTramite: 'Denuncia ciudadana',
      }),
    ).toEqual({
      memorando: 'GADDMQ-AMC-DMIP-2026-0123-M',
      motivo: 'Denuncia ciudadana',
    });
  });
});
