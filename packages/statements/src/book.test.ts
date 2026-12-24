import { describe, expect, it } from 'vitest';
import type { BookChoices, BookSheetChoice } from '@pb/contracts';
import type { BookFileReading, BookLists } from '@pb/validation';
import { NAME_AT_HEAD, readBookPaper } from './book.js';
import { paperOfPdf } from './paper.js';
import { NOTICES } from './test/notices.js';
import { left, page, pdfOf, right } from './test/papers.js';
import type { PaperPage } from './test/papers.js';
import { PAY_TO } from './test/pay-to.js';
import { REPORTS } from './test/reports.js';
import { STATEMENTS } from './test/statements.js';

/*
 * A paper as the book takes it in (decision 0041, D10): the same sheets and rows a workbook
 * gives, so a statement is linked, compared, approved and written in the one way there is.
 */

const LISTS: BookLists = new Map([
  [
    'notice_type',
    [
      { code: 'notice_type.capital_call', label: 'Capital call' },
      { code: 'notice_type.distribution', label: 'Distribution' },
    ],
  ],
]);
const NAME = 'Example Fund III Q2';

const read = async (
  pages: readonly PaperPage[],
  sheet?: Partial<BookSheetChoice>,
  bookCurrency = 'USD',
): Promise<BookFileReading> => {
  const choices: BookChoices =
    sheet === undefined ? {} : { sheets: [{ sheet: NAME, use: true, ...sheet }] };
  const paper = paperOfPdf(await pdfOf(...pages));
  return readBookPaper({ fileName: `${NAME}.pdf`, paper, choices, lists: LISTS, bookCurrency });
};

/** Each row on lines: its number and kind, then every value with where it stands. */
const rowsOf = ({ rows }: BookFileReading): string[] =>
  rows.flatMap(({ row, kind, values, cells }) => [
    `${String(row)} ${kind}`,
    ...Object.entries(values).map(
      ([key, value]) =>
        `${key} ${String(value)}${cells[key] === undefined ? '' : ` (${cells[key]})`}`,
    ),
  ]);
const said = (findings: BookFileReading['findings']): string[] =>
  findings.map(
    ({ severity, cell, message }) => `${severity}${cell === null ? '' : ` ${cell}`}: ${message}`,
  );
const saidOfRows = ({ rows }: BookFileReading): string[] =>
  rows.flatMap(({ findings }) => said(findings));
const warned = ({ findings, sheets, rows }: BookFileReading): string[] =>
  [findings, ...[...sheets, ...rows].map((one) => one.findings)]
    .flat()
    .filter(({ severity }) => severity !== 'note')
    .map(({ severity, message }) => `${severity}: ${message}`);
/** The letter a figure goes by in what a person says of the paper. */
const letterOf = (reading: BookFileReading, heading: string): string => {
  const column = reading.sheets[0]?.columns.find((one) => one.heading === heading);
  if (column === undefined) throw new Error(`no ${heading}`);
  return column.letter;
};

const AT_THE_HEAD = 'It stands at the head of the paper, and nothing says whose name it is.';

describe('a capital account statement', () => {
  it('is one row, each figure with the page it stands on', async () => {
    const reading = await read(STATEMENTS.oneColumn());
    expect(rowsOf(reading)).toEqual([
      '1 statement',
      'fund Example Growth Partners III, L.P. (page 1)',
      'vehicle Sample Beach Co-Invest I, L.P. (page 1)',
      'asOf 2026-06-30 (page 1)',
      'periodStart 2026-04-01 (page 1)',
      'currency USD',
      'opening 18250000.00 (page 1)',
      'contributionsInPeriod 1750000.00 (page 1)',
      'distributionsInPeriod 800000.00 (page 1)',
      'feesInPeriod 87500.00 (page 1)',
      'gainInPeriod 937500.00 (page 1)',
      'value 20050000.00 (page 1)',
      'committed 25000000.00 (page 1)',
      'paidIn 19500000.00 (page 1)',
      'distributions 4300000.00 (page 1)',
      'unfunded 5500000.00 (page 1)',
    ]);
    expect(warned(reading)).toEqual([]);
    expect(reading.sheets).toMatchObject([
      {
        name: NAME,
        use: true,
        kind: 'statement',
        confidence: 'sure',
        headerRow: null,
        scale: '1',
        fixed: [{ field: 'currency', value: 'USD', from: 'the paper' }],
        needs: [],
        rowCount: 1,
      },
    ]);
  });

  it('shows what each figure was read from, in the words of the paper', async () => {
    const [sheet] = (await read(STATEMENTS.oneColumn())).sheets;
    expect(sheet?.columns.map(({ letter, heading, field }) => [letter, heading, field])).toEqual([
      ['B', 'Sponsor fund', 'fund'],
      ['C', 'Vehicle', 'vehicle'],
      ['F', 'Period end', 'asOf'],
      ['Q', 'Period start', 'periodStart'],
      ['K', 'Beginning capital balance', 'opening'],
      ['L', 'Contributions in the period', 'contributionsInPeriod'],
      ['M', 'Distributions in the period', 'distributionsInPeriod'],
      ['S', 'Management fees in the period', 'feesInPeriod'],
      ['T', 'Partnership expenses in the period', 'feesInPeriod'],
      ['V', 'Realized gain or loss in the period', 'gainInPeriod'],
      ['W', 'Unrealized gain or loss in the period', 'gainInPeriod'],
      ['O', 'Ending capital balance', 'value'],
      ['G', 'Total commitment', 'committed'],
      ['H', 'Contributions to date', 'paidIn'],
      ['I', 'Distributions to date', 'distributions'],
      ['J', 'Unfunded commitment', 'unfunded'],
    ]);
    expect(sheet?.columns.find(({ field }) => field === 'value')).toEqual({
      letter: 'O',
      heading: 'Ending capital balance',
      field: 'value',
      scale: '1',
      samples: ['Ending capital account balance, June 30, 2026 $20,050,000'],
      page: 1,
      place: { left: 484.4, right: 540, up: 544, size: 10 },
    });
  });

  it('gives each value of the row the words it was read from', async () => {
    const [row] = (await read(STATEMENTS.oneColumn())).rows;
    expect(row?.words).toMatchObject({
      value: 'Ending capital account balance, June 30, 2026 $20,050,000',
      asOf: expect.stringContaining('June 30, 2026') as unknown,
    });
    // What no words of the paper say has none: the currency is said of the paper as a whole.
    expect(Object.keys(row?.words ?? {}).toSorted()).toEqual(
      Object.keys(row?.cells ?? {}).toSorted(),
    );
    const said = (await read(STATEMENTS.oneColumn(), { fixed: { committed: '26000000' } })).rows[0];
    expect(said?.values.committed).toBe('26000000.00');
    expect(said?.words).not.toHaveProperty('committed');
  });

  it('says what adds up, and what it added up itself', async () => {
    const reading = await read(STATEMENTS.oneColumn());
    expect(saidOfRows(reading)).toEqual([
      'note: Opening to closing balance: 18,250,000 at the start + 1,750,000 contributed - 800,000 distributed + 850,000 of gains, income and costs = 20,050,000, as the paper says.',
      'note: Commitment less contributions: 25,000,000 committed - 19,500,000 paid in = 5,500,000, as the unfunded commitment says.',
      'note: Management fees in the period and partnership expenses in the period are added up as the fees and expenses in the period.',
      'note: Realized gain or loss in the period and unrealized gain or loss in the period are added up as the net gain or loss in the period.',
    ]);
  });

  /** A statement that opens at 1,000,000 and closes where it says, with the lines between. */
  const ofLines = (
    closing: string,
    ...lines: readonly (readonly [string, string])[]
  ): PaperPage[] => [
    page((p) => {
      p.text('Example Delta Fund II, L.P.', { size: 13, leading: 18 });
      p.text('Capital Account Statement', { size: 11, leading: 16 });
      p.text('Investor: Sample Beach Co-Invest I, L.P.');
      p.text('For the quarter ended June 30, 2026');
      p.text('Amounts in USD', { leading: 24 });
      p.row('Beginning balance', '1,000,000');
      for (const [label, amount] of lines) p.row(label, amount);
      p.row('Ending balance', closing);
    }),
  ];
  const ofPeriod = (reading: BookFileReading): string[] =>
    rowsOf(reading).filter((one) => /^(?:gain|fees)InPeriod/.test(one));
  const saidOfGain = (reading: BookFileReading): string[] =>
    saidOfRows(reading).filter((one) => /gain or loss|fees and expenses|Fees/.test(one));

  it('takes carried interest off the gain it adds up', async () => {
    const reading = await read(
      ofLines(
        '1,160,000',
        ['Contributions', '100,000'],
        ['Distributions', '-'],
        ['Management fees', '(10,000)'],
        ['Realized gain', '50,000'],
        ['Unrealized gain', '40,000'],
        ['Carried interest', '(20,000)'],
      ),
    );
    expect(ofPeriod(reading)).toEqual([
      'feesInPeriod 10000.00 (page 1)',
      'gainInPeriod 70000.00 (page 1)',
    ]);
    expect(saidOfGain(reading)).toEqual([
      'note: Realized gain or loss in the period, unrealized gain or loss in the period and carried interest in the period (taken off) are added up as the net gain or loss in the period.',
    ]);
    expect(warned(reading)).toEqual([]);
  });

  it('adds up a gain whose income is given after the fees, and leaves the fees', async () => {
    const reading = await read(
      ofLines(
        '1,075,000',
        ['Management fees', '(10,000)'],
        ['Partnership expenses', '(5,000)'],
        ['Net investment loss', '(15,000)'],
        ['Net realized gain', '30,000'],
        ['Net unrealized gain', '60,000'],
      ),
    );
    expect(ofPeriod(reading)).toEqual(['gainInPeriod 75000.00 (page 1)']);
    expect(saidOfGain(reading)).toEqual([
      'note: Investment income in the period, realized gain or loss in the period and unrealized gain or loss in the period are added up as the net gain or loss in the period.',
      'note: Fees and expenses in the period is left out. The paper gives fees and expenses on lines of their own and no total.',
    ]);
  });

  it('answers a gain that is before the fees beside it by the fees themselves', async () => {
    const reading = await read(
      ofLines(
        '1,085,000',
        ['Net gain', '100,000'],
        ['Management fees', '(10,000)'],
        ['Partnership expenses', '(5,000)'],
      ),
    );
    expect(ofPeriod(reading)).toEqual([
      'feesInPeriod 15000.00 (page 1)',
      'gainInPeriod 100000.00 (page 1)',
    ]);
    expect(warned(reading)).toEqual([]);
  });

  it('adds nothing up where the account does not close with just these lines', async () => {
    const parts = [
      ['Management fees', '(10,000)'],
      ['Realized gain', '50,000'],
      ['Unrealized gain', '40,000'],
    ] as const;
    expect(ofPeriod(await read(ofLines('1,080,000', ...parts)))).toEqual([
      'feesInPeriod 10000.00 (page 1)',
      'gainInPeriod 90000.00 (page 1)',
    ]);
    const off = await read(ofLines('1,080,001', ...parts));
    expect(ofPeriod(off)).toEqual([]);
    expect(saidOfGain(off)).toContain(
      'note: Net gain or loss is left out. The paper gives the gain in parts and no total: Management fees -10,000, Realized gain 50,000 and Unrealized gain 40,000, together 80,000.',
    );
    // One of the lines it closes with is of two sorts of gain at once, and has no field here.
    const both = await read(
      ofLines('1,130,000', ...parts, ['Net appreciation on investments', '50,000']),
    );
    expect(ofPeriod(both)).toEqual([]);
  });

  it('puts the name it was read by in the row, with what is not certain of it', async () => {
    const reading = await read(STATEMENTS.yearSoFar());
    expect(rowsOf(reading)[1]).toBe('fund Example Summit Fund VII, L.P. (page 1)');
    expect(saidOfRows(reading)[0]).toBe(`warning page 1: Sponsor fund: ${AT_THE_HEAD}`);
  });

  it('is in its own currency, and in the one of the book when it names none', async () => {
    expect(rowsOf(await read(STATEMENTS.inEuros()))).toContain('currency EUR');
    const pages = [
      page((p) => {
        p.text('Example Delta Fund II, L.P.', { size: 13, leading: 18 });
        p.text('Capital Account Statement', { size: 11, leading: 16 });
        p.text('As of June 30, 2026', { leading: 24 });
        p.row('Beginning balance', '1,000,000');
        p.row('Net gain', '75,000');
        p.row('Ending balance', '1,075,000');
      }),
    ];
    const reading = await read(pages, undefined, 'CAD');
    expect(rowsOf(reading)).toContain('currency CAD');
    expect(rowsOf(reading)).toContain('value 1075000.00 (page 1)');
    expect(reading.sheets[0]?.fixed).toEqual([
      {
        field: 'currency',
        value: 'CAD',
        from: 'the currency of the book, because the paper names none',
      },
    ]);
    expect(warned(reading)).toEqual([
      'warning: The paper does not name its currency. Its amounts are taken in CAD, the currency of the book.',
      `warning: Sponsor fund: ${AT_THE_HEAD}`,
    ]);
    const told = await read(pages, { fixed: { currency: 'gbp' } });
    expect(rowsOf(told)).toContain('currency GBP');
    expect(warned(told)).toEqual([`warning: Sponsor fund: ${AT_THE_HEAD}`]);
  });

  it('says that its closing balance was not found', async () => {
    const pages = [
      page((p) => {
        p.text('Example Growth Partners III, L.P.');
        p.text('Capital Account Statement');
        p.text('Quarter ended June 30, 2026');
        p.text('Investor: Sample Beach Co-Invest I, L.P.');
        p.text('Amounts in USD', { leading: 24 });
        p.row('Opening balance', '18,400,000');
        p.row('Contributions', '1,250,000');
        p.row('Net gain', '500,000');
      }),
    ];
    expect(warned(await read(pages))).toEqual([
      'warning: Ending capital balance was not found on the paper.',
    ]);
  });

  it('is two papers when one file has two accounts', async () => {
    const reading = await read(STATEMENTS.twoInOneFile());
    expect(
      reading.sheets.map(({ name, kind, rowCount }) => `${name}: ${String(kind)} ${rowCount}`),
    ).toEqual([`${NAME}, page 1: statement 1`, `${NAME}, page 2: statement 1`]);
    expect(rowsOf(reading).filter((one) => /^(?:vehicle|value)/.test(one))).toEqual([
      'vehicle Sample Beach Co-Invest I, L.P. (page 1)',
      'value 2140000.00 (page 1)',
      'vehicle Sample Beach Co-Invest II, L.P. (page 2)',
      'value 3210000.00 (page 2)',
    ]);
    expect(reading.rows.map(({ sheet }) => sheet)).toEqual([`${NAME}, page 1`, `${NAME}, page 2`]);
  });

  it('says in one sentence why nothing was read from the accounts of a whole vehicle', async () => {
    const reading = await read(STATEMENTS.wholeVehicle());
    expect(warned(reading)).toContain(
      'warning: Beginning capital balance, contributions in the period, distributions in the period, net gain or loss and ending capital balance are left out. The balances are those of the whole vehicle, and the paper gives neither our share nor our own account.',
    );
    expect(reading.sheets[0]?.needs).toEqual([
      {
        field: 'value',
        label: 'Closing balance',
        reason:
          'The balances are those of the whole vehicle, and the paper gives neither our share nor our own account.',
      },
    ]);
  });
});

describe('figures that are not certain', () => {
  const DOUBTS =
    'Beginning capital balance, contributions in the period, distributions in the period, net gain or loss and ending capital balance: The lines between the two balances do not add up. Unfunded commitment: The commitment less the contributions is another figure.';
  const ALL =
    'beginning capital balance, contributions in the period, distributions in the period, net gain or loss, ending capital balance and unfunded commitment';

  it('are shown, and hold the row until a person says what to do with them', async () => {
    const reading = await read(STATEMENTS.doesNotAddUp());
    expect(reading.sheets[0]?.needs).toEqual([
      { field: 'asPrinted', label: 'Figures to check on the paper', reason: DOUBTS },
    ]);
    expect(rowsOf(reading)).toContain('value 1190000.00 (page 1)');
    expect(warned(reading)).toEqual([
      `warning: Sponsor fund: ${AT_THE_HEAD}`,
      `error: ${DOUBTS}`,
      'warning: Opening to closing balance: 1,000,000 at the start + 200,000 contributed - 50,000 distributed + 30,000 of net gain = 1,180,000, and the paper says 1,190,000: 10,000 apart.',
      'warning: Commitment less contributions: 2,000,000 committed - 1,300,000 paid in = 700,000, and the paper says 650,000 is unfunded: 50,000 apart. Fees paid outside the commitment, or distributions that may be called again, can explain it.',
    ]);
  });

  it('are taken as printed at the word of a person', async () => {
    const reading = await read(STATEMENTS.doesNotAddUp(), { fixed: { asPrinted: 'yes' } });
    expect(rowsOf(reading)).toContain('value 1190000.00 (page 1)');
    expect(reading.sheets[0]?.needs).toEqual([]);
    expect(warned(reading)[1]).toBe(`warning: Taken as printed at your word: ${ALL}.`);
    expect(warned(reading).some((one) => one.startsWith('error'))).toBe(false);
  });

  it('are left out at the word of a person', async () => {
    const reading = await read(STATEMENTS.doesNotAddUp(), { fixed: { asPrinted: 'no' } });
    expect(rowsOf(reading)).toEqual([
      '1 statement',
      'fund Example Ridge Partners I, L.P. (page 1)',
      'asOf 2026-06-30 (page 1)',
      'currency USD',
      'committed 2000000.00 (page 1)',
      'paidIn 1300000.00 (page 1)',
    ]);
    expect(reading.sheets[0]?.needs).toEqual([]);
    expect(saidOfRows(reading)).toContain(`note: Left out at your word: ${ALL}.`);
  });

  it('are asked about no longer once a person has corrected them', async () => {
    const fixed = {
      opening: '1,010,000',
      contributionsInPeriod: '200000',
      distributionsInPeriod: '50000',
      gainInPeriod: '30000',
      value: '1190000',
      unfunded: '700000',
    };
    const reading = await read(STATEMENTS.doesNotAddUp(), { fixed });
    expect(reading.sheets[0]?.needs).toEqual([]);
    expect(warned(reading).some((one) => one.startsWith('error'))).toBe(false);
    expect(rowsOf(reading)).toContain('opening 1010000.00');
  });

  it('are named by what is wrong with them when two columns could be ours', async () => {
    const reading = await read(STATEMENTS.unnamedColumns());
    expect(reading.sheets[0]?.needs).toMatchObject([
      {
        field: 'asPrinted',
        reason:
          /^Beginning capital balance, .* and ending capital balance: Two columns could both be ours/,
      },
    ]);
  });

  it('are asked about by their unit when the paper leaves only that open', async () => {
    const pages = [
      page((p) => {
        p.text('Example Delta Fund II, L.P.', { size: 13, leading: 18 });
        p.text('Capital Account Statement', { size: 11, leading: 16 });
        p.text('As of June 30, 2026 (USD in thousands)', { leading: 24 });
        p.row('Beginning balance', '18,250,000');
        p.row('Net gain', '1,800,000');
        p.row('Ending balance', '20,050,000');
      }),
    ];
    const reading = await read(pages);
    expect(reading.sheets[0]?.scale).toBe('1000');
    expect(reading.sheets[0]?.needs).toEqual([
      {
        field: 'scale',
        label: 'Amounts are in',
        reason:
          'The unit the paper names would make one of its amounts 18,250,000,000: they may be printed in full.',
      },
    ]);
    expect(warned(reading)).toContain(
      'error: It is not settled whether the amounts are whole, in thousands or in millions.',
    );
    for (const choice of [{ scale: '1' as const }, { fixed: { scale: '1' } }]) {
      const told = await read(pages, choice);
      expect(rowsOf(told)).toContain('value 20050000.00 (page 1)');
      expect(told.sheets[0]?.scale).toBe('1');
      expect(told.sheets[0]?.needs).toEqual([]);
      expect(warned(told).some((one) => one.startsWith('error'))).toBe(false);
    }
  });

  it.each([
    ['that names no unit', '', '10,500', 'does not say whether its amounts are whole'],
    ['whose amounts are small for dollars', 'All amounts in USD', '10,500', 'they may be in'],
  ])('are asked about by their unit on a paper %s', async (_what, note, ending, reason) => {
    const pages = [
      page((p) => {
        p.text('Example Delta Fund II, L.P.', { size: 13, leading: 18 });
        p.text('Capital Account Statement', { size: 11, leading: 16 });
        p.text(`As of June 30, 2026 ${note}`, { leading: 24 });
        p.row('Total commitment', '$25.0 million');
        p.row('Beginning balance', '9,000');
        p.row('Net gain', '1,500');
        p.row('Ending balance', ending);
      }),
    ];
    const reading = await read(pages);
    expect(reading.sheets[0]?.needs).toEqual([
      { field: 'scale', label: 'Amounts are in', reason: expect.stringContaining(reason) },
    ]);
    // What the paper prints with its unit is that, whatever the unit of the others is.
    const told = await read(pages, { scale: '1000' });
    expect(rowsOf(told)).toContain('committed 25000000.00 (page 1)');
    expect(rowsOf(told)).toContain('value 10500000.00 (page 1)');
    expect(told.sheets[0]).toMatchObject({ scale: '1000', needs: [] });
  });

  it('keep a unit that is printed with them when a person says how the others are printed', async () => {
    const pages = [
      page((p) => {
        p.text('Example Delta Fund II, L.P.', { size: 13, leading: 18 });
        p.text('Capital Account Statement', { size: 11, leading: 16 });
        p.text('As of June 30, 2026 (USD in thousands)', { leading: 24 });
        p.row('Total commitment', '$25.0 million');
        p.row('Beginning balance', '900,000');
        p.row('Net gain', '150,000');
        p.row('Ending balance', '1,050,000');
      }),
    ];
    expect((await read(pages)).sheets[0]?.scale).toBe('1000');
    const told = await read(pages, { scale: '1' });
    expect(rowsOf(told)).toContain('committed 25000000.00 (page 1)');
    expect(rowsOf(told)).toContain('value 1050000.00 (page 1)');
  });
});

describe('what a person says of a paper', () => {
  it('takes the place of what was read, and is told apart from it', async () => {
    const fixed = { unfunded: '5,400,000', periodStart: '1 Apr 2026', vehicle: 'Vehicle A' };
    const reading = await read(STATEMENTS.oneColumn(), { fixed });
    expect(rowsOf(reading)).toContain('unfunded 5400000.00');
    expect(rowsOf(reading)).toContain('periodStart 2026-04-01');
    expect(rowsOf(reading)).toContain('vehicle Vehicle A');
    expect(rowsOf(reading)).toContain('value 20050000.00 (page 1)');
    expect(reading.sheets[0]?.fixed).toEqual([
      { field: 'unfunded', value: '5400000.00', from: 'you' },
      { field: 'periodStart', value: '2026-04-01', from: 'you' },
      { field: 'vehicle', value: 'Vehicle A', from: 'you' },
      { field: 'currency', value: 'USD', from: 'the paper' },
    ]);
  });

  it('is not used when it cannot be read, and that is said', async () => {
    const reading = await read(STATEMENTS.oneColumn(), { fixed: { unfunded: 'a lot' } });
    expect(rowsOf(reading)).toContain('unfunded 5500000.00 (page 1)');
    expect(warned(reading)).toEqual([
      expect.stringMatching(/^warning: Your answer for the unfunded was not used\. "a lot"/),
    ]);
  });

  it('leaves a figure out, or puts it in another place', async () => {
    const first = await read(STATEMENTS.oneColumn());
    const out = letterOf(first, 'Distributions to date');
    const fees = letterOf(first, 'Management fees in the period');
    const costs = letterOf(first, 'Partnership expenses in the period');
    const reading = await read(STATEMENTS.oneColumn(), {
      columns: { [out]: null, [fees]: 'feesInPeriod', [costs]: 'feesInPeriod' },
    });
    expect(rowsOf(reading).some((one) => one.startsWith('distributions '))).toBe(false);
    expect(rowsOf(reading)).toContain('feesInPeriod 87500.00 (page 1)');
    expect(letterOf(reading, 'Distributions to date')).toBe(out);
    expect(saidOfRows(reading)).toContain(
      'note: Management fees in the period and partnership expenses in the period are added up as the fees and expenses in the period.',
    );
  });

  it('knows a figure by one letter, whatever else a person says of the paper', async () => {
    const pages = [
      page((p) => {
        p.text('CAPITAL CALL NOTICE', { size: 12, leading: 24 });
        p.stops([left(72), left(200)]);
        p.row('Notice Date:', 'June 22, 2026');
        p.row('Due Date:', 'July 7, 2026');
        p.row('Investor:', 'Sample Beach Co-Invest I, L.P.');
        p.stops([left(72), right(540)]);
        p.row('Investment in Trial Cedar Holdings', '$2,000,000');
        p.row('Management fees', '$100,000');
        p.row('Total amount due', '$2,100,000');
        p.row('Unfunded commitment after this call', '$9,500,000');
      }),
    ];
    const first = await read(pages);
    const columns = {
      [letterOf(first, 'Amount called')]: null,
      [letterOf(first, 'For investments')]: 'amount',
    };
    const amounts = await Promise.all(
      [{}, { fund: 'Example Growth Partners III' }, { noticeType: 'Capital call' }].map(
        async (fixed) =>
          rowsOf(await read(pages, { columns, fixed })).filter((one) => one.startsWith('amount')),
      ),
    );
    expect(amounts).toEqual(amounts.map(() => ['amount 2000000.00 (page 1)']));
    // Said to be a distribution it has other figures, and none of them is taken for that one.
    const payment = await read(pages, { columns, fixed: { noticeType: 'Distribution' } });
    expect(payment.sheets[0]?.columns.filter(({ field }) => field === 'amount')).toEqual([]);
  });

  it('leaves the paper out', async () => {
    const reading = await read(STATEMENTS.oneColumn(), { use: false });
    expect(reading.rows).toEqual([]);
    expect(reading.sheets).toMatchObject([{ use: false, kind: 'statement', rowCount: 1 }]);
    expect(said(reading.sheets[0]?.findings ?? [])).toEqual(['note: You left it out.']);
  });

  it('says what it is when nothing on it does', async () => {
    const reading = await read(REPORTS.letter());
    expect(reading.sheets).toMatchObject([{ use: false, kind: null, confidence: 'unsure' }]);
    const told = await read(REPORTS.letter(), { kind: 'notice' });
    expect(told.sheets).toMatchObject([
      { use: true, kind: 'notice', confidence: 'sure', rowCount: 1 },
    ]);
  });

  it('cannot make a paper what no paper is', async () => {
    const reading = await read(REPORTS.letter(), { kind: 'client' });
    expect(reading.sheets).toMatchObject([{ use: false, kind: null }]);
    expect(warned(reading)).toEqual([
      'warning: A PDF is read as a capital account statement, a capital notice, a company quarter or fund holdings, and not as clients.',
    ]);
  });
});

describe('a capital notice', () => {
  it('is one row with its parts in the note, and never says where to pay', async () => {
    const reading = await read(NOTICES.tableCall());
    expect(rowsOf(reading)).toEqual([
      '1 notice',
      'noticeType notice_type.capital_call (page 1)',
      'fund Example Growth Partners III, L.P. (page 1)',
      'vehicle Sample Beach Co-Invest I, L.P. (page 1)',
      'issueDate 2026-06-22 (page 1)',
      'dueDate 2026-07-07 (page 1)',
      'amount 2250000.00 (page 1)',
      'currency USD',
      'note For Trial Cedar Holdings. For investments 2,000,000, for management fees 200,000 and for partnership expenses 50,000.',
    ]);
    const everything = JSON.stringify(reading);
    for (const secret of [PAY_TO.bank, PAY_TO.branch, PAY_TO.account])
      expect(everything).not.toContain(secret);
    expect(said(reading.sheets[0]?.findings ?? [])).toContain(
      'note: The paper says where to pay. Those lines are left out here: check them with the manager by phone before any money moves.',
    );
  });

  it('is on the company when it names no fund', async () => {
    const pages = [
      page((p) => {
        p.text('CAPITAL CALL NOTICE', { size: 12, leading: 24 });
        p.stops([left(72), left(200)]);
        p.row('Notice Date:', 'June 22, 2026');
        p.row('Due Date:', 'July 7, 2026');
        p.row('Investor:', 'Sample Beach Co-Invest I, L.P.');
        p.stops([left(72), right(540)]);
        p.row('Investment in Trial Cedar Holdings', '$2,000,000');
        p.row('Total capital call', '$2,000,000');
      }),
    ];
    const reading = await read(pages);
    expect(rowsOf(reading)).toContain('company Trial Cedar Holdings (page 1)');
    expect(rowsOf(reading)).toContain('note For investments 2,000,000.');
  });

  it('says beside a name or a date that nothing on the paper labels it', async () => {
    const reading = await read(NOTICES.letterCall());
    expect(warned(reading)).toEqual([
      `warning: Vehicle: ${AT_THE_HEAD}`,
      'warning: Notice date: It stands at the head of the paper without a label.',
    ]);
    // The name has a code of its own: whoever knows it by what is on record has nothing to ask.
    expect(
      reading.rows[0]?.findings.filter((one) => one.severity === 'warning').map((one) => one.code),
    ).toEqual([NAME_AT_HEAD, 'unsure']);
    expect(rowsOf(reading)).toContain('vehicle Sample Beach Co-Invest I, L.P. (page 1)');
    expect(rowsOf(reading)).toContain('issueDate 2026-06-22 (page 1)');
  });

  it('is a distribution when the paper is one, or when a person says so', async () => {
    expect(rowsOf(await read(NOTICES.tableDistribution()))).toContain(
      'noticeType notice_type.distribution (page 1)',
    );
    const told = await read(NOTICES.tableCall(), { fixed: { noticeType: 'Distribution' } });
    expect(rowsOf(told)).toContain('noticeType notice_type.distribution');
  });

  it('asks once for what it gives for two accounts together, read as one', async () => {
    const reading = await read(NOTICES.twoAccounts(), {});
    const both =
      'Sample Beach Co-Invest I 400,000 and Sample Beach Co-Invest II 200,000, together 600,000';
    expect(reading.sheets[0]?.needs).toEqual([
      {
        field: 'vehicle',
        label: 'Vehicle',
        reason:
          'The paper lists 2 accounts: Sample Beach Co-Invest I and Sample Beach Co-Invest II.',
      },
      {
        field: 'amount',
        label: 'Amount',
        reason: `The notice lists 2 accounts: ${both}. Record each of ours on its own.`,
      },
    ]);
    // What is asked is not said again beside the row.
    expect(saidOfRows(reading).filter((one) => one.includes('left out'))).toEqual([]);
  });

  it('asks for what the record needs and the paper does not say', async () => {
    const pages = [
      page((p) => {
        p.text('Example Growth Partners III, L.P.', { size: 13, leading: 18 });
        p.text('CAPITAL CALL NOTICE', { size: 12, leading: 24 });
        p.row('Due Date', 'July 7, 2026');
        p.row('Total capital call', '$2,000,000');
      }),
    ];
    const reading = await read(pages);
    expect(reading.sheets[0]?.needs).toEqual([
      { field: 'vehicle', label: 'Vehicle', reason: 'It was not found on the paper.' },
      { field: 'issueDate', label: 'Notice date', reason: 'It was not found on the paper.' },
    ]);
    const told = await read(pages, { fixed: { vehicle: 'Vehicle A', issueDate: '22 Jun 2026' } });
    expect(told.sheets[0]?.needs).toEqual([]);
  });
});

describe('a quarterly report', () => {
  it('on a company is one quarter, in whole amounts', async () => {
    const reading = await read(REPORTS.company());
    expect(rowsOf(reading)).toEqual([
      '1 quarter',
      'company Trial Cedar Holdings, Inc. (page 1)',
      'periodEnd 2026-06-30 (page 1)',
      'revenueLtm 187400000.00 (page 1)',
      'ebitdaLtm 36800000.00 (page 1)',
      'ev 405000000.00 (page 2)',
      'netDebt 91500000.00 (page 1)',
      'cash 12500000.00 (page 1)',
      'totalEquity 313500000.00 (page 2)',
      'currency USD',
    ]);
    expect(reading.sheets[0]?.scale).toBe('1000000');
    expect(saidOfRows(reading).at(-1)).toMatch(
      /^note: The paper also gives .*sponsor ownership 62\.5%/,
    );
  });

  it('on a company says which of its main figures were not found', async () => {
    const pages = [
      page((p) => {
        p.text('Trial Cedar Holdings, Inc.', { size: 14, leading: 18 });
        p.text('Quarterly Report, quarter ended June 30, 2026');
        p.text('($ in millions)', { leading: 26 });
        p.stops([left(72), right(400)]);
        p.row('', 'LTM Jun-26');
        p.row('Enterprise value', '405.0');
        p.row('Net debt', '91.5');
        p.row('Cash', '12.5');
      }),
    ];
    expect(warned(await read(pages))).toEqual([
      `warning: Company: ${AT_THE_HEAD}`,
      'warning: Revenue LTM and EBITDA LTM were not found on the paper.',
    ]);
  });

  it('on a fund gives the companies it holds', async () => {
    const reading = await read(REPORTS.fund());
    expect(reading.sheets[0]).toMatchObject({ kind: 'fund_holding', rowCount: 4 });
    expect(rowsOf(reading).slice(0, 12)).toEqual([
      '1 fund_holding',
      'fund EXAMPLE GROWTH PARTNERS III, L.P. (page 1)',
      'company Trial Cedar Holdings (page 2)',
      'sponsor Example Growth Management LLC (page 1)',
      'asOf 2026-06-30 (page 1)',
      'cost 120000000.00 (page 2)',
      'value 195900000.00 (page 2)',
      'ownership 0.625 (page 2)',
      'currency USD',
      '2 fund_holding',
      'fund EXAMPLE GROWTH PARTNERS III, L.P. (page 1)',
      'company Sample Juniper Foods (page 2)',
    ]);
    // Each company is looked for by the words of its own line.
    expect(reading.rows.slice(0, 2).map(({ words }) => words?.company)).toEqual([
      expect.stringContaining('Trial Cedar Holdings'),
      expect.stringContaining('Sample Juniper Foods'),
    ]);
    expect(said(reading.sheets[0]?.findings ?? []).join('\n')).toMatch(
      /note: The paper also gives figures the book has no field for: .*net asset value 401,000,000/,
    );
  });

  it('on a fund without a list of its companies says that nothing can be taken in from it', async () => {
    const [first] = REPORTS.fund();
    const reading = await read(first === undefined ? [] : [first]);
    expect(reading.rows).toEqual([]);
    expect(warned(reading)).toEqual([
      'warning: No list of the companies the fund holds could be read from it, so there is nothing to take in as records.',
    ]);
  });

  it('known by its figures alone is taken for what they are, and says so', async () => {
    const pages = [
      page((p) => {
        p.text('Trial Cedar Holdings, Inc.', { size: 14, leading: 18 });
        p.text('($ in millions)', { leading: 26 });
        p.stops([left(72), right(400)]);
        p.row('', 'LTM Jun-26');
        p.row('Revenue', '187.4');
        p.row('Adjusted EBITDA', '36.8');
        p.row('Capital expenditures', '5.2');
      }),
    ];
    const reading = await read(pages);
    expect(reading.sheets[0]).toMatchObject({ kind: 'quarter', confidence: 'likely' });
    expect(warned(reading)[0]).toBe(
      'warning: Nothing on the paper says what it is. It is taken for a quarterly report on a company because it gives Revenue, Adjusted EBITDA and Capital expenditures.',
    );
  });
});

describe('a paper nothing can be read from', () => {
  it('is left out with the reason', async () => {
    const reading = await read(REPORTS.scan());
    expect(reading.rows).toEqual([]);
    expect(reading.sheets).toMatchObject([
      { name: NAME, use: false, kind: null, confidence: 'unsure', rowCount: 0 },
    ]);
    expect(reading.sheets[0]?.findings.map(({ code }) => code)).toEqual(['only_pictures']);
    expect(said(reading.sheets[0]?.findings ?? [])).toEqual([
      'warning: No page of this paper has text on it that can be read: it is a scan or a picture, or its letters are stored in a way that cannot be told. Ask the sender for the original file, or say what the paper is and type its figures with the page beside them.',
    ]);
  });

  it('says to look at a page that is a picture when the others can be read', async () => {
    const reading = await read([...STATEMENTS.oneColumn(), page(() => undefined)]);
    expect(warned(reading)).toEqual([
      'warning: Page 2 has no text that can be read: it is a scan or a picture. Look at it yourself.',
    ]);
  });
});
