import { describe, expect, it } from 'vitest';
import type { BookKind } from '@pb/contracts';
import { LISTS, gridOf } from './fixtures.js';
import { readColumns } from './columns.js';
import type { BookCell, BookGrid } from './reading.js';
import { recognize } from './recognize.js';
import { sortRows } from './rows.js';
import type { SortedRows } from './rows.js';
import { tablesOf } from './table.js';
import { readCell } from './values.js';

/* Which rows of a table are records and which are not (decision 0041, D7). Every name is invented. */

type Rows = readonly (readonly (string | BookCell)[])[];

const sorted = (
  rows: Rows,
  options: { kind?: BookKind; merged?: string[]; leaveOut?: number[]; vehicles?: string[] } = {},
): SortedRows => {
  const grid: BookGrid = { ...gridOf('Holdings', rows), merged: options.merged ?? [] };
  const [table] = tablesOf(grid);
  if (table === undefined) throw new Error('no table');
  const context = { lists: LISTS, bookCurrency: 'USD', terms: new Map() };
  const kind = options.kind ?? 'holding';
  const { columns: uses } = recognize(table, {
    ...context,
    titles: [],
    fileName: 'Book.xlsx',
    only: false,
    kind,
  });
  const { columns } = readColumns({
    table,
    kind,
    columns: uses,
    scale: '1',
    stated: null,
    answers: { mark: null, order: null, share: null },
    file: {
      marks: { point: false, comma: false, open: false },
      dates: { dayFirst: false, monthFirst: false, open: false },
    },
  });
  return sortRows({
    table,
    kind,
    columns,
    uses,
    leaveOut: new Set(options.leaveOut ?? []),
    known: (party, name) => party === 'vehicle' && (options.vehicles ?? []).includes(name),
    answer: null,
    upTo: null,
    day: null,
    context,
    plain: false,
    exactOf: (row, column) => {
      const cell = grid.rows[row]?.[column.index];
      return cell === undefined
        ? null
        : (readCell(column.field, cell, column.style, context).exact ?? null);
    },
  });
};
/** The rows read as records, as the spreadsheet counts them, with what the headings over them give. */
const records = (found: SortedRows): [number, Record<string, string>][] =>
  found.records.map(({ index, sections }) => [
    index + 1,
    Object.fromEntries(sections.map(({ field, text }) => [field, text])),
  ]);
const skipped = (found: SortedRows): [number, string][] =>
  found.skipped.map(({ row, reason }) => [row, reason]);

const HEAD = ['Company', 'Sector', 'Cost', 'Fair value'];

describe('rows that are no record', () => {
  it('are each listed with the reason and what they say', () => {
    const found = sorted(
      [
        HEAD,
        ['Trial Cedar', 'Software', '100', '150'],
        [],
        ['Trial Oak', 'Healthcare', '200', '250'],
        HEAD,
        ['Trial Elm', 'Software', '300', '350'],
        ['Total', '', '600', '750'],
        ['Average', '', '200', '250'],
        [],
        ['(1) Valued at cost.'],
        ['Source: the finance team'],
      ],
      { leaveOut: [6] },
    );
    expect(records(found).map(([row]) => row)).toEqual([2, 4]);
    expect(found.skipped).toEqual([
      { row: 3, reason: 'It is empty.', text: '' },
      { row: 5, reason: 'It repeats the headings.', text: 'Company | Sector | Cost | Fair value' },
      { row: 6, reason: 'You left it out.', text: 'Trial Elm | Software | 300 | 350' },
      { row: 7, reason: 'It is a total of other rows.', text: 'Total | 600 | 750' },
      { row: 8, reason: 'It is worked out from other rows.', text: 'Average | 200 | 250' },
      { row: 9, reason: 'It is empty.', text: '' },
      { row: 10, reason: 'It is a note, not a row.', text: '(1) Valued at cost.' },
      { row: 11, reason: 'It is a note, not a row.', text: 'Source: the finance team' },
    ]);
  });

  it('are told from a company whose name only starts like a total', () => {
    const rows = sorted([
      ['Company', 'Vehicle', 'Cost', 'Fair value'],
      ['Total Cedar Systems', 'Sample Beach I', '100', '150'],
      ['Control Oak', 'Sample Beach I', '100', '150'],
      ['Total Sample Beach I', '', '200', '300'],
      ['Trial Elm', 'Sample Beach II', '300', '350'],
      ['Total', 'Sample Beach II', '300', '350'],
    ]);
    expect(records(rows).map(([row]) => row)).toEqual([2, 3, 5]);
    // With nothing beside the name to tell, the sums do: this one adds up to nothing above it.
    const bare = sorted([
      ['Company', 'Cost', 'Fair value'],
      ['Trial Oak', '100', '150'],
      ['Total Cedar Systems', '700', '900'],
      ['Total investments', '800', '1050'],
    ]);
    expect(records(bare).map(([row]) => row)).toEqual([2, 3]);
    expect(bare.findings.map(({ code, cell }) => [code, cell])).toEqual([['maybe_total', 'A3']]);
  });

  it('are told from a company with a total of something else beside it', () => {
    const found = sorted([
      HEAD,
      ['Trial Cedar', 'Software', '100', '150'],
      ['Trial Oak', 'Total', '200', '250'],
      ['Trial Elm', '', '300', '350'],
      ['Total', '', '600', '750'],
    ]);
    expect(records(found).map(([row]) => row)).toEqual([2, 3, 4]);
    // With lines of the company over or under it, it is the total of those.
    const own = sorted([
      HEAD,
      ['Trial Cedar', 'Software', '100', '150'],
      ['Trial Cedar', 'Healthcare', '200', '250'],
      ['Trial Cedar', 'Total', '300', '400'],
      ['Trial Oak', 'Total', '500', '600'],
      ['', 'Software', '300', '350'],
      ['', 'Healthcare', '200', '250'],
    ]);
    expect(records(own).map(([row]) => row)).toEqual([2, 3, 6, 7]);
  });

  it('include a total without a word on it, when it adds up', () => {
    const found = sorted([
      HEAD,
      ['Trial Cedar', 'Software', '100', '150'],
      ['Trial Oak', 'Healthcare', '200', '250'],
      ['', '', '300', '400'],
      ['Trial Elm', 'Software', '300', '350'],
      ['', '', '999', ''],
    ]);
    // The last one adds up to nothing, so it stays a row, and says it has no name.
    expect(records(found).map(([row]) => row)).toEqual([2, 3, 5, 6]);
    expect(skipped(found)).toEqual([[4, 'It adds up the rows above it, without saying so.']]);
    // A multiple beside the sums is worked out like them.
    const withMultiple = sorted([
      ['Company', 'Cost', 'Fair value', 'MOIC'],
      ['Trial Cedar', '100', '150', '1.5'],
      ['Trial Oak', '200', '250', '1.25'],
      ['', '300', '400', '1.33'],
    ]);
    expect(skipped(withMultiple)).toEqual(skipped(found));
  });

  it('are totals wherever the word stands and whatever is written with it', () => {
    const found = sorted([
      ['Vehicle', 'Company', 'Cost', 'Fair value'],
      ['Sample Beach I', 'Trial Cedar', '100', '150'],
      ['Sample Beach I', 'Trial Oak', '200', '250'],
      ['Sample Beach I', 'Total', '300', '400'],
      ['Sample Beach II', 'Trial Elm', '300', '350'],
      ['Total Sample Beach II (USD)', '', '300', '350'],
      ['Total as of 30 September 2026', '', '600', '750'],
      ['Grand total in USD mm', '', '601', '750'],
    ]);
    expect(records(found).map(([row]) => row)).toEqual([2, 3, 5]);
    expect(found.totals.map(({ index, covers }) => [index + 1, covers])).toEqual([
      [4, [0, 1]],
      [6, [2]],
      [7, [0, 1, 2]],
      [8, [0, 1, 2]],
    ]);
    expect(found.findings).toEqual([]);
  });

  it('include the measures and the value under a ledger', () => {
    const found = sorted(
      [
        ['Date', 'Investment', 'Type', 'Amount'],
        ['2026-01-15', 'Trial Cedar', 'Capital call', '100'],
        ['2026-09-30', 'Trial Cedar', 'NAV', '150'],
        ['', 'Trial Oak', 'Ending value', '250'],
        ['Net IRR', '', '', '12'],
        ['Gross MOIC', '', '', '1.5'],
      ],
      { kind: 'cash_flow' },
    );
    expect(records(found).map(([row]) => row)).toEqual([2]);
    expect(skipped(found)).toEqual([
      [3, 'It gives a value at a date, which is no cash flow.'],
      [4, 'It gives a value at a date, which is no cash flow.'],
      [5, 'It is worked out from other rows.'],
      [6, 'It is worked out from other rows.'],
    ]);
  });

  it('include the ones their own status sets aside', () => {
    const found = sorted([
      [...HEAD, 'Status'],
      ['Trial Cedar', 'Software', '100', '150', 'Approved'],
      ['Trial Cedar', 'Software', '100', '140', 'Superseded'],
      ['Trial Oak', 'Software', '100', '140', 'Void'],
    ]);
    expect(records(found).map(([row]) => row)).toEqual([2]);
    expect(skipped(found)).toEqual([
      [3, 'Its status is "Superseded".'],
      [4, 'Its status is "Void".'],
    ]);
  });
});

describe('what stands beside the investments of a schedule', () => {
  it('is set aside: the cash, the other assets and all of it together', () => {
    const lines = [
      'Cash and cash equivalents',
      'Cash at bank',
      'Other assets, net of liabilities',
      'Liabilities in excess of other assets',
      'Receivables',
      'Net Assets',
      'Net asset value',
      'Partners\u2019 capital',
    ];
    const found = sorted([
      HEAD,
      ['Trial Cedar', 'Software', '100', '150'],
      ['Total investments', '', '100', '150'],
      ...lines.map((line) => [line, '', '', '10']),
    ]);
    expect(records(found)).toEqual([[2, {}]]);
    const reason = 'It is cash, another asset or the net assets of the vehicle, and no investment.';
    expect(skipped(found).slice(1)).toEqual(lines.map((_, i) => [i + 4, reason]));
  });

  it('is told from a company whose name has such a word in it', () => {
    const found = sorted([
      HEAD,
      ['Cash Logistics Group', 'Software', '100', '150'],
      ['Capital Assets', 'Financials', '50', '60'],
      ['Net Zero Assets Ltd', '', '20', '30'],
    ]);
    expect(records(found).map(([row]) => row)).toEqual([2, 3, 4]);
  });
});

describe('a line that counts the rows', () => {
  it('is set aside', () => {
    const list: Rows = [
      ['Sponsor', 'Tier', 'Region'],
      ['Example Partners', 'Core', 'US'],
      ['Sample Capital', 'Watch', 'Europe'],
      ['2 managers'],
    ];
    const found = sorted(list, { kind: 'sponsor' });
    expect(skipped(found)).toEqual([[4, 'It counts the rows.']]);
    expect(found.findings).toEqual([]);
  });
});

describe('a name alone over a group', () => {
  it('is the vehicle of the rows under it when it is named like one, or known as one', () => {
    const found = sorted(
      [
        HEAD,
        ['Sample Beach Co-Invest I'],
        ['Trial Cedar', 'Software', '100', '150'],
        ['Subtotal', '', '100', '150'],
        ['Cedar Pool'],
        ['Trial Oak', 'Healthcare', '200', '250'],
        ['Total Cedar Pool', '', '200', '250'],
        ['Grand total', '', '300', '400'],
      ],
      { vehicles: ['Cedar Pool'] },
    );
    expect(records(found)).toEqual([
      [3, { vehicle: 'Sample Beach Co-Invest I' }],
      [6, { vehicle: 'Cedar Pool' }],
    ]);
    expect(skipped(found)).toEqual([
      [2, 'It is the heading of the rows under it, and gives their vehicle.'],
      [4, 'It is a total of other rows.'],
      [5, 'It is the heading of the rows under it, and gives their vehicle.'],
      [7, 'It is a total of other rows.'],
      [8, 'It is a total of other rows.'],
    ]);
    expect(found.unnamed).toEqual([]);
  });

  it('is told by names that differ only in their number', () => {
    const found = sorted([
      HEAD,
      ['Sample Beach I'],
      ['Trial Cedar', 'Software', '100', '150'],
      ['Sample Beach II'],
      ['Trial Oak', 'Healthcare', '200', '250'],
    ]);
    expect(records(found)).toEqual([
      [3, { vehicle: 'Sample Beach I' }],
      [5, { vehicle: 'Sample Beach II' }],
    ]);
  });

  it('can be a value of a list, inside another heading', () => {
    const found = sorted([
      ['Company', 'Cost', 'Fair value'],
      ['Sample Beach Co-Invest I'],
      ['Software'],
      ['Trial Cedar', '100', '150'],
      ['Healthcare'],
      ['Trial Oak', '200', '250'],
      ['Sample Beach Co-Invest II'],
      ['Trial Elm', '300', '350'],
    ]);
    expect(records(found)).toEqual([
      [4, { vehicle: 'Sample Beach Co-Invest I', sector: 'Software' }],
      [6, { vehicle: 'Sample Beach Co-Invest I', sector: 'Healthcare' }],
      [8, { vehicle: 'Sample Beach Co-Invest II' }],
    ]);
  });

  it('is asked about when it could be anything, once for them all', () => {
    const found = sorted([
      HEAD,
      ['Core'],
      ['Trial Cedar', 'Software', '100', '150'],
      ['Tactical'],
      ['Trial Oak', 'Healthcare', '200', '250'],
    ]);
    expect(found.unnamed).toEqual([
      { row: 2, text: 'Core' },
      { row: 4, text: 'Tactical' },
    ]);
    expect(records(found)).toEqual([
      [3, {}],
      [5, {}],
    ]);
  });

  it('is not asked about when it says how far the rows under it are', () => {
    const pipeline = sorted(
      [
        ['Deal', 'Sponsor', 'Date received'],
        ['Active'],
        ['Project Cedar', 'Example Partners', '2026-11-03'],
        ['On hold:'],
        ['Project Oak', 'Example Partners', '2026-11-20'],
        ['Passed (1)'],
        ['Project Elm', 'Example Partners', '2026-11-21'],
      ],
      { kind: 'deal' },
    );
    expect(pipeline.unnamed).toEqual([]);
    const said =
      'It is a heading over the rows under it, and says how far they are, not what they are of.';
    // "Passed" is a stage of the pipeline: the deals under it are taken in as passed.
    expect(skipped(pipeline)).toEqual([
      [2, said],
      [4, said],
      [6, 'It is the heading of the rows under it, and gives their stage.'],
    ]);
    expect(records(pipeline)).toEqual([
      [3, {}],
      [5, {}],
      [7, { stage: 'Passed' }],
    ]);
    const track = sorted([
      HEAD,
      ['Fully Realized Investments'],
      ['Trial Cedar', 'Software', '100', '0'],
      ['Unrealized'],
      ['Trial Birch', 'Software', '100', '150'],
    ]);
    expect([track.unnamed, records(track)]).toEqual([
      [],
      [
        [3, {}],
        [5, {}],
      ],
    ]);
  });

  it('names what a ledger without names is of', () => {
    const found = sorted(
      [
        ['Date', 'Type', 'Amount'],
        ['Example Growth Partners III'],
        ['2026-01-15', 'Capital call', '100'],
        ['Trial Cedar'],
        ['2026-02-15', 'Capital call', '200'],
      ],
      { kind: 'cash_flow' },
    );
    expect(records(found)).toEqual([
      [3, { fund: 'Example Growth Partners III' }],
      [5, { company: 'Trial Cedar' }],
    ]);
  });

  it('is a record of its own in a list of names, and that is said', () => {
    const found = sorted(
      [
        ['Sponsor', 'Tier', 'Region'],
        ['Example Partners', 'Core', 'US'],
        ['Sample Capital'],
        ['Trial Equity', 'Watch', 'Europe'],
      ],
      { kind: 'sponsor' },
    );
    expect(records(found).map(([row]) => row)).toEqual([2, 3, 4]);
    expect(found.findings.map(({ code, cell }) => [code, cell])).toEqual([['only_name', 'A3']]);
  });
});

describe('a name given once for several rows', () => {
  const ledger: Rows = [
    ['Investment', 'Date', 'Type', 'Amount'],
    ['Trial Cedar', '2026-01-15', 'Capital call', '100'],
    ['', '2026-02-15', 'Capital call', '200'],
    ['', '2026-03-15', 'Distribution', '50'],
    ['Trial Oak', '2026-01-20', 'Capital call', '70'],
    ['', '2026-04-20', 'Distribution', '80'],
  ];
  const carried = (found: SortedRows): (string | undefined)[] =>
    found.records.map((record) => record.carried.get(0)?.at);

  it('is read for the blank cells under it when the column is written so', () => {
    const found = sorted(ledger, { kind: 'cash_flow' });
    expect(carried(found)).toEqual([undefined, 'A2', 'A2', undefined, 'A5']);
    expect(found.findings.map(({ code }) => code)).toEqual(['carried_down']);
  });

  it('is read for one blank cell too when a row cannot do without the name', () => {
    const people: Rows = [
      ['Firm', 'Name', 'Email'],
      ['Example Partners', 'Ana Probe', 'ana@example.com'],
      ['', 'Ben Probe', 'ben@example.com'],
      ['Sample Capital', 'Cleo Probe', 'cleo@example.com'],
      ['Trial Equity', 'Dan Probe', 'dan@example.com'],
    ];
    const found = sorted(people, { kind: 'contact' });
    expect(carried(found)).toEqual([undefined, 'A2', undefined, undefined]);
    expect(found.findings.map(({ severity, message }) => [severity, message])).toEqual([
      [
        'warning',
        'Column A gives a sponsor once over the rows it is for: the blank cell in row 3 is read as the one above it. Check that this is right.',
      ],
    ]);
    // Money is not put under a name on so little: the row is held until it says whose it is.
    const holdings = sorted([
      ['Vehicle', 'Company', 'Cost'],
      ['Sample Beach I', 'Trial Cedar', '100'],
      ['Sample Beach II', 'Trial Oak', '200'],
      ['', 'Trial Elm', '300'],
    ]);
    expect(carried(holdings)).toEqual([undefined, undefined, undefined]);
    // Where a name is written twice in turn, a blank is a gap.
    const twice = people.map((row, i) => (i === 4 ? ['Sample Capital', ...row.slice(1)] : row));
    expect(carried(sorted(twice, { kind: 'contact' }))).toEqual(Array(4).fill(undefined));
  });

  it('is read under a merged cell, and nowhere else', () => {
    const rows: Rows = [
      ['Company', 'Vehicle', 'Cost'],
      ['Trial Cedar', 'Sample Beach I', '100'],
      ['Trial Oak', '', '200'],
      ['Trial Elm', 'Sample Beach I', '300'],
      ['Trial Ash', '', '400'],
      ['Trial Fir', 'Sample Beach II', '500'],
    ];
    const at = (found: SortedRows): (string | undefined)[] =>
      found.records.map((record) => record.carried.get(1)?.at);
    expect(at(sorted(rows))).toEqual([undefined, undefined, undefined, undefined, undefined]);
    expect(at(sorted(rows, { merged: ['B2:B3'] }))).toEqual([
      undefined,
      'B2',
      undefined,
      undefined,
      undefined,
    ]);
  });
});

describe('an amount merged over several rows', () => {
  it('is read once, and said', () => {
    const found = sorted(
      [
        ['Company', 'Vehicle', 'Cost'],
        ['Trial Cedar', 'Sample Beach I', '100'],
        ['Trial Oak', '', ''],
        ['Trial Elm', 'Sample Beach II', '300'],
      ],
      { merged: ['B2:B3', 'C2:C3', 'A8:C8'] },
    );
    expect(found.records.map(({ carried }) => [...carried.keys()])).toEqual([[], [1], []]);
    expect(found.findings).toEqual([
      {
        code: 'merged_figure',
        severity: 'warning',
        message:
          'Cell C2 is merged over rows 2 to 3, so its figure may be for all of them. It is read for row 2 only.',
        field: 'cost',
        cell: 'C2',
      },
    ]);
  });
});

describe('what a total covers', () => {
  it('is worked out from its words and from the sums', () => {
    const found = sorted([
      HEAD,
      ['Sample Beach I'],
      ['Trial Cedar', 'Software', '100', '150'],
      ['Trial Oak', 'Healthcare', '200', '250'],
      ['Total Sample Beach I', '', '300', '400'],
      ['Sample Beach II'],
      ['Trial Elm', 'Software', '300', '350'],
      ['Total Sample Beach II', '', '300', '355'],
      ['Grand total', '', '600', '750'],
    ]);
    expect(found.totals.map(({ index, label, covers }) => [index + 1, label, covers])).toEqual([
      [5, 'Total Sample Beach I', [0, 1]],
      [8, 'Total Sample Beach II', [2]],
      [9, 'Grand total', [0, 1, 2]],
    ]);
  });
});
