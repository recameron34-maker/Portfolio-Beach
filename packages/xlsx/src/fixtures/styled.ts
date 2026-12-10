import type { StyledWorkbookInput } from '../write.js';

/** Fictional names; the figures are decimal strings as a package's content stores them. */
export const STYLED: StyledWorkbookInput = {
  sheets: [
    {
      name: 'Cover',
      columnWidths: [28, 44],
      rows: [
        [{ t: 'text', v: 'Quarterly report', style: 'title' }],
        [],
        [
          { t: 'text', v: 'Client', style: 'label' },
          { t: 'text', v: 'Harbor Light Pension Plan' },
        ],
        [
          { t: 'text', v: 'Positions', style: 'label' },
          { t: 'number', v: '2', style: 'integer' },
        ],
        [{ t: 'empty' }, { t: 'text', v: 'Synthetic data, for illustration only', style: 'note' }],
      ],
    },
    {
      name: 'Positions',
      columnWidths: [16, 30, 18, 12],
      frozenRows: 1,
      rows: [
        [
          { t: 'text', v: 'Investment', style: 'header' },
          { t: 'text', v: 'Company', style: 'header' },
          { t: 'text', v: 'End NAV', style: 'header' },
          { t: 'text', v: 'Ownership', style: 'header' },
        ],
        [
          { t: 'text', v: 'INV-0001' },
          { t: 'text', v: 'Cobalt Reef Holdings' },
          { t: 'number', v: '12450950.25', style: 'money' },
          { t: 'number', v: '0.125', style: 'percent' },
        ],
        [
          { t: 'text', v: 'INV-0002' },
          { t: 'text', v: 'Juniper Vale Group' },
          { t: 'text', v: '-' },
          { t: 'number', v: '-0.5', style: 'percent' },
        ],
      ],
    },
  ],
};
