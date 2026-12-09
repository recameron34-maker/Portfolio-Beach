/**
 * A small synthetic document that uses everything the writer writes: each style of the closed
 * list, a bold run, a paragraph that starts a page, a table with a header row and a column of
 * figures set right, and text XML would misread if it were not escaped. Every name is invented.
 */
import type { DocumentInput } from '../write.js';

export const QUARTERLY: DocumentInput = {
  page: {
    width: 12240,
    height: 15840,
    margins: { top: 1440, right: 1080, bottom: 1440, left: 1080 },
  },
  font: 'Calibri',
  blocks: [
    { kind: 'paragraph', style: 'title', runs: [{ text: 'Tidewater Synthetic Fund II' }] },
    {
      kind: 'paragraph',
      style: 'body',
      runs: [{ text: 'Client: ', bold: true }, { text: 'Brightkelp Example Trust' }],
    },
    { kind: 'paragraph', style: 'heading1', runs: [{ text: 'Positions' }] },
    {
      kind: 'table',
      columnWidths: [2400, 4680, 3000],
      headerRows: 1,
      rows: [
        [
          { text: 'Investment', bold: true },
          { text: 'Company', bold: true },
          { text: 'End NAV', bold: true, align: 'right' },
        ],
        [
          { text: 'INV-0001' },
          { text: 'Marrowstone & Sons <Holdings>' },
          { text: '12,345,678.90', align: 'right' },
        ],
        [{ text: 'INV-0002' }, { text: '' }, { text: 'MISSING', align: 'right' }],
      ],
    },
    { kind: 'paragraph', style: 'heading2', breakBefore: true, runs: [{ text: 'Notes' }] },
    {
      kind: 'paragraph',
      style: 'note',
      runs: [{ text: ' "Gross" figures; see ]]> the basis note ' }],
    },
    { kind: 'paragraph', style: 'body', runs: [] },
  ],
};
