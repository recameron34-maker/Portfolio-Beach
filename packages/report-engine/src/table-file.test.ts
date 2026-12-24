import { readWorkbookAndLayout } from '@pb/xlsx';
import { nodeInflateRaw } from '@pb/xlsx/node';
import { readZipDirectory, readZipEntry } from '@pb/xlsx/package';
import { describe, expect, it } from 'vitest';
import { ABOUT_SHEET, rowsSheet, tableWorkbook } from './table-file.js';
import type { FileFacts, FileLine, TableRows } from './table-file.js';

const FACTS: FileFacts = {
  title: 'Positions',
  what: 'The rows of this list.',
  narrowed: [['Vehicle', 'Sample Beach Co-Invest I']],
  asOf: '2025-06-30',
  rows: 2,
  reason: 'For the review of the quarter',
  more: [['Version', '1']],
  made: {
    at: '2025-08-15T14:05:09.250Z',
    by: 'Avery Example',
    currency: 'USD',
    classification: 'Highly Confidential',
  },
};
const read = async (facts: FileFacts, rows: TableRows) => {
  const { workbook, layout } = await readWorkbookAndLayout(tableWorkbook(facts, rows), {
    inflateRaw: nodeInflateRaw,
  });
  return { sheets: workbook.sheets, layout: layout.sheets };
};

describe('the workbook a table is taken away in', () => {
  it('says first what it is, what it is narrowed by, when and by whom it was made and why', async () => {
    const { sheets } = await read(FACTS, { columns: [['Company', 'text']], lines: [] });
    expect(sheets.map(({ name }) => name)).toEqual([ABOUT_SHEET, 'Positions']);
    const said = (sheets[0]?.rows ?? []).filter(([name]) => (name ?? '') !== '');
    expect(said.map(([name]) => name)).toEqual([
      'Positions',
      'Highly Confidential',
      'What it is',
      'Filter: Vehicle',
      'As of',
      'Currency',
      'Rows',
      'Made by',
      'Made at (UTC)',
      'Reason',
      'Version',
      'An empty cell',
    ]);
    expect(said[3]?.[1]).toBe('Sample Beach Co-Invest I');
    expect(said[5]?.[1]).toBe('USD unless a column says otherwise, amounts in full');
  });

  it('says that every row is there when nothing narrows them, and no date where there is none', async () => {
    const { sheets } = await read(
      { ...FACTS, narrowed: [], asOf: null, reason: undefined, more: undefined },
      { columns: [['Company', 'text']], lines: [] },
    );
    const said = new Map((sheets[0]?.rows ?? []).map(([name = '', words = '']) => [name, words]));
    expect(said.get('Filters')).toBe('None: every row of the list');
    expect(said.has('As of')).toBe(false);
    expect(said.has('Reason')).toBe(false);
  });

  it('names the currency of the file, and says where each amount has its own beside it or some were converted', async () => {
    const said = async (
      heading: string,
      { currency }: Pick<FileFacts, 'currency'> = {},
    ): Promise<string | undefined> => {
      const { sheets } = await read(
        { ...FACTS, currency },
        { columns: [[heading, 'text']], lines: [] },
      );
      return sheets[0]?.rows.find(([name]) => name === 'Currency')?.[1];
    };
    for (const heading of ['Company', 'Fund currency'])
      expect(await said(heading)).toBe('USD unless a column says otherwise, amounts in full');
    expect(await said('Currency')).toBe('The one beside each amount, amounts in full');
    expect(await said('Kept in')).toBe(
      'USD, amounts in full. What is kept in another currency is converted at the exchange rates on record',
    );
    // The page of a vehicle or a position in another currency hands over that one.
    const page = { currency: 'EUR' };
    expect(await said('Company', page)).toBe('EUR unless a column says otherwise, amounts in full');
    expect(await said('Kept in', page)).toMatch(/^EUR, amounts in full\. What is kept in another/);
    expect(await said('Currency', page)).toBe('The one beside each amount, amounts in full');
  });

  it('keeps each figure in full, words as words, and nothing where nothing is on record', async () => {
    const line: FileLine = [
      { kind: 'text', value: '=1+1' },
      { kind: 'money', value: '12345678.91' },
      { kind: 'percent', value: '0.12345678901234567890' },
      { kind: 'percent', value: 'NM' },
      { kind: 'money', value: '12345678901234567.89' },
      { kind: 'day', value: '2025-06-30' },
      { kind: 'count', value: null },
      { kind: 'money', value: '-2333333.3333333333' },
      { kind: 'percent', value: '0.000123456789012345678' },
    ];
    const { sheets, layout } = await read(FACTS, {
      columns: ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I'].map((name) => [name, 'text']),
      lines: [line],
    });
    expect(sheets[1]?.rows[1]).toEqual([
      '=1+1',
      '12345678.91',
      // Fifteen digits are what a spreadsheet keeps; an amount that would lose its cents is written out.
      '0.123456789012346',
      'NM',
      '12345678901234567.89',
      '45838',
      '',
      '-2333333.33333333',
      '0.000123456789012',
    ]);
    const kinds = new Map(layout[1]?.cells.map((cell) => [cell.reference, cell.kind]));
    expect(['A2', 'B2', 'C2', 'D2', 'E2', 'F2', 'H2', 'I2'].map((c) => kinds.get(c))).toEqual([
      'text',
      'number',
      'number',
      'text',
      'text',
      'number',
      'number',
      'number',
    ]);
    expect(kinds.has('G2')).toBe(false);
  });

  it('writes out a day that a spreadsheet does not count right, and never stops over it', async () => {
    const words = ['0025-06-30', '1900-02-28', '2025-02-30', 'end of June'];
    const days = [...words, '1900-03-01', '2025-06-30'];
    const { sheets, layout } = await read(
      { ...FACTS, asOf: '0025-06-30' },
      {
        columns: [['Due', 'day']],
        lines: days.map((value) => [{ kind: 'day', value }]),
      },
    );
    expect(sheets[1]?.rows.slice(1).map(([cell]) => cell)).toEqual([...words, '61', '45838']);
    expect(layout[1]?.cells.slice(1).map(({ kind }) => kind)).toEqual([
      ...words.map(() => 'text'),
      'number',
      'number',
    ]);
    expect(sheets[0]?.rows.find(([name]) => name === 'As of')?.[1]).toBe('0025-06-30');
  });

  it('sets a heading, and what is no figure, on the side of the figures it stands with', () => {
    const { rows } = rowsSheet('Positions', {
      columns: [
        ['Company', 'text'],
        ['Gross IRR', 'percent'],
      ],
      lines: [
        [
          { kind: 'text', value: 'Trial Cedar Holdings' },
          { kind: 'percent', value: 'NM' },
        ],
      ],
    });
    expect(rows).toEqual([
      [
        { t: 'text', v: 'Company', style: 'header' },
        { t: 'text', v: 'Gross IRR', style: 'over_figures' },
      ],
      [
        { t: 'text', v: 'Trial Cedar Holdings' },
        { t: 'text', v: 'NM', style: 'among_figures' },
      ],
    ]);
  });

  it('is ready to print: the sheet in front upright, the rows on their side with the headings on each page', async () => {
    const bytes = tableWorkbook(FACTS, { columns: [['Company', 'text']], lines: [] });
    const parts = readZipDirectory(bytes);
    const part = async (name: string): Promise<string> => {
      const entry = parts.get(name);
      if (entry === undefined) throw new Error(`no part ${name}`);
      return new TextDecoder().decode(await readZipEntry(bytes, entry, nodeInflateRaw, 1 << 20));
    };
    expect(await part('xl/worksheets/sheet1.xml')).toContain('orientation="portrait"');
    expect(await part('xl/worksheets/sheet2.xml')).toContain('orientation="landscape"');
    expect(await part('xl/workbook.xml')).toContain("'Positions'!$1:$1</definedName>");
  });
});
