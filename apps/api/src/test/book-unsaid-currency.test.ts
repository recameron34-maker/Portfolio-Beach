import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bookFile, bookReading } from '@pb/contracts';
import type { BookChoices, BookFile, BookReading, BookRow, BookSheet } from '@pb/contracts';
import { writePdf } from '@pb/pdf';
import { writeWorkbook } from '@pb/xlsx';
import { bookFileReader } from '../book/file-reader.js';
import { bookAs, problemsOf, rowsReader, takeAndApprove } from './book-kit.js';
import type { BookAs } from './book-kit.js';
import {
  ALDER,
  DOLLARS,
  DUNE_FUND,
  EUROS,
  FUNDS,
  HEATH,
  OAK,
  currencyBook,
  rates,
  recordsInAnotherCurrency,
} from './currency-book.js';
import { startHarness } from './harness.js';
import type { Harness } from './harness.js';

/*
 * Files as they are sent that do not say what their amounts are in, over a book in three
 * currencies (docs/08 section 19, rule 19.1; decision 0041, D26). What a row is about is in one
 * currency, so an amount nobody names one for is in it. The reader cannot know that, and says so:
 * what it takes instead, the currency of the book or that of the other rows, gives way to the record.
 */

let h: Harness;
let ops: BookAs;

beforeAll(async () => {
  h = await startHarness({
    emptyBook: true,
    // The rows of the test bed as they are given, and every other file as the portal reads it.
    bookReader: {
      read: (file) => (file.bytes[0] === 0x7b ? rowsReader : bookFileReader).read(file),
    },
  });
  ops = bookAs(h, 'ops.one');
  await takeAndApprove(ops, [...currencyBook, ...rates]);
}, 250_000);
afterAll(() => h.close());

type Grid = readonly (readonly string[])[];
type Sheets = Readonly<Record<string, Grid>>;
const workbook = (sheets: Sheets): Uint8Array =>
  writeWorkbook(Object.entries(sheets).map(([name, rows]) => ({ name, rows })));
const upload = (bytes: Uint8Array, fileName: string, choices?: BookChoices): object => ({
  fileName,
  contentBase64: Buffer.from(bytes).toString('base64'),
  ...(choices === undefined ? {} : { choices }),
});
const look = async (sheets: Sheets, choices?: BookChoices): Promise<BookReading> =>
  bookReading.parse(
    (await ops.post('readings', upload(workbook(sheets), 'Book.xlsx', choices)).expect(200)).body,
  );
const take = async (sheets: Sheets, fileName = 'Book.xlsx'): Promise<BookFile> =>
  bookFile.parse((await ops.post('files', upload(workbook(sheets), fileName)).expect(201)).body);

const HEADINGS = ['Company', 'Vehicle', 'As of', 'Value'] as const;
/** Values of September for the investments of the test bed, each cell as it is typed. */
const values = (...rows: readonly (readonly string[])[]): Sheets => ({
  Valuations: [HEADINGS, ...rows],
});
const alder = (value: string, ...more: string[]): string[] => [
  ALDER,
  EUROS,
  '2024-09-30',
  value,
  ...more,
];
const oak = (value: string, ...more: string[]): string[] => [
  OAK,
  DOLLARS,
  '2024-09-30',
  value,
  ...more,
];
const heath = (value: string, ...more: string[]): string[] => [
  HEATH,
  DOLLARS,
  '2024-09-30',
  value,
  ...more,
];

/** "EUR new", with what is said of the currency on the row. */
const told = ({ values: v, effect, findings }: BookRow): string[] => [
  `${v.currency ?? 'none'} ${effect}`,
  ...findings
    .filter(({ field, code }) => field === 'currency' || code.startsWith('currency'))
    .map(({ severity, message }) => `${severity}: ${message}`),
];
const saidOf = (sheet: BookSheet | undefined) => ({
  fixed: sheet?.fixed.filter(({ field }) => field === 'currency').map((f) => [f.value, f.from]),
  asks: sheet?.needs.filter(({ field }) => field === 'currency').map(({ reason }) => reason),
  says: sheet?.findings.filter(({ field }) => field === 'currency').map((f) => f.message),
});
const taken = (currency: string, of = 'investment'): string =>
  `note: No currency is given: ${currency} is used, the one of the ${of}.`;

describe('a file that names no currency at all', () => {
  it('is in the currency of what each row is about, and says so', async () => {
    const reading = await look(values(alder('13000000')));
    expect(reading.rows.map(told)).toEqual([['EUR new', taken('EUR')]]);
    expect(saidOf(reading.sheets[0])).toEqual({
      fixed: [['EUR', 'what its rows are about, because the file names none']],
      asks: [],
      says: [
        'The file names no currency, so its amounts are read as EUR, the currency of what they are about.',
      ],
    });
  });

  it('gives each row its own where they differ', async () => {
    const reading = await look(values(alder('13000000'), oak('6500000'), heath('5200000')));
    expect(reading.rows.map(told)).toEqual([
      ['EUR new', taken('EUR')],
      ['USD new'],
      ['GBP new', taken('GBP')],
    ]);
    // One can still be given for all of them, so the place for it is there, and empty.
    expect(saidOf(reading.sheets[0])).toEqual({
      fixed: [['', 'what each row is about, because the file names none']],
      asks: [],
      says: [
        'The file names no currency, so its amounts are read as EUR, GBP and USD, each in the currency of what it is about.',
      ],
    });
  });

  it('is, laid out as a page with a label on each row, too', async () => {
    const reading = await look({
      Summary: [
        [ALDER],
        ['Vehicle', EUROS],
        ['As of', '2024-09-30'],
        ['Fair value', '13000000'],
        ['Prepared by', 'Operations'],
      ],
    });
    // One line of a list of holdings: the investment is on record, and gets a value.
    expect(reading.rows.map(told)).toEqual([['EUR changed', taken('EUR')]]);
    expect(saidOf(reading.sheets[0]).says).toEqual([
      'The file names no currency, so its amounts are read as EUR, the currency of what they are about.',
    ]);
  });

  it('reads payments the same way, and a new investment in the currency of its vehicle', async () => {
    const reading = await look({
      'Cash flows': [
        ['Company', 'Vehicle', 'Date', 'Type', 'Amount'],
        [ALDER, EUROS, '2024-06-28', 'Distribution', '1000000'],
      ],
      Investments: [
        ['Company', 'Vehicle', 'Sponsor', 'Deal type', 'Entry date', 'As of', 'Cost', 'Value'],
        [
          'Trial Birch Works',
          EUROS,
          'Example Tide Partners',
          'Co-investment (equity)',
          '2022-03-31',
          '2024-09-30',
          '5000000',
          '6000000',
        ],
      ],
    });
    expect(problemsOf(reading.rows)).toEqual([]);
    expect(reading.rows.map(({ kind, values: v }) => [kind, v.currency])).toEqual([
      ['cash_flow', 'EUR'],
      ['holding', 'EUR'],
    ]);
  });

  it('is as it was over positions in the currency of the book', async () => {
    const reading = await look(values(oak('6500000')));
    expect(reading.rows.map(told)).toEqual([['USD new']]);
    expect(saidOf(reading.sheets[0])).toEqual({
      fixed: [['USD', 'the currency of the book, because the file names none']],
      asks: [],
      says: [
        'The file names no currency, so its amounts are read as USD, the currency of the book.',
      ],
    });
  });

  it('is in what the person says, for every row', async () => {
    const sheets = [{ sheet: 'Valuations', use: true, fixed: { currency: 'USD' } }];
    const reading = await look(values(alder('13000000'), oak('6500000')), { sheets });
    expect(reading.rows.map(({ effect }) => effect)).toEqual(['problem', 'new']);
    expect(problemsOf(reading.rows)[0]).toMatch(/This is in USD, and .* is kept in EUR\./);
  });
});

describe('a sheet that names no currency beside one that does', () => {
  const holdings = (tab: string, row: readonly string[]): Sheets => ({ [tab]: [HEADINGS, row] });

  it('is in the currency of what its rows are about, and says so', async () => {
    const reading = await look({
      ...holdings('Values Q2 (EUR)', [ALDER, EUROS, '2024-06-28', '12800000']),
      ...values(alder('13000000')),
    });
    expect(reading.rows.map(told)).toEqual([['EUR new'], ['EUR new', taken('EUR')]]);
    expect(saidOf(reading.sheets[1])).toEqual({
      fixed: [['EUR', 'what its rows are about, because the sheet names none']],
      asks: [],
      says: [
        'Nothing on this sheet names a currency, so its amounts are read as EUR, the currency of what they are about. The sheet "Values Q2 (EUR)" says EUR.',
      ],
    });
  });

  it('gives each row its own where they differ, also in the file as it is kept', async () => {
    const sheets = {
      ...holdings('Values Q2 (USD)', [OAK, DOLLARS, '2024-06-28', '6400000']),
      ...values(alder('13000000'), oak('6500000'), heath('5200000')),
    };
    const said = {
      fixed: [['', 'what each row is about, because the sheet names none']],
      asks: [],
      says: [
        'Nothing on this sheet names a currency, so its amounts are read as EUR, GBP and USD, each in the currency of what it is about. The sheet "Values Q2 (USD)" says USD.',
      ],
    };
    expect(saidOf((await look(sheets)).sheets[1])).toEqual(said);
    expect(saidOf((await take(sheets, 'Beside.xlsx')).sheets[1])).toEqual(said);
  });
});

describe('a sheet whose rows wait for something else', () => {
  const HEADS = ['Client', 'Vehicle', 'Commitment'] as const;

  it('says what they are all in once each is linked, though a day is missing', async () => {
    const reading = await look({
      'Client commitments': [
        HEADS,
        ['Sample Pension A', EUROS, '4000000'],
        ['Sample Pension B', DOLLARS, '3000000'],
      ],
    });
    expect(reading.rows.map(({ values: v, effect }) => [v.currency, effect])).toEqual([
      ['EUR', 'problem'],
      ['USD', 'problem'],
    ]);
    expect(saidOf(reading.sheets[0])).toEqual({
      fixed: [['', 'what each row is about, because the file names none']],
      asks: [],
      says: [
        'The file names no currency, so its amounts are read as EUR and USD, each in the currency of what it is about.',
      ],
    });
  });

  it('says nothing for a row about something nobody knows', async () => {
    const reading = await look(
      values(alder('13000000'), ['Trial Nobody Works', DOLLARS, '2024-09-30', '1000000']),
    );
    expect(reading.rows.map(({ effect }) => effect)).toEqual(['new', 'problem']);
    expect(saidOf(reading.sheets[0]).says).toEqual([
      'The file names no currency, so its amounts are read as EUR, the currency of what they are about.',
    ]);
  });
});

describe('a currency in the name of a tab', () => {
  const FIELDS = ['Company', 'Vehicle', 'Sponsor', 'Deal type', 'Entry date', 'As of', 'Value'];
  const opened = (company: string, vehicle: string): string[] => [
    company,
    vehicle,
    'Example Tide Partners',
    'Co-investment (equity)',
    '2022-03-31',
    '2024-09-30',
    '6000000',
  ];
  const HERON = opened('Trial Heron Works', 'Sample Shore Co-Invest I');
  const OSPREY = opened('Trial Osprey Works', 'Sample Shore Co-Invest II');

  it('is what the amounts of that tab are in, beside another tab in dollars', async () => {
    const reading = await look({
      'Holdings USD': [FIELDS, HERON],
      'Holdings EUR': [FIELDS, OSPREY],
    });
    expect(problemsOf(reading.rows)).toEqual([]);
    expect(reading.rows.map(({ values: v, effect }) => [v.company, v.currency, effect])).toEqual([
      ['Trial Heron Works', 'USD', 'new'],
      ['Trial Osprey Works', 'EUR', 'new'],
    ]);
    expect(reading.sheets.map((sheet) => saidOf(sheet).fixed)).toEqual([
      [['USD', 'the name of the sheet']],
      [['EUR', 'the name of the sheet']],
    ]);
  });

  it('is refused over an investment kept in another', async () => {
    const reading = await look({ 'Holdings USD': [HEADINGS, alder('13000000')] });
    expect(problemsOf(reading.rows)[0]).toMatch(/This is in USD, and .* is kept in EUR\./);
  });

  it('is asked about in front, unless the record says what the investments are in', async () => {
    const ofNew = await look({ 'EUR holdings': [FIELDS, OSPREY] });
    expect(saidOf(ofNew.sheets[0]).asks).toEqual([
      'The name of the sheet says EUR, and nothing here says what the amounts are in.',
    ]);
    const onRecord = await look({ 'EUR holdings': [HEADINGS, alder('13000000')] });
    expect(onRecord.rows.map(told)).toEqual([['EUR changed', taken('EUR')]]);
    expect(saidOf(onRecord.sheets[0]).asks).toEqual([]);
  });

  it('is what a new investment is in where its vehicle is kept in the same, and asked about where not', async () => {
    const heldBy = (vehicle: string) =>
      look({ 'EUR holdings': [FIELDS, opened('Trial Osprey Works', vehicle)] });
    const inEuros = await heldBy(EUROS);
    expect(inEuros.rows.map(told)).toEqual([['EUR new', taken('EUR', 'vehicle')]]);
    expect(saidOf(inEuros.sheets[0]).asks).toEqual([]);
    const inDollars = await heldBy(DOLLARS);
    expect(inDollars.rows.map(({ values: v, effect }) => [v.currency, effect])).toEqual([
      [null, 'problem'],
    ]);
    expect(saidOf(inDollars.sheets[0]).asks).toHaveLength(1);
  });

  it('is settled for each vehicle that another sheet gives the same currency for', async () => {
    const [inDollars, inEuros] = [
      'Sample Shore Co-Invest III USD',
      'Sample Shore Co-Invest III EUR',
    ];
    const holdings = {
      Holdings: [
        FIELDS,
        opened('Trial Heron Works', inDollars),
        opened('Trial Osprey Works', inEuros),
      ],
    };
    const alone = await look(holdings);
    expect(alone.rows.map(({ values: v }) => v.currency)).toEqual(['USD', null]);
    const together = await look({
      Vehicles: [
        ['Vehicle', 'Type', 'Currency'],
        [inDollars, 'Co-invest fund', 'USD'],
        [inEuros, 'Co-invest fund', 'EUR'],
      ],
      ...holdings,
    });
    expect(problemsOf(together.rows)).toEqual([]);
    expect(
      together.rows.flatMap(({ kind, values: v }) => (kind === 'holding' ? [v.currency] : [])),
    ).toEqual(['USD', 'EUR']);
  });
});

describe('every other sheet with amounts, where it names no currency', () => {
  it('is in that of the record each row is about', async () => {
    await takeAndApprove(ops, [
      {
        kind: 'deal',
        sheet: 'Deals',
        values: {
          name: 'Trial Alder Works II',
          sponsor: 'Example Tide Partners',
          receivedDate: '2024-05-31',
          targetCommitment: '4000000.00',
          currency: 'EUR',
        },
      },
    ]);
    const reading = await look({
      'Sponsor funds': [
        ['Name', 'Sponsor', 'Target size'],
        [DUNE_FUND, 'Example Dune Partners', '500000000'],
      ],
      'Company quarters': [
        ['Company', 'Vehicle', 'Quarter end', 'Revenue, last twelve months'],
        [ALDER, EUROS, '2024-09-30', '40000000'],
      ],
      'Fund holdings': [
        ['Sponsor fund', 'Company', 'As of', "Fund's cost", "Fund's value"],
        [DUNE_FUND, 'Placeholder Birch Foods', '2024-09-30', '6000000', '7000000'],
      ],
      'Client commitments': [
        ['Client', 'Vehicle', 'Commitment', 'Commitment date'],
        ['Placeholder Harbor Plan', EUROS, '5000000', '2024-09-30'],
      ],
      'Commitment plan': [
        ['Vehicle', 'Year', 'Planned commitments'],
        [EUROS, '2025', '15000000'],
      ],
      Securities: [
        ['Company', 'Vehicle', 'Class', 'Type', 'Terms from', 'Shares held', 'Cost'],
        [ALDER, EUROS, 'Series A', 'Preferred', '2021-03-15', '1000', '10000000'],
      ],
      Deals: [
        ['Deal name', 'Sponsor', 'Date received', 'Target commitment'],
        ['Trial Alder Works II', 'Example Tide Partners', '2024-05-31', '4500000'],
      ],
    });
    expect(problemsOf(reading.rows)).toEqual([]);
    const said = reading.rows.map((row) => [row.kind, ...told(row).slice(1), row.values.currency]);
    expect(said).toEqual([
      ['fund', taken('EUR', 'fund'), 'EUR'],
      ['quarter', taken('EUR'), 'EUR'],
      ['fund_holding', taken('EUR', 'fund'), 'EUR'],
      ['client_commitment', taken('EUR', 'vehicle'), 'EUR'],
      ['commitment_plan', taken('EUR', 'vehicle'), 'EUR'],
      ['security', taken('EUR'), 'EUR'],
      ['deal', taken('EUR', 'deal'), 'EUR'],
    ]);
    // What a record is in never changes because a row about it is silent.
    expect(reading.rows.flatMap(({ changes }) => changes.map(({ field }) => field))).not.toContain(
      'currency',
    );
  });

  it('is asked about for a company whose investments are in two', async () => {
    const investment = (vehicle: string): string[] => [
      'Trial Maple Works',
      vehicle,
      'Example Tide Partners',
      'Co-investment (equity)',
      '2022-03-31',
    ];
    const reading = await look({
      Investments: [
        ['Company', 'Vehicle', 'Sponsor', 'Deal type', 'Entry date'],
        investment(EUROS),
        investment(DOLLARS),
      ],
      'Company quarters': [
        ['Company', 'Quarter end', 'Revenue, last twelve months'],
        ['Trial Maple Works', '2024-09-30', '40000000'],
      ],
    });
    expect(problemsOf(reading.rows)).toEqual([
      'Company quarters 2: Give the currency of these figures. The investments in the company are in EUR and USD, and nothing says which one it reports in.',
    ]);
  });
});

describe('a total over rows that name no currency', () => {
  const total = (value: string): string[] => ['Total', '', '', value];

  it('leaves them in that of the investment they are all of', async () => {
    const june = [ALDER, EUROS, '2024-06-30', '12500000'];
    const reading = await look(values(june, alder('13000000'), total('25500000')));
    expect(reading.rows.map(told)).toEqual([
      ['EUR new', taken('EUR')],
      ['EUR new', taken('EUR')],
    ]);
    expect(reading.sheets[0]?.totals).toMatchObject([{ agrees: true }]);
  });

  it('is in one currency, so what it adds up is not in those of two investments', async () => {
    const reading = await look(values(alder('13000000'), oak('6500000'), total('19500000')));
    expect(reading.rows.map(({ values: v, effect }) => [v.currency, effect])).toEqual([
      ['USD', 'problem'],
      ['USD', 'new'],
    ]);
    expect(problemsOf(reading.rows)[0]).toMatch(/This is in USD, and .* is kept in EUR\./);
    expect(saidOf(reading.sheets[0])).toEqual({
      fixed: [['USD', 'the currency of the book, because the file names none']],
      asks: [],
      says: [
        'The file names no currency, so its amounts are read as USD, the currency of the book.',
      ],
    });
  });

  it('says nothing where the rows do not add up to it', async () => {
    const reading = await look(values(alder('13000000'), oak('6500000'), total('99000000')));
    expect(reading.rows.map(({ values: v }) => v.currency)).toEqual(['EUR', 'USD']);
  });

  it('says what they are in where it names a currency, whatever they are about', async () => {
    const euros = await look(values(alder('13000000'), total('\u20ac13,000,000')));
    expect(euros.rows.map(told)).toEqual([['EUR new']]);
    const dollars = await look(values(alder('13000000'), total('$13,000,000')));
    expect(dollars.rows.map(({ values: v, effect }) => [v.currency, effect])).toEqual([
      ['USD', 'problem'],
    ]);
    expect(problemsOf(dollars.rows)[0]).toMatch(/This is in USD, and .* is kept in EUR\./);
  });

  it('is the same beside a column for each vehicle, on a row or at the foot', async () => {
    const byVehicle = (...rows: readonly (readonly string[])[]): Sheets => ({
      'Client commitments': [['Client', EUROS, DOLLARS, 'Total'], ...rows],
    });
    const day = { commitmentDate: '2024-03-28' };
    const held = async (sheets: Sheets): Promise<string[]> => {
      const choices = { sheets: [{ sheet: 'Client commitments', use: true, fixed: day }] };
      const { rows } = await look(sheets, choices);
      return rows.map(({ values: v, effect }) => `${v.vehicle} ${v.currency} ${effect}`);
    };
    const client = 'Demo Harbor Endowment';
    const other = 'Mock Ridge Foundation';
    // Ten million euros and twenty million dollars are not thirty of anything.
    const added = await held(byVehicle([client, '10000000', '20000000', '30000000']));
    expect(added).toEqual([`${EUROS} USD problem`, `${DOLLARS} USD new`]);
    const foot = [
      [client, '10000000', '', '10000000'],
      [other, '', '20000000', '20000000'],
      ['Total', '10000000', '20000000', '30000000'],
    ];
    expect(await held(byVehicle(...foot))).toEqual([`${EUROS} USD problem`, `${DOLLARS} USD new`]);
    // At 1.08 dollars for a euro the total is of dollars, and each amount is in its own currency.
    const converted = await held(byVehicle([client, '10000000', '20000000', '30800000']));
    expect(converted).toEqual([`${EUROS} EUR new`, `${DOLLARS} USD new`]);
  });

  it('counts the rows that were taken in before', async () => {
    const company = 'Trial Elm Works';
    const march = values(
      [company, EUROS, '2025-03-31', '13000000'],
      [OAK, DOLLARS, '2025-03-31', '6500000'],
      total('19500000'),
    );
    const staged = await take(march, 'March.xlsx');
    // Nobody has the first investment yet, so nothing says what it is in.
    expect(staged.rows.map(({ effect }) => effect)).toEqual(['problem', 'new']);
    await ops.command(staged.id, { command: 'approve' });
    await takeAndApprove(ops, [
      {
        kind: 'holding',
        sheet: 'Investments',
        values: {
          company,
          vehicle: EUROS,
          sponsor: 'Example Tide Partners',
          dealType: 'deal_type.co_invest_equity',
          entryDate: '2022-03-31',
        },
      },
    ]);
    const again = await take(march, 'March.xlsx');
    expect(again).toMatchObject({ id: staged.id, duplicate: true });
    expect(again.rows.map(({ values: v, status }) => [v.currency, status])).toEqual([
      ['USD', 'flagged'],
      ['USD', 'promoted'],
    ]);
    expect(problemsOf(again.rows)[0]).toMatch(/This is in USD, and .* is kept in EUR\./);
  });
});

const WITH_COLUMN = [...HEADINGS, 'Currency'];
const column = (...rows: readonly (readonly string[])[]): Sheets => ({
  Valuations: [WITH_COLUMN, ...rows],
});

describe('a column of currencies beside amounts that a total adds up', () => {
  it('goes on record as the person says it is, and not before', async () => {
    const list = column(alder('13000000', 'EUR'), oak('6500000', 'USD'), [
      'Total',
      '',
      '',
      '19500000',
      '',
    ]);
    const open = await look(list);
    expect(open.rows.map(({ values: v, effect }) => [v.currency, effect])).toEqual([
      [null, 'problem'],
      ['USD', 'new'],
    ]);
    expect(open.sheets[0]?.needs.map(({ field }) => field)).toEqual(['amountsIn']);
    const answered = async (amountsIn: string): Promise<BookReading> =>
      look(list, { sheets: [{ sheet: 'Valuations', use: true, fixed: { amountsIn } }] });
    const each = await answered('each');
    expect(each.rows.map(told)).toEqual([['EUR new'], ['USD new']]);
    expect(each.sheets[0]?.needs).toEqual([]);
    // In dollars it is no amount of a position that is kept in euros, so it is held for that.
    const one = await answered('one');
    expect(one.rows.map(({ values: v, effect }) => [v.currency, effect])).toEqual([
      ['USD', 'problem'],
      ['USD', 'new'],
    ]);
    expect(problemsOf(one.rows)[0]).toMatch(/This is in USD, and .* is kept in EUR\./);
  });
});

describe('a row that is silent among others that are not', () => {
  it('is in its own currency under a column that names one other', async () => {
    const reading = await look(column(alder('13000000', ''), oak('6500000', 'USD')));
    expect(reading.rows.map(told)).toEqual([['EUR new', taken('EUR')], ['USD new']]);
  });

  it('is in its own currency under a column that names several', async () => {
    const reading = await look(
      column(alder('13000000', ''), oak('6500000', 'USD'), heath('5200000', 'GBP')),
    );
    expect(reading.rows.map(told)).toEqual([['EUR new', taken('EUR')], ['USD new'], ['GBP new']]);
    expect(saidOf(reading.sheets[0]).asks).toEqual([]);
  });

  it('is in the currency of the others where one amount carries a sign for all of them', async () => {
    const reading = await look(values(alder('€13,000,000'), oak('6,500,000')));
    expect(reading.rows.map(({ values: v, effect }) => [v.currency, effect])).toEqual([
      ['EUR', 'new'],
      ['EUR', 'problem'],
    ]);
    expect(saidOf(reading.sheets[0]).says).toEqual([
      'Only some of the amounts say what currency they are in, and those say EUR. The others are read as the same.',
    ]);
  });

  it('is in its own currency under a title that speaks of the local one', async () => {
    const reading = await look({
      Valuations: [['Amounts in local currency'], [], HEADINGS, alder('13000000'), oak('6500000')],
    });
    expect(problemsOf(reading.rows)).toEqual([]);
    expect(reading.rows.map(told)).toEqual([
      ['EUR new', taken('EUR')],
      ['USD new', taken('USD')],
    ]);
    expect(saidOf(reading.sheets[0]).asks).toEqual([]);
  });

  it('is still asked about when nothing on record says it', async () => {
    const investment = (company: string, currency: string): string[] => [
      company,
      DOLLARS,
      'Example Tide Partners',
      'Co-investment (equity)',
      '2022-03-31',
      '2024-09-30',
      '5000000',
      currency,
    ];
    const reading = await look({
      Investments: [
        ['Company', 'Vehicle', 'Sponsor', 'Deal type', 'Entry date', 'As of', 'Cost', 'Currency'],
        investment('Trial Birch Works', ''),
        investment('Trial Cedar Works', 'EUR'),
        investment('Trial Fern Works', 'GBP'),
      ],
    });
    expect(reading.rows.map(({ effect }) => effect)).toEqual(['problem', 'new', 'new']);
    expect(problemsOf(reading.rows)).toEqual([
      'Investments 2: Cell H2 names no currency, and the sheet has EUR and GBP. Write it in the file, and add the file again.',
    ]);
  });

  it('stays asked about when two places say two things', async () => {
    const reading = await look(column(alder('€13,000,000', 'USD')));
    expect(problemsOf(reading.rows)).toEqual([
      'Valuations 2: Cell E2 says USD and cell D2 says EUR. Say which it is.',
    ]);
    expect(reading.rows.flatMap(told)).not.toContain(taken('EUR'));
    expect(saidOf(reading.sheets[0]).asks).toHaveLength(1);
  });
});

describe('a book of its own whose investments alone say their currency', () => {
  it('reads their payments and their values in it', async () => {
    const reading = await look({
      Vehicles: [
        ['Vehicle', 'Type'],
        ['Sample Heron Co-Invest', 'Co-invest fund'],
      ],
      Investments: [
        ['Company', 'Vehicle', 'Sponsor', 'Deal type', 'Entry date', 'Currency'],
        [
          'Trial Larch Works',
          'Sample Heron Co-Invest',
          'Example Tide Partners',
          'Co-investment (equity)',
          '2022-03-31',
          'EUR',
        ],
      ],
      'Cash flows': [
        ['Company', 'Vehicle', 'Date', 'Type', 'Amount'],
        ['Trial Larch Works', 'Sample Heron Co-Invest', '2022-03-31', 'Contribution', '5000000'],
      ],
      Valuations: [
        HEADINGS,
        ['Trial Larch Works', 'Sample Heron Co-Invest', '2024-09-30', '6000000'],
      ],
    });
    expect(problemsOf(reading.rows)).toEqual([]);
    expect(reading.rows.map(({ kind, values: v }) => [kind, v.currency ?? null])).toEqual([
      ['vehicle', null],
      ['holding', 'EUR'],
      ['cash_flow', 'EUR'],
      ['mark', 'EUR'],
    ]);
  });
});

describe('a paper that names no currency', () => {
  const paper = (sign: string): Uint8Array =>
    writePdf({
      pages: [
        {
          items: [
            [DUNE_FUND],
            ['Capital Account Statement'],
            ['As of September 30, 2024'],
            [`Investor: ${FUNDS}`],
            ['Beginning balance', `${sign}12,000,000`],
            ['Net gain', '400,000'],
            ['Ending balance', `${sign}12,400,000`],
          ].flatMap((columns, line) =>
            columns.map((text, at) => ({
              kind: 'text' as const,
              text,
              x: 72 + at * 300,
              y: 720 - line * 18,
              size: 10,
              font: 'Helvetica' as const,
            })),
          ),
        },
      ],
    });
  const read = async (sign: string): Promise<BookReading> =>
    bookReading.parse((await ops.post('readings', upload(paper(sign), 'Q3.pdf')).expect(200)).body);

  it('is in that of the commitment it is about', async () => {
    const reading = await read('');
    expect(reading.rows.map(told)).toEqual([['EUR new', taken('EUR', 'commitment')]]);
    expect(saidOf(reading.sheets[0])).toEqual({
      fixed: [['EUR', 'what it is about, because the paper names none']],
      asks: [],
      says: [
        'The paper does not name its currency. Its amounts are taken in EUR, the currency of what they are about.',
      ],
    });
  });

  it('is asked about when it names another one', async () => {
    expect(problemsOf((await read('$')).rows)[0]).toMatch(
      /This is in USD, and .* is kept in EUR\./,
    );
  });
});

describe('a file of values that names no currency, taken in', () => {
  const SHEETS = values(alder('13000000'), oak('6500000'), heath('5200000'));

  it('keeps each value in the currency of its investment', async () => {
    const staged = await take(SHEETS, 'September.xlsx');
    expect(staged.rows.map(told)).toEqual([
      ['EUR new', taken('EUR')],
      ['USD new'],
      ['GBP new', taken('GBP')],
    ]);
    // The file says it again to whoever opens it later.
    const words = saidOf((await look(SHEETS)).sheets[0]);
    expect(saidOf((await ops.file(staged.id)).sheets[0])).toEqual(words);
    const approved = await ops.command(staged.id, { command: 'approve' });
    expect(approved.rows.map(({ status }) => status)).toEqual(['promoted', 'promoted', 'promoted']);
    expect(
      await h.runtime.db.query(
        `select i.investment_number as number, v.currency, v.fair_value::text as value
           from mon.valuation v join core.investment i on i.id = v.investment_id
          where v.period_end = '2024-09-30' order by i.investment_number`,
      ),
    ).toEqual([
      { number: 'FX-001', currency: 'EUR', value: '13000000.00' },
      { number: 'FX-002', currency: 'USD', value: '6500000.00' },
      { number: 'FX-003', currency: 'GBP', value: '5200000.00' },
    ]);
    expect(await recordsInAnotherCurrency(h)).toEqual([]);
  });

  it('is settled when it was added before the book could tell, and is added again', async () => {
    const december = values([ALDER, EUROS, '2024-12-31', '13500000']);
    const staged = await take(december, 'December.xlsx');
    // As the version before kept it: the currency of the book said by the row, and so a problem.
    await h.runtime.db.query(
      `update stg.intake_row
          set status = 'flagged',
              validation = '[{"code":"currency","severity":"error","message":"This is in USD.","field":"currency","cell":null}]',
              payload = jsonb_set(jsonb_set(jsonb_set(payload - 'unsaid', '{given}',
                          (payload -> 'given') || '["currency"]'), '{values,currency}', '"USD"'),
                          '{effect}', '"problem"')
        where intake_file_id = $1`,
      [staged.id],
    );
    expect((await ops.file(staged.id)).rows.map(({ effect }) => effect)).toEqual(['problem']);
    const again = await take(december, 'December.xlsx');
    expect(again).toMatchObject({ id: staged.id, duplicate: true });
    expect(again.rows.map(told)).toEqual([['EUR new', taken('EUR')]]);
  });
});
