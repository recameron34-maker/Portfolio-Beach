import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { BookKind, BookRecord } from '@pb/contracts';
import { BOOK_KIND_ORDER, BOOK_KIND_SPECS, bookFieldsOf } from '@pb/validation';
import { readWorkbook } from '@pb/xlsx';
import type { StyledCell, WorkbookSheet } from '@pb/xlsx';
import { nodeInflateRaw } from '@pb/xlsx/node';
import { SENT_SHEETS } from '../../../../../packages/validation/src/book/entry-workbook.sent.js';
import { clearTaxonomyLabels, MISSING, registerTaxonomyLabels } from '../../lib/format.js';
import { bookTaxonomy } from '../../test/book-api.js';
import { isOwnName } from './names.js';
import { standInBook } from './test-api.js';
import { bookSheets, bookWorkbook } from './workbook.js';

const read = async (records: Parameters<typeof bookSheets>[0]): Promise<WorkbookSheet[]> =>
  (await readWorkbook(bookWorkbook(records), { inflateRaw: nodeInflateRaw })).sheets;
/** What each kind's sheet holds, line by line. */
const rowsOf = async (
  records: Parameters<typeof bookSheets>[0],
): Promise<ReadonlyMap<BookKind, readonly (readonly string[])[]>> => {
  const sheets = await read(records);
  return new Map(BOOK_KIND_ORDER.map((kind, at) => [kind, sheets[at]?.rows ?? []]));
};

beforeEach(() => registerTaxonomyLabels(bookTaxonomy().domains.flatMap((domain) => domain.terms)));
afterEach(clearTaxonomyLabels);

/** The columns a ledger may have in the place of a type and an amount. */
const BY_TYPE = ['contribution', 'distribution', 'recallable', 'fee', 'expense'];

describe('the blank workbook', () => {
  it('has one sheet for each kind, in the order of the lists, under its plain name', async () => {
    expect((await read({})).map((sheet) => sheet.name)).toEqual(
      BOOK_KIND_ORDER.map((kind) => BOOK_KIND_SPECS[kind].plural),
    );
  });

  it('opens as the one teams were given: its sheets, their lines and their headings', async () => {
    // The sheets it has beyond the kinds of record explain them, or are for later.
    const kinds = new Set(BOOK_KIND_ORDER.map((kind) => BOOK_KIND_SPECS[kind].plural));
    const sent = SENT_SHEETS.filter(({ name }) => kinds.has(name));
    expect(sent).toHaveLength(BOOK_KIND_ORDER.length);
    expect((await read({})).map(({ name, rows }) => [name, ...rows])).toEqual(
      sent.map(({ name, over, headings }) => [name, [over], headings]),
    );
  });

  /** The field a heading stands for: its label, or the kind's own word over the names it lists. */
  const fieldOf = (kind: BookKind, heading: string): string[] =>
    bookFieldsOf(kind)
      .filter(({ label, party }) =>
        isOwnName(kind, party) ? heading === BOOK_KIND_SPECS[kind].label : heading === label,
      )
      .map(({ key }) => key);

  it('is read back by its own headings: every field of every kind, once, and no row', async () => {
    for (const [kind, [, headings = [], ...rest]] of await rowsOf({})) {
      const fields = bookFieldsOf(kind)
        .map(({ key }) => key)
        .filter((key) => kind !== 'cash_flow' || !BY_TYPE.includes(key));
      const stand = headings.map((heading) => fieldOf(kind, heading));
      expect(stand.slice(0, fields.length)).toEqual(fields.map((key) => [key]));
      // Behind them stands only what no field takes yet.
      expect(stand.slice(fields.length).flat()).toEqual([]);
      expect(rest).toEqual([]);
    }
  });

  it('asks for a cash flow in one way: a type and an amount', async () => {
    const [line, headings] = (await rowsOf({})).get('cash_flow') ?? [];
    expect(headings).toContain('Type');
    expect(headings).toContain('Amount');
    expect(headings).not.toContain('Contribution');
    expect(line?.[0]).toContain(
      'Needed: Date, one of Investment number, Company or Sponsor fund and Amount.',
    );
  });

  it('says over the headings what a row holds and what it needs, in one line', async () => {
    const rows = await rowsOf({});
    for (const [kind, [line]] of rows) {
      expect(line).toHaveLength(1);
      expect(line?.[0]?.startsWith(`${BOOK_KIND_SPECS[kind].says} Needed: `)).toBe(true);
    }
    expect(rows.get('holding')?.[0]?.[0]).toBe(
      'What one of our investments cost, paid back and is worth at a date. Needed: Company, Vehicle, As of and one of Cost, Paid in to date, Value or Commitment.',
    );
  });
});

describe('the workbook of everything on record', () => {
  const record = (values: Record<string, string | null>, kind: BookKind): BookRecord => ({
    id: '00000000-0000-4000-8000-000000000001',
    title: 'Trial Cedar Holdings',
    values: { ...Object.fromEntries(bookFieldsOf(kind).map((f) => [f.key, null])), ...values },
    source: null,
    updatedAt: null,
  });
  const cellsOf = (
    kind: BookKind,
    values: Record<string, string | null>,
  ): Record<string, StyledCell | undefined> => {
    const sheet = bookSheets({ [kind]: [record(values, kind)] })[BOOK_KIND_ORDER.indexOf(kind)];
    const [, , row = []] = sheet?.rows ?? [];
    return Object.fromEntries(bookFieldsOf(kind).map(({ key }, at) => [key, row[at]]));
  };

  it('writes money, shares and multiples as the numbers they are, never as a rounded text', () => {
    const cells = cellsOf('holding', {
      company: 'Trial Cedar Holdings',
      cost: '12500000.55',
      value: '-250000',
      ownership: '0.125',
      statedMultiple: '1.8',
    });
    expect(cells.cost).toEqual({ t: 'number', v: '12500000.55', style: 'money' });
    expect(cells.value).toEqual({ t: 'number', v: '-250000', style: 'money' });
    expect(cells.ownership).toEqual({ t: 'number', v: '0.125', style: 'percent' });
    expect(cells.statedMultiple).toEqual({ t: 'number', v: '1.8', style: 'money' });
  });

  it('says that a figure or a name is missing, and leaves another gap empty', () => {
    const cells = cellsOf('holding', { company: 'Trial Cedar Holdings' });
    expect(cells.cost).toEqual({ t: 'text', v: MISSING });
    expect(cells.ownership).toEqual({ t: 'text', v: MISSING });
    // An empty cell under a name reads as that name once more.
    expect(cells.sponsor).toEqual({ t: 'text', v: MISSING });
    expect(cells.sector).toEqual({ t: 'empty' });
    expect(cells.asOf).toEqual({ t: 'empty' });
  });

  it('writes dates and coded values in words, and a year without a separator', () => {
    const cells = cellsOf('holding', { asOf: '2026-09-30', sector: 'sector.software' });
    expect(cells.asOf).toEqual({ t: 'text', v: 'Sep 30, 2026' });
    expect(cells.sector).toEqual({ t: 'text', v: 'Software' });
    expect(cellsOf('fund', { vintage: '2024' }).vintage).toEqual({ t: 'text', v: '2024' });
  });

  it('keeps a figure whole that a spreadsheet would round', () => {
    const long = '123456789012345.67';
    expect(cellsOf('holding', { cost: long }).cost).toEqual({
      t: 'text',
      v: '123,456,789,012,345.67',
    });
  });

  it('keeps a flow that is recorded by its type, in a column of its own', async () => {
    const flow = record({ date: '2026-03-15', contribution: '-250000' }, 'cash_flow');
    const [, headings = [], row = []] =
      (await rowsOf({ cash_flow: [flow] })).get('cash_flow') ?? [];
    expect(row[headings.indexOf('Contribution')]).toBe('-250000');
    expect(headings).not.toContain('Fee');
  });

  it('holds every record of the book, each under the headings of the blank workbook', async () => {
    const book = standInBook({});
    const all = Object.fromEntries(BOOK_KIND_ORDER.map((kind) => [kind, book.records(kind)]));
    const blank = await rowsOf({});
    for (const [kind, rows] of await rowsOf(all)) {
      expect(rows.slice(0, 2)).toEqual(blank.get(kind));
      expect(rows.slice(2)).toHaveLength(book.records(kind).length);
    }
    expect(book.records('holding').length).toBeGreaterThan(0);
  });

  it('writes a text that a spreadsheet cannot hold as it is, and still opens', async () => {
    const odd = 'Trial \u0001 & <Cedar> "Holdings"\nInc.';
    const rows = await rowsOf({ company: [record({ company: odd }, 'company')] });
    expect(rows.get('company')?.[2]?.[0]).toBe(odd);
  });
});
