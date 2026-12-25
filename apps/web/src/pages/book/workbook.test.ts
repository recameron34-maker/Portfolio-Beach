import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { isRelationKind, RELATION_KINDS } from '@pb/contracts';
import type { BookKind, BookRecord } from '@pb/contracts';
import type { FileFacts } from '@pb/report-engine';
import {
  BOOK_FILE_LIMITS,
  BOOK_KIND_ORDER,
  BOOK_KIND_SPECS,
  bookFieldsOf,
  readBookFile,
  workbookGrids,
} from '@pb/validation';
import type { BookCell, BookFileReading, BookGrid } from '@pb/validation';
import { readWorkbook } from '@pb/xlsx';
import type { StyledCell, WorkbookSheet } from '@pb/xlsx';
import { nodeInflateRaw } from '@pb/xlsx/node';
import {
  lineNow,
  READ_NEXT,
  SAID_ANEW,
  SENT_SHEETS,
} from '../../../../../packages/validation/src/book/entry-workbook.sent.js';
import { clearTaxonomyLabels, MISSING, registerTaxonomyLabels } from '../../lib/format.js';
import { bookTaxonomy } from '../../test/book-api.js';
import { EXPORT_MADE } from '../../test/downloads.js';
import { missingFixture } from '../../test/fixtures-missing.js';
import { gapRows } from './gaps.js';
import type { GapRow } from './gaps.js';
import { isOwnName } from './names.js';
import { standInBook } from './test-api.js';
import { bookSheets, bookWorkbook, gapSheets, gapWorkbook } from './workbook.js';

const FACTS: FileFacts = { title: 'All records', what: 'A test.', rows: 1, made: EXPORT_MADE };
const whole = async (records: Parameters<typeof bookSheets>[0]): Promise<WorkbookSheet[]> =>
  (await readWorkbook(bookWorkbook(records, FACTS), { inflateRaw: nodeInflateRaw })).sheets;
/** Its sheets of records; the one in front says what the file is. */
const read = async (records: Parameters<typeof bookSheets>[0]): Promise<WorkbookSheet[]> =>
  (await whole(records)).slice(1);
/** What each kind's sheet holds, line by line. */
const rowsOf = async (
  records: Parameters<typeof bookSheets>[0],
): Promise<ReadonlyMap<BookKind, readonly (readonly string[])[]>> => {
  const sheets = new Map((await read(records)).map(({ name, rows }) => [name, rows]));
  return new Map(
    BOOK_KIND_ORDER.flatMap((kind) => {
      const rows = sheets.get(BOOK_KIND_SPECS[kind].plural);
      return rows === undefined ? [] : [[kind, rows]];
    }),
  );
};
/** The kinds of the book itself: what investor relations keeps has a workbook of its own (D40). */
const OF_THE_BOOK = BOOK_KIND_ORDER.filter((kind) => !isRelationKind(kind));

beforeEach(() => registerTaxonomyLabels(bookTaxonomy().domains.flatMap((domain) => domain.terms)));
afterEach(clearTaxonomyLabels);

/** Fields with no column of their own: a ledger's, in the place of a type and an amount, and a deal's note. */
const NO_COLUMN: Partial<Record<BookKind, readonly string[]>> = {
  cash_flow: ['contribution', 'distribution', 'recallable', 'fee', 'expense'],
  deal: ['note'],
  // Asked for on the sheet of investor relations, and here once a client says one of them.
  client: bookFieldsOf('client').flatMap(({ key }) => (key === 'client' ? [] : key)),
};

describe('the sheets of records', () => {
  it('has one sheet for each kind, in the order of the lists, under its plain name', async () => {
    expect((await read({})).map((sheet) => sheet.name)).toEqual(
      OF_THE_BOOK.map((kind) => BOOK_KIND_SPECS[kind].plural),
    );
  });

  it('has a sheet for what investor relations keeps, where something of it is on record', async () => {
    const one = (kind: BookKind): BookRecord => ({
      id: '00000000-0000-4000-8000-000000000001',
      title: 'Example Pension Plan',
      values: Object.fromEntries(bookFieldsOf(kind).map(({ key }) => [key, null])),
      source: null,
      updatedAt: null,
    });
    const rows = await rowsOf(
      Object.fromEntries(RELATION_KINDS.map((kind) => [kind, [one(kind)]])),
    );
    for (const kind of RELATION_KINDS)
      expect(rows.get(kind)?.[1], kind).toEqual(bookFieldsOf(kind).map(({ label }) => label));
    // What a client says of itself stands behind its name, and only what one of them says.
    const said = await rowsOf({
      client: [
        { ...one('client'), values: { client: 'Example Pension Plan', city: 'Springfield' } },
      ],
    });
    expect(said.get('client')?.[1]).toEqual(['Client', 'City']);
  });

  it('says in front what the file is, and that each amount has its own currency beside it', async () => {
    const [about] = await whole({});
    expect(about?.name).toBe('About this file');
    expect(about?.rows).toEqual(
      expect.arrayContaining([
        ['All records'],
        ['What it is', 'A test.'],
        ['Currency', 'The one beside each amount, amounts in full'],
        ['Made by', EXPORT_MADE.by],
      ]),
    );
  });

  it('opens as the one teams were given, and what came later stands behind it', async () => {
    // The sheets it has beyond the kinds of record explain them, or are for later. A list kept by
    // approvers is no part of what a whole team fills in: it stands behind the sheets it was given.
    const given = OF_THE_BOOK.filter((kind) => BOOK_KIND_SPECS[kind].readBy === undefined);
    const kinds = new Set(given.map((kind) => BOOK_KIND_SPECS[kind].plural));
    const sent = SENT_SHEETS.filter(({ name }) => kinds.has(name));
    expect(sent).toHaveLength(given.length);
    // No other line is another one than teams were given.
    expect(
      Object.keys(SAID_ANEW).every((name) =>
        sent.some((sheet) => sheet.name === name && sheet.over.endsWith(READ_NEXT)),
      ),
    ).toBe(true);
    // A row copied from one to the other stands under its own headings: a field added since is behind them.
    const addedTo = (kind: BookKind | undefined): string[] =>
      bookFieldsOf(kind ?? 'vehicle')
        .filter(({ key, added }) => added && NO_COLUMN[kind ?? 'vehicle']?.includes(key) !== true)
        .map(({ label }) => label);
    const sheets = await read({});
    expect(sheets.slice(0, sent.length).map(({ name, rows }) => [name, ...rows])).toEqual(
      sent.map((sheet, at) => [
        sheet.name,
        [lineNow(sheet)],
        [...sheet.headings, ...addedTo(given[at])],
      ]),
    );
    expect(sheets.slice(sent.length).map(({ name }) => name)).toEqual(['Restricted names']);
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
        .filter((key) => NO_COLUMN[kind]?.includes(key) !== true);
      const stand = headings.map((heading) => fieldOf(kind, heading));
      const first = stand.slice(0, fields.length);
      expect(first.every((of) => of.length === 1)).toBe(true);
      expect(first.flat().sort()).toEqual([...fields].sort());
      // And nothing stands behind them: every heading of that workbook has its field.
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
    const sheet = bookSheets({ [kind]: [record(values, kind)] }).find(
      ({ name }) => name === BOOK_KIND_SPECS[kind].plural,
    );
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

  it('writes shares, what one costs and a ratio so that each reads as what it is', () => {
    const sheet = bookSheets({
      security: [
        record(
          {
            company: 'Trial Cedar Holdings',
            securityClass: 'Series B Preferred',
            sharesHeld: '1250000.5',
            costPerShare: '9.1666666667',
            conversionRatio: '2',
            dayCount: 'day_count.actual_365',
          },
          'security',
        ),
      ],
    })[BOOK_KIND_ORDER.indexOf('security')];
    const [, headings = [], row = []] = sheet?.rows ?? [];
    const under = (label: string): StyledCell | undefined =>
      row[headings.findIndex((cell) => cell.t === 'text' && cell.v === label)];
    expect(under('Shares held')).toEqual({ t: 'number', v: '1250000.5', style: 'integer' });
    expect(under('Cost per share')).toEqual({ t: 'number', v: '9.1666666667', style: 'money' });
    expect(under('Conversion ratio')).toEqual({ t: 'text', v: '2:1' });
    expect(under('Shares outstanding')).toEqual({ t: 'text', v: MISSING });
    // Its own column, behind the ones of the workbook that was given out.
    expect(under('Day count')).toEqual({ t: 'text', v: 'Actual/365' });
  });

  it('writes an exchange rate with every digit it has', () => {
    const sheet = bookSheets({
      exchange_rate: [
        record({ date: '2026-06-30', currency: 'EUR', dollars: '1.08324100' }, 'exchange_rate'),
      ],
    })[BOOK_KIND_ORDER.indexOf('exchange_rate')];
    const [, headings = [], row = []] = sheet?.rows ?? [];
    const at = headings.findIndex(
      (cell) => cell.t === 'text' && cell.v === 'US dollars for one unit',
    );
    expect(row[at]).toEqual({ t: 'number', v: '1.08324100', style: 'plain' });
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

  it('keeps the note of a deal that has one, beside the stage it is at', async () => {
    const deal = { name: 'Trial Larch', stage: 'deal_stage.passed', note: 'Priced too high' };
    const [, headings = [], row = []] =
      (await rowsOf({ deal: [record(deal, 'deal')] })).get('deal') ?? [];
    const at = headings.indexOf('Stage');
    expect(headings.slice(at, at + 2)).toEqual(['Stage', 'Note']);
    expect(row.slice(at, at + 2)).toEqual(['Passed', 'Priced too high']);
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

  it('puts what came later of a deal under its own headings, past the ones no field takes', async () => {
    const deal = record({ name: 'Project Example', nextStep: 'Call the lender' }, 'deal');
    const [, headings = [], row = []] = (await rowsOf({ deal: [deal] })).get('deal') ?? [];
    expect(row[headings.indexOf('Deal name')]).toBe('Project Example');
    expect(row[headings.indexOf('Stage')] ?? '').toBe('');
    expect(row[headings.indexOf('Next step')]).toBe('Call the lender');
    expect(headings.indexOf('Next step')).toBeGreaterThan(headings.indexOf('Stage'));
  });

  it('writes a text that a spreadsheet cannot hold as it is, and still opens', async () => {
    const odd = 'Trial \u0001 & <Cedar> "Holdings"\nInc.';
    const rows = await rowsOf({ company: [record({ company: odd }, 'company')] });
    expect(rows.get('company')?.[2]?.[0]).toBe(odd);
  });
});

describe('the workbook of what is missing', () => {
  const rows = gapRows(missingFixture().gaps);
  const kinds = BOOK_KIND_ORDER.filter((kind) => rows.some((row) => row.kind === kind));
  const rowsAs = (kind: BookKind): GapRow[] => rows.filter((row) => row.kind === kind);
  /** The workbook as Add files opens it, by the reader the API has: what it is, then its sheets. */
  const opened = async (): Promise<{ about: BookGrid; sheets: BookGrid[] }> => {
    const [about, ...sheets] = await workbookGrids(gapWorkbook(rows, FACTS), {
      inflateRaw: nodeInflateRaw,
      limits: BOOK_FILE_LIMITS,
    });
    if (about === undefined) throw new Error('the workbook has no sheet');
    return { about, sheets };
  };
  const readBack = (grids: readonly BookGrid[]): BookFileReading =>
    readBookFile({
      fileName: 'what-is-missing.xlsx',
      grids,
      lists: new Map(bookTaxonomy().domains.map(({ domain, terms }) => [domain, terms])),
      bookCurrency: 'USD',
      limits: { maxRows: 5000 },
    });
  /** What a row says, as the reader and the page give it: by field, without the gaps. */
  const said = (values: BookRecord['values']): [string, string][] =>
    Object.entries(values).flatMap(([key, value]) => (value === null ? [] : [[key, value]]));

  it('has the sheets that have rows alone, each under the headings of the blank workbook', async () => {
    const blank = new Map((await read({})).map((sheet) => [sheet.name, sheet.rows[1]]));
    const { about, sheets } = await opened();
    expect(about.name).toBe('About this file');
    expect(sheets.map(({ name }) => name)).toEqual(
      kinds.map((kind) => BOOK_KIND_SPECS[kind].plural),
    );
    // What is only useful has no row: the terms of a fund, a base case, the classes of a company.
    expect(sheets.map(({ name }) => name)).toEqual([
      'Companies',
      'Client commitments',
      'Fund commitments',
      'Holdings',
      'Cash flows',
      'Capital account statements',
      'Company quarters',
    ]);
    for (const { name, rows: lines } of sheets)
      expect(
        lines[1]?.map(({ text }) => text),
        name,
      ).toEqual(blank.get(name));
  });

  it('fills in what is known and leaves empty what is not, names too', () => {
    const cells = gapSheets(rows).flatMap(({ rows: [, , ...lines] }) => lines);
    expect(cells).toHaveLength(rows.length);
    cells.forEach((line, at) => {
      const { kind, values } = rows[at] ?? { kind: 'holding', values: {} };
      const known = Object.values(values).filter((value) => value !== null).length;
      expect(
        line.filter(({ t }) => t !== 'empty'),
        kind,
      ).toHaveLength(known);
    });
    // No cell says that nothing is on record: it waits to be filled in.
    expect(cells.flat().filter((cell) => cell.t === 'text' && cell.v === MISSING)).toEqual([]);
  });

  it('says over the headings which cells to fill in', () => {
    const over = new Map(
      gapSheets(rows).map(({ name, rows: lines }) => {
        const cell = lines[0]?.[0];
        return [name, cell?.t === 'text' ? cell.v : null];
      }),
    );
    expect(over.get('Holdings')).toBe(
      'What one of our investments cost, paid back and is worth at a date. Fill in the empty cells under Investment date, As of, Distributions to date and Value. The rest is what is on record, and a cell that stays empty changes nothing.',
    );
    expect(over.get('Company quarters')).toContain(
      'Fill in the empty cells under Quarter end, Revenue, EBITDA, Enterprise value and Net debt.',
    );
    expect(over.get('Cash flows')).toBe(
      'Money that moved between one of our vehicles and an investment or a fund on a day. Fill in the empty cells under Date, Type and Amount. Each payment is a row of its own, so copy the row for the next one. The rest is what is on record, and a cell that stays empty changes nothing.',
    );
  });

  it('comes back as it was handed out: what is on record, and rows that wait to be filled in', async () => {
    const { about, sheets } = await opened();
    const reading = readBack([about, ...sheets]);
    // The investment without a value has no day either: its row is of the investment alone, and
    // changes nothing of it until it is filled in.
    expect(reading.rows.flatMap(({ findings }) => findings)).toEqual([]);
    expect(reading.rows.map(({ values }) => values.investmentNumber)).toContain('MI-004');
    expect(reading.sheets.flatMap(({ needs }) => needs)).toEqual([]);
    const completes = rows.filter(
      ({ kind, values }) =>
        !['cash_flow', 'mark', 'statement', 'base_case'].includes(kind) &&
        values.periodEnd !== null,
    );
    expect(reading.rows.map(({ kind, values }) => [kind, ...said(values)])).toEqual(
      completes.map(({ kind, values }) => [kind, ...said(values)]),
    );
    const setAside = reading.sheets.flatMap(({ skipped }) => skipped.filter(({ row }) => row > 2));
    expect(setAside).toHaveLength(rows.length - completes.length);
    expect(new Set(setAside.map(({ reason }) => reason)).size).toBe(1);
  });

  it('comes back filled in as the records that close the gaps', async () => {
    const answers: Record<string, string> = {
      date: '2023-04-28',
      amount: '10000000.00',
      flowType: 'flow_type.contribution',
      asOf: '2026-09-30',
      value: '15500000.00',
      paidIn: '1000000.00',
      distributions: '250000.00',
      entryDate: '2022-05-20',
      commitmentDate: '2021-12-10',
      periodEnd: '2026-09-30',
      revenueLtm: '61000000.00',
      ebitdaLtm: '12500000.00',
      ev: '125000000.00',
      netDebt: '39000000.00',
      sector: 'sector.software',
      geography: 'geography.europe',
      ownership: '0.625',
      managementFee: '0.0175',
      carriedInterest: '0.2',
      preferredReturn: '0.08',
      investmentPeriodEnd: '2026-12-10',
      termEnd: '2031-12-10',
      caseDate: '2024-02-15',
      plannedExit: '2029-02-28',
      exitMultiple: '11',
      moic: '2.5',
      irr: '0.2',
    };
    const typed = (key: string): BookCell => {
      const text = answers[key] ?? '';
      if (/^\d{4}-/.test(text)) return { text, kind: 'date', percent: false };
      if (/^\d/.test(text)) return { text, kind: 'number', percent: false };
      const terms = bookTaxonomy().domains.flatMap((domain) => domain.terms);
      const label = terms.find(({ code }) => code === text)?.label ?? '';
      return { text: label, kind: 'text', percent: false };
    };
    const { about, sheets } = await opened();
    const filled = sheets.map((grid, at) => {
      const own = rowsAs(kinds[at] ?? 'holding');
      const { fields } = BOOK_KIND_SPECS[kinds[at] ?? 'holding'];
      const [over = [], headings = [], ...lines] = grid.rows;
      return {
        ...grid,
        rows: [
          over,
          headings,
          ...lines.map((line, i) =>
            headings.map(({ text: heading }, column): BookCell => {
              const field = fields.find(({ label }) => label === heading);
              return field !== undefined && own[i]?.open.includes(field.key) === true
                ? typed(field.key)
                : (line[column] ?? { text: '', kind: 'empty', percent: false });
            }),
          ),
        ],
      };
    });
    const reading = readBack([about, ...filled]);
    expect(reading.rows.flatMap(({ findings }) => findings)).toEqual([]);
    expect(reading.rows.map(({ kind, values }) => [kind, new Map(said(values))])).toEqual(
      rows.map(({ kind, values, open }) => [
        kind,
        new Map([
          ...said(values),
          ...open.map((key): [string, string] => [key, answers[key] ?? '']),
        ]),
      ]),
    );
  });
});
