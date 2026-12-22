import { describe, expect, it } from 'vitest';
import type { BookSheetChoice } from '@pb/contracts';
import { LISTS } from './fixtures.js';
import { readBookFile } from './read-file.js';
import type { BookCell, BookFileReading, BookGrid } from './reading.js';

/*
 * A whole file to rows of the kinds (decision 0041, D7). The first block is the 21 ordinary
 * schedules the older import was tried on: it refused 15 of them. Every name is invented.
 */

const text = (value: string): BookCell => ({ text: value, kind: 'text', percent: false });

/** A sheet as that import was given it: every cell as text. */
const asText = (name: string, rows: readonly (readonly string[])[]): BookGrid => ({
  name,
  rows: rows.map((row) => row.map(text)),
});

const read = (
  grids: readonly BookGrid[],
  choices: BookSheetChoice[] = [],
  fileName = 'Book.xlsx',
): BookFileReading =>
  readBookFile({
    fileName,
    grids,
    choices: { sheets: choices },
    lists: LISTS,
    bookCurrency: 'USD',
    limits: { maxRows: 5000 },
  });

describe('the ordinary schedules an older import refused', () => {
  const HEAD = [
    'Investment ID',
    'Investment name',
    'Vehicle',
    'Cost',
    'Fair value',
    'Currency',
    'Reporting date',
  ];
  const ROW = ['T1', 'Trial Cedar', 'Fund I', '3250000', '4700000', 'USD', '2026-09-30'];
  const VALUES = {
    investmentNumber: 'T1',
    company: 'Trial Cedar',
    vehicle: 'Fund I',
    cost: '3250000.00',
    value: '4700000.00',
    currency: 'USD',
    asOf: '2026-09-30',
  };
  const holdings = (
    cells: Record<number, string> = {},
    head: string[] = HEAD,
    before: string[][] = [],
  ): BookFileReading =>
    read([asText('Holdings', [...before, head, ROW.map((cell, i) => cells[i] ?? cell)])]);
  /** The one row, when nothing at all had to be said of the file. */
  const only = (found: BookFileReading): BookFileReading['rows'][number] => {
    expect(found.rows).toHaveLength(1);
    const [row] = found.rows;
    if (row === undefined) throw new Error('no row');
    return row;
  };

  it('reads plain numbers', () => {
    const found = holdings();
    expect(only(found)).toEqual({
      sheet: 'Holdings',
      row: 2,
      kind: 'holding',
      values: VALUES,
      cells: {
        investmentNumber: 'A2',
        company: 'B2',
        vehicle: 'C2',
        cost: 'D2',
        value: 'E2',
        currency: 'F2',
        asOf: 'G2',
      },
      findings: [],
    });
    expect(found.findings).toEqual([]);
    expect(found.sheets).toEqual([
      {
        name: 'Holdings',
        use: true,
        kind: 'holding',
        confidence: 'sure',
        headerRow: 1,
        scale: '1',
        columns: HEAD.map((heading, i) => ({
          letter: 'ABCDEFG'[i],
          heading,
          field: Object.keys(VALUES)[i],
          scale: '1',
          samples: [ROW[i]],
        })),
        fixed: [],
        needs: [],
        skipped: [],
        totals: [],
        findings: [],
        rowCount: 1,
      },
    ]);
  });

  it('reads a figure however a spreadsheet or a person wrote it', () => {
    const cases: [string, Record<number, string>, Record<string, string | null>, string[]][] = [
      ['what a formula leaves', { 3: '3703703.6699999999' }, { cost: '3703703.67' }, []],
      ['more decimals than money', { 4: '4700000.123456' }, { value: '4700000.12' }, ['rounded']],
      ['a power of ten', { 4: '1.25E7' }, { value: '12500000.00' }, []],
      ['a sign typed as text', { 4: '$4,700,000' }, { value: '4700000.00' }, []],
      ['brackets and a space', { 4: '(1,250,000) ' }, { value: '-1250000.00' }, []],
      ['a dash', { 3: '-' }, { cost: null }, []],
    ];
    for (const [name, cells, values, codes] of cases) {
      const found = holdings(cells);
      const row = only(found);
      expect(row.values, name).toEqual({ ...VALUES, ...values });
      expect(
        row.findings.map(({ code, severity }) => [code, severity]),
        name,
      ).toEqual(codes.map((code) => [code, 'note']));
      expect(found.sheets[0]?.needs, name).toEqual([]);
    }
  });

  it('reads a date however it is written', () => {
    for (const date of ['30-Sep-2026', 'Sep 30, 2026', '9/30/26', '46295']) {
      const found = holdings({ 6: date });
      expect(only(found).values, date).toEqual(VALUES);
      expect(only(found).findings, date).toEqual([]);
    }
    // The number of a day is said once for the column.
    expect(holdings({ 6: '46295' }).sheets[0]?.findings.map(({ code }) => code)).toEqual([
      'day_number',
    ]);
  });

  it('finds the headings under a title, by whatever word is common for them', () => {
    const titled = holdings({}, HEAD, [['Schedule of investments']]);
    expect(only(titled)).toMatchObject({ row: 3, values: VALUES, findings: [] });
    expect(titled.sheets[0]).toMatchObject({
      headerRow: 2,
      confidence: 'sure',
      skipped: [{ row: 1, text: 'Schedule of investments' }],
    });
    for (const [at, heading] of [
      [0, 'Investment #'],
      [1, 'Portfolio Company'],
      [4, 'Fair Value ($)'],
    ] as const) {
      const found = holdings(
        {},
        HEAD.map((own, i) => (i === at ? heading : own)),
      );
      expect(only(found), heading).toMatchObject({ values: VALUES, findings: [] });
      expect(found.sheets[0]?.confidence, heading).toBe('sure');
    }
  });

  it('asks when the heading says millions and the figures look whole', () => {
    const found = holdings(
      {},
      HEAD.map((own, i) => (i === 4 ? 'FMV (USD mm)' : own)),
    );
    expect(found.sheets[0]?.needs.map(({ field }) => field)).toEqual(['scale']);
    expect(only(found).findings).toMatchObject([
      { code: 'unit_unsure', severity: 'error', field: 'scale' },
    ]);
    expect(only(found).values.value).toBe('4700000.00');
  });

  it('takes the book\u2019s currency when the file names none, and says so', () => {
    const at = HEAD.indexOf('Currency');
    const found = read([
      asText('Holdings', [HEAD.filter((_, i) => i !== at), ROW.filter((_, i) => i !== at)]),
    ]);
    expect(only(found)).toMatchObject({ values: VALUES, findings: [] });
    expect(found.sheets[0]?.fixed).toEqual([
      {
        field: 'currency',
        value: 'USD',
        from: 'the currency of the book, because the file names none',
      },
    ]);
    // The heading dropped and its cell left where it was: the cells no longer stand under their headings.
    const shifted = holdings(
      {},
      HEAD.filter((_, i) => i !== at),
    );
    expect(only(shifted).findings).toMatchObject([
      { code: 'not_date', severity: 'error', field: 'asOf', cell: 'F2' },
    ]);
    expect(shifted.sheets[0]?.findings).toMatchObject([
      { code: 'column_unknown', severity: 'warning', cell: 'G1' },
      { code: 'currency_assumed' },
    ]);
  });

  it('asks once for a date nothing gives', () => {
    const found = holdings({}, HEAD.slice(0, -1));
    expect(found.sheets[0]?.needs).toMatchObject([{ field: 'asOf', label: 'As of' }]);
    // Column G has the dates and no heading, so the question can point at it.
    expect(found.sheets[0]?.needs[0]?.reason).toMatch(/column G/i);
    expect(only(found).findings).toMatchObject([
      { code: 'missing', severity: 'error', field: 'asOf' },
    ]);
    const { asOf: _asOf, ...rest } = VALUES;
    expect(only(found).values).toEqual(rest);
  });

  it('reads company figures and asks what they are in', () => {
    for (const name of ['Quarterly financials', 'Financials']) {
      const found = read([
        asText(name, [
          ['Company', 'Quarter end', 'LTM Revenue', 'LTM EBITDA', 'Net debt'],
          ['Trial Cedar', '2026-09-30', '120', '24', '60'],
        ]),
      ]);
      expect(only(found), name).toMatchObject({
        kind: 'quarter',
        values: {
          company: 'Trial Cedar',
          periodEnd: '2026-09-30',
          revenueLtm: '120.00',
          ebitdaLtm: '24.00',
          netDebt: '60.00',
        },
        findings: [{ code: 'unit_unsure', field: 'scale' }],
      });
      expect(found.sheets[0]?.needs.map(({ field }) => field)).toEqual(['scale']);
    }
  });

  it('reads a ledger of cash flows', () => {
    const found = read([
      asText('Cash flows', [
        ['Investment', 'Date', 'Type', 'Amount', 'Currency'],
        ['Trial Cedar', '2021-06-30', 'Capital call', '-3250000', 'USD'],
      ]),
    ]);
    expect(only(found)).toMatchObject({
      kind: 'cash_flow',
      values: {
        company: 'Trial Cedar',
        date: '2021-06-30',
        flowType: 'flow_type.contribution',
        amount: '-3250000.00',
        currency: 'USD',
      },
      findings: [],
    });
    expect(found.sheets[0]).toMatchObject({ confidence: 'sure', needs: [] });
  });
});
