import { D } from '@pb/calc';
import { parseCellReference } from '@pb/xlsx';
import { describe, expect, it } from 'vitest';
import { dateCell, gridOf, readSheets, shareCell, sheetOf } from './fixtures.js';
import { bookField } from './kinds.js';
import type { BookCell, BookFileReading } from './reading.js';
import { PLAIN_STYLE, readCell } from './values.js';

/*
 * What holds for any file, tried on many drawn at random (decision 0041, D7): an amount or a day
 * is the same however it is written, a column wherever it stands, and a table whatever stands
 * over it. The draws are seeded, so a run that fails is the same run again.
 */

/** A small seeded generator (mulberry32). */
function seeded(seed: number): Draw {
  let state = seed;
  const random = (): number => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const below = (limit: number): number => Math.floor(random() * limit);
  return {
    below,
    pick: (values) => values[below(values.length)] as (typeof values)[number],
    shuffled: (values) => {
      const left = [...values];
      return values.map(() => left.splice(below(left.length), 1)[0] as (typeof values)[number]);
    },
  };
}
interface Draw {
  below: (limit: number) => number;
  pick: <T>(values: readonly T[]) => T;
  shuffled: <T>(values: readonly T[]) => T[];
}

const CONTEXT = { lists: new Map(), bookCurrency: 'USD', terms: new Map() };

/* ---- Amounts ---- */

type Mark = 'point' | 'comma';

/** An amount to the cent, of any size a record holds in practice. */
const amountOf = ({ below, pick }: Draw): string => {
  const whole = below(10 ** pick([1, 3, 4, 6, 8, 10]));
  const cents = String(pick([0, 0, 50, below(100)])).padStart(2, '0');
  const minus = whole > 0 && below(4) === 0 ? '-' : '';
  return `${minus}${whole}.${cents}`;
};

const grouped = (whole: string, group: string): string => {
  const groups: string[] = [];
  for (let end = whole.length; end > 0; end -= 3)
    groups.unshift(whole.slice(Math.max(0, end - 3), end));
  return groups.join(group);
};

/** An amount as somebody somewhere writes it, with one of the two marks for its decimals. */
function writtenAs(amount: string, mark: Mark, draw: Draw): string {
  const { pick, below } = draw;
  const point = mark === 'point' ? '.' : ',';
  const size = D(amount).abs();
  const isNegative = D(amount).isNegative();
  const digits = (value: string, group: string): string => {
    const [whole = '', fraction = ''] = value.split('.');
    return `${grouped(whole, group)}${fraction === '' ? '' : `${point}${fraction}`}`;
  };
  const group = pick(['', mark === 'point' ? ',' : '.', ' ', '\u00a0', '\u202f', "'", '\u2019']);
  const plain = pick([size.toFixed(), size.toFixed(2)]);
  let text = digits(plain, group);
  let unit = '';
  const way = below(6);
  if (way === 0) {
    const [word, times] = pick([
      ['k', '1000'],
      ['m', '1000000'],
      ['mm', '1000000'],
      [' million', '1000000'],
      ['bn', '1000000000'],
      [mark === 'comma' ? ' Mio.' : 'M', '1000000'],
    ] as const);
    text = digits(size.div(times).toFixed(), group);
    unit = word;
  } else if (way === 1)
    text = size
      .toExponential()
      .replace('.', point)
      .replace('e', pick(['e', 'E']));
  const [before, after] = pick([
    ['', ''],
    ['', ''],
    ['$', ''],
    ['$ ', ''],
    ['USD ', ''],
    ['\u20ac', ''],
    ['', ' EUR'],
    ['', ' \u20ac'],
    ['', ' USD'],
  ] as const);
  text = `${text}${unit}${after}`;
  if (isNegative)
    text = pick([
      `-${before}${text}`,
      `${before}-${text}`,
      `\u2212${before}${text}`,
      `(${before}${text})`,
      `${before}(${text})`,
      ...(unit === '' && after === '' && way !== 1 ? [`${before}${text}-`] : []),
    ]);
  else text = `${before}${text}`;
  return pick([text, text, ` ${text} `, `\u00a0${text}`]);
}

const cellOf = (text: string): BookCell => ({ text, kind: 'text', percent: false });

/** Hundreds of whole sheets are read in a test, on a machine that may be busy with others. */
const SLOW = 120_000;

describe('an amount', () => {
  it('is the same however it is written', () => {
    const draw = seeded(20261222);
    const field = bookField('cash_flow', 'amount');
    if (field === undefined) throw new Error('no such field');
    for (let i = 0; i < 6000; i += 1) {
      const amount = amountOf(draw);
      const mark = draw.pick(['point', 'comma'] as const);
      const text = writtenAs(amount, mark, draw);
      const { value } = readCell(field, cellOf(text), { ...PLAIN_STYLE, mark }, CONTEXT);
      expect(value, `${text} for ${amount}`).toBe(D(amount).toFixed(2));
    }
  });
});

/* ---- Days ---- */

const MONTHS =
  'January|February|March|April|May|June|July|August|September|October|November|December'.split(
    '|',
  );
/** A day of this century up to 2079, for which two digits of a year are enough. */
const dayOf = ({ below }: Draw): string => {
  const [year, month, day] = [2000 + below(80), 1 + below(12), 1 + below(28)];
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
};

/** A day as somebody somewhere writes it, the day or the month first. */
function dayWrittenAs(iso: string, order: 'day first' | 'month first', { pick }: Draw): string {
  const [year = '', month = '', day = ''] = iso.split('-');
  const name = MONTHS[Number(month) - 1] ?? '';
  const [d, m] = pick([
    [day, month],
    [String(Number(day)), String(Number(month))],
  ]);
  const y = pick([year, year.slice(2)]);
  const named = pick([name, name.slice(0, 3)]);
  const [one, two] = order === 'day first' ? [d, m] : [m, d];
  const mark = pick(['/', '-', '.']);
  return pick([
    iso,
    `${year}/${month}/${day}`,
    `${year}${month}${day}`,
    `${iso} 00:00:00`,
    `${iso}T00:00:00Z`,
    `${d}-${named}-${y}`,
    `${d} ${named} ${year}`,
    `${named} ${d}, ${year}`,
    `${one}${mark}${two}${mark}${y}`,
    `${one}${mark}${two}${mark}${year}`,
  ]);
}

describe('a day', () => {
  it('is the same however it is written, once it is known which of its numbers is the month', () => {
    const draw = seeded(86);
    const field = bookField('cash_flow', 'date');
    if (field === undefined) throw new Error('no such field');
    for (let i = 0; i < 3000; i += 1) {
      const day = dayOf(draw);
      const order = draw.pick(['day first', 'month first'] as const);
      const text = dayWrittenAs(day, order, draw);
      const { value } = readCell(field, cellOf(text), { ...PLAIN_STYLE, order }, CONTEXT);
      expect(value, `${text} for ${day}, ${order}`).toBe(day);
    }
  });
});

/* ---- Whole tables ---- */

interface Column {
  heading: string;
  field: string | null;
  cell: (row: number) => string | BookCell;
}

/** The columns of a schedule: the names and the figures always, and some of the others. */
function columnsOf(draw: Draw): Column[] {
  const { pick, below } = draw;
  const mark = pick(['point', 'comma'] as const);
  const order = pick(['day first', 'month first'] as const);
  const money = (): string | BookCell => {
    const amount = amountOf(draw).replace('-', '');
    return pick([D(amount).toFixed(), writtenAs(amount, mark, draw)]);
  };
  const always: Column[] = [
    {
      heading: pick(['Portfolio Company', 'Company', 'Investment']),
      field: 'company',
      cell: (row) => `Trial ${pick(['Cedar', 'Oak', 'Birch'])} ${String.fromCharCode(65 + row)}`,
    },
    { heading: pick(['Fair Value', 'FMV ($)', 'NAV']), field: 'value', cell: money },
  ];
  const others: Column[] = [
    { heading: pick(['Cost', 'Cost Basis ($)']), field: 'cost', cell: money },
    { heading: 'Realized Proceeds', field: 'distributions', cell: money },
    {
      heading: 'Vehicle',
      field: 'vehicle',
      cell: () => `Sample Beach Co-Invest ${pick(['I', 'II'])}`,
    },
    // A blank before the names can stand for the sector over it, so a gap is said to be one here.
    {
      heading: 'Sector',
      field: 'sector',
      cell: () => pick(['Software', 'Tech', 'Aerospace', 'n/a']),
    },
    { heading: 'As of', field: 'asOf', cell: () => dateCell('2026-09-30') },
    {
      heading: pick(['Investment Date', 'Date of Investment']),
      field: 'entryDate',
      cell: () => dayWrittenAs(dayOf(draw), order, draw),
    },
    {
      heading: 'Gross IRR',
      field: 'statedIrr',
      cell: () => pick([shareCell(`${below(40)}.${below(10)}%`), 'n/a', '']),
    },
    { heading: 'MOIC', field: 'statedMultiple', cell: () => `${below(4)}.${below(10)}x` },
    {
      heading: 'Comments',
      field: 'note',
      cell: () => pick(['', 'Check this', 'Closed in two parts']),
    },
    { heading: 'DPI', field: null, cell: () => `${below(3)}.${below(10)}` },
    { heading: 'Astrology', field: null, cell: () => pick(['Leo', '', 'Virgo']) },
  ];
  return [...always, ...others.filter(() => below(3) > 0)];
}

type Cells = readonly (readonly (string | BookCell)[])[];

/** What a reading says, with each place given by its row and the heading of its column. */
function told(reading: BookFileReading, headings: readonly string[], moved = 0): unknown {
  const placeOf = (cell: string | null | undefined): string | null => {
    const place = parseCellReference(cell ?? '');
    return place === null ? null : `${headings[place.column] ?? ''} ${place.row + 1 - moved}`;
  };
  const said = (findings: BookFileReading['findings']): string[] =>
    findings
      .map(({ code, severity, field, cell }) => [code, severity, field, placeOf(cell)].join(' '))
      .sort();
  const {
    use,
    kind,
    confidence,
    headerRow,
    scale,
    fixed,
    needs,
    skipped,
    totals,
    columns,
    findings,
  } = sheetOf(reading);
  return {
    sheet: { use, kind, confidence, headerRow: (headerRow ?? 0) - moved, scale },
    // Of two headings that name the currency the first is said, and any can come first.
    fixed: fixed.map((one) => ({ ...one, from: one.from.replace(/ in [A-Z]+\d+$/, '') })),
    columns: columns.map(({ heading, field }) => `${heading}: ${field ?? 'none'}`).sort(),
    needs: needs.map(({ field }) => field).sort(),
    skipped: skipped
      .filter(({ row }) => row > moved)
      .map((one) => ({ ...one, row: one.row - moved })),
    totals: totals.map((one) => ({ ...one, row: one.row - moved })),
    findings: said(findings),
    rows: reading.rows.map(({ row, values, cells, findings: own }) => ({
      row: row - moved,
      values: Object.fromEntries(Object.entries(values).sort(([a], [b]) => (a < b ? -1 : 1))),
      cells: Object.entries(cells)
        .map(([field, cell]) => `${field}: ${placeOf(cell) ?? ''}`)
        .sort(),
      findings: said(own),
    })),
  };
}

/** A table drawn at random, with a total under it now and then. */
function tableOf(draw: Draw): { columns: Column[]; lines: Cells } {
  const columns = columnsOf(draw);
  const count = 2 + draw.below(8);
  const lines = Array.from({ length: count }, (_, row) => columns.map(({ cell }) => cell(row)));
  return { columns, lines };
}

const headingsOf = (columns: readonly Column[]): string[] => columns.map(({ heading }) => heading);

describe('a table', () => {
  it(
    'reads the same with its columns in any order',
    () => {
      const draw = seeded(41);
      let read = 0;
      for (let i = 0; i < 150; i += 1) {
        const { columns, lines } = tableOf(draw);
        const order = draw.shuffled(columns.map((_, at) => at));
        const inOrder = <T>(cells: readonly T[]): T[] => order.map((at) => cells[at] as T);
        const headings = headingsOf(columns);
        const plain = readSheets(gridOf('Holdings', [headings, ...lines]));
        const other = readSheets(gridOf('Holdings', [headings, ...lines].map(inOrder)));
        expect(
          told(other, inOrder(headings)),
          `table ${i}: ${inOrder(headings).join(', ')}`,
        ).toEqual(told(plain, headings));
        read += plain.rows.length;
      }
      expect(read).toBeGreaterThan(500);
    },
    SLOW,
  );

  it(
    'reads the same under any title that says nothing of it',
    () => {
      const draw = seeded(7);
      const titles = [
        '',
        'Confidential',
        'For internal use only',
        'Portfolio report',
        'Prepared by the reporting team',
        'Schedule of investments',
      ];
      for (let i = 0; i < 150; i += 1) {
        const { columns, lines } = tableOf(draw);
        const headings = headingsOf(columns);
        const over = Array.from({ length: 1 + draw.below(4) }, () => [draw.pick(titles)]);
        const plain = readSheets(gridOf('Holdings', [headings, ...lines]));
        const under = readSheets(gridOf('Holdings', [...over, headings, ...lines]));
        const context = `table ${i} under ${over.map(([title]) => title).join(' / ')}`;
        expect(told(under, headings, over.length), context).toEqual(told(plain, headings));
        expect(
          sheetOf(under)
            .skipped.slice(0, over.length)
            .map(({ row }) => row),
          context,
        ).toEqual(over.map((_, at) => at + 1));
      }
    },
    SLOW,
  );
});
