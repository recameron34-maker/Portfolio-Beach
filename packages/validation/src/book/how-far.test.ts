import { describe, expect, it } from 'vitest';
import type { BookKind, BookSheetChoice } from '@pb/contracts';
import { LISTS, drawnSheet, readSheets, saidLines, sheetOf, skippedLines } from './fixtures.js';
import { readHeading } from './headings.js';
import { howFarBy } from './how-far.js';
import type { BookFileReading } from './reading.js';

/*
 * What a status says of its rows (decision 0041, D51): the ones that were made, the ones nobody has
 * signed yet, and the ones whose words nobody can place, which are asked about once.
 */

const verdicts = (
  texts: readonly string[],
  kind: BookKind = 'client_commitment',
  heading = 'Status',
): Record<string, string> => {
  const says = howFarBy(readHeading(heading), new Set(texts), kind, {
    lists: LISTS,
    terms: new Map(),
  });
  return Object.fromEntries(texts.map((text) => [text, says?.(text) ?? 'nothing']));
};
/** What a word is taken for between one that is closed and one that is not. */
const between = (text: string, kind: BookKind): string =>
  verdicts(['Closed', 'Verbal', text], kind)[text] ?? '';

describe('a word of a status between "Closed" and "Verbal"', () => {
  it.each(
    (
      'First meeting|Second meeting held|Meeting in January|Meeting GP|Intro call|Contacted|' +
      'Data room|In data room|DDQ sent|DDQ completed|Reviewing PPM|PPM received|NDA signed|' +
      'LOI signed|Term sheet agreed|Docs|Docs out|Docs in review|Documents with counsel|' +
      'Side letter open|Waiting for side letter|Negotiating side letter|Board in January|' +
      'Board on 4 December|Board meeting 14 Jan|IC in Q1|IC 14 January|Trustee meeting in March|' +
      'Board approval pending|IC approval in January|Interested|Likely|Highly likely|50/50|75%|' +
      'Hot|Cold|In diligence|Target|Expected|Pipeline|Pending IC|On hold|Under review|Approved|' +
      'IC approved|Board approved 3 March|Funds flow|In exclusivity|Final bid|Offer made|' +
      'Not interested|Fell away|Closed, lost|Closed: did not proceed|tbc'
    ).split('|'),
  )('has nothing signed: %s', (text) => {
    expect(between(text, 'commitment')).toBe('open');
    expect(between(text, 'client_commitment')).toBe('open');
    expect(between(text, 'holding')).toBe('open');
  });

  it.each(
    (
      'Closed 14 Aug 2026|Signed|Signed 3 March 2026|Signed, first close 30 Oct|Final close|' +
      'First close|1st close|Second closing held|Docs signed|Subscription documents executed|' +
      'Funded|Fully funded|Fully called|Closed, subject to adjustments|Completed|Countersigned'
    ).split('|'),
  )('is made: %s', (text) => {
    expect(between(text, 'commitment')).toBe('made');
    expect(between(text, 'client_commitment')).toBe('made');
    expect(between(text, 'holding')).toBe('made');
  });

  it.each(
    (
      'Active|Investing|Investment period|Harvesting|Harvest|Fully realised|Unrealised|' +
      'Partially exited|Exit planned|On plan|Below plan|Watchlist|On watch|Green|Amber|Red|' +
      'Term extended to 2028|Post investment period|Liquidating|Written off|Performing|' +
      'Report received|NAV pending|In wind-down'
    ).split('|'),
  )('is of something we have: %s', (text) => {
    expect(between(text, 'commitment')).toBe('made');
    expect(between(text, 'holding')).toBe('made');
  });

  it.each(
    'Allocated|Confirmed|Hard circled|With JM|New|Live|Committed|Side letter filed|KYC open|Phase 2'.split(
      '|',
    ),
  )('cannot be placed: %s', (text) => {
    expect(between(text, 'client_commitment')).toBe('unknown');
  });
});

describe('what a word says is weighed on the others of its column', () => {
  it('takes nothing for open where no word says how far a row is', () => {
    expect(verdicts(['Approved', 'On hold', 'Allocated', 'New'])).toEqual({
      Approved: 'nothing',
      'On hold': 'nothing',
      Allocated: 'nothing',
      New: 'nothing',
    });
  });

  it('puts "Approved" short of "Closed", and asks where nothing is closed', () => {
    expect(verdicts(['Closed', 'Approved'], 'commitment')).toEqual({
      Closed: 'made',
      Approved: 'open',
    });
    expect(verdicts(['Approved', 'Soft-circled'], 'commitment')).toEqual({
      Approved: 'unknown',
      'Soft-circled': 'open',
    });
  });

  it('takes "Committed" for a commitment, and asks beside others that are closed', () => {
    expect(verdicts(['Committed', 'Soft-circled'])).toEqual({
      Committed: 'made',
      'Soft-circled': 'open',
    });
    expect(verdicts(['Committed', 'Closed'])).toEqual({ Committed: 'made', Closed: 'made' });
    expect(verdicts(['Committed', 'Closed', 'Verbal']).Committed).toBe('unknown');
  });

  it('asks about one that waits where all others are closed', () => {
    expect(verdicts(['Closed', 'Under review', 'New', 'Open'], 'commitment')).toEqual({
      Closed: 'made',
      'Under review': 'unknown',
      New: 'made',
      Open: 'made',
    });
  });

  it('says nothing under another heading, and of other rows', () => {
    expect(verdicts(['Closed', 'First meeting'], 'commitment', 'Comment')).toEqual({
      Closed: 'nothing',
      'First meeting': 'nothing',
    });
    expect(verdicts(['Closed', 'First meeting'], 'fund')['First meeting']).toBe('nothing');
  });
});

/* ---- Whole sheets ---- */

const read = (
  title: string,
  lines: readonly string[],
  choice?: Partial<BookSheetChoice>,
): BookFileReading =>
  readSheets(
    drawnSheet('List', `\n${[title, '', ...lines].join('\n')}\n`),
    choice === undefined ? [] : [{ sheet: 'List', use: true, ...choice }],
    'Book.xlsx',
    '2026-12-23',
  );
const committed = ({ rows }: BookFileReading): string[] =>
  rows.map(({ kind, values }) => `${kind} ${values.committed ?? 'none'}`);
const waiting = ({ rows }: BookFileReading): string[] =>
  rows.flatMap(({ row, findings }) =>
    findings.flatMap(({ code, message }) => (code === 'asked' ? [`${row}: ${message}`] : [])),
  );
const asked = (reading: BookFileReading): string[] =>
  sheetOf(reading).needs.map(({ field }) => field);
const leftOut = (reading: BookFileReading): string[] =>
  skippedLines(sheetOf(reading)).filter((line) => /status|stage|says "/i.test(line));

describe('investors and what each has said', () => {
  const LINES = [
    'Investor | Type | Commitment | Status | Closing date',
    'Sample Client One | Pension | 50.0 | Closed | 2026-03-31',
    'Sample Client Two | Pension | 40.0 | Closed | 2026-03-31',
    'Sample Client Three | Insurance | 25.0 | Verbal | ',
    'Sample Client Four | Family office | 40.0 | In diligence | ',
    'Sample Client Five | Sovereign fund | 50.0 | First meeting | ',
    'Total | | 205.0 | | ',
  ];

  it('are committed once they have closed', () => {
    const reading = read('Sample Beach Co-Invest IV, L.P.: investors ($m)', LINES);
    expect(committed(reading)).toEqual([
      'client_commitment 50000000.00',
      'client_commitment 40000000.00',
    ]);
    expect(leftOut(reading)).toHaveLength(3);
    expect(leftOut(reading).at(-1)).toContain('"First meeting"');
    expect(asked(reading)).not.toContain('standing');
  });

  it('are asked about once where a word cannot be placed', () => {
    const lines = LINES.map((line) =>
      line.replace('First meeting', 'Allocated').replace('Verbal', 'With JM'),
    );
    const reading = read('Sample Beach Co-Invest IV, L.P.: investors ($m)', lines);
    expect(committed(reading)).toHaveLength(4);
    expect(asked(reading)).toEqual(['standing']);
    const [need] = sheetOf(reading).needs;
    expect(need?.label).toBe('Commitments with these words are signed');
    expect(need?.reason).toBe(
      'The column "Status" says how far each row is, and nothing tells whether what says "With JM" or "Allocated" is signed. If only some of them are, answer yes and leave the others out.',
    );
    expect(waiting(reading)).toEqual([
      '6: Its status is "With JM". Say for the sheet whether such a commitment is signed.',
      '8: Its status is "Allocated". Say for the sheet whether such a commitment is signed.',
    ]);
  });

  it('are read, or left out, as the person says', () => {
    const lines = LINES.map((line) => line.replace('First meeting', 'Allocated'));
    const title = 'Sample Beach Co-Invest IV, L.P.: investors ($m)';
    const yes = read(title, lines, { fixed: { standing: 'yes' } });
    expect(committed(yes)).toHaveLength(3);
    expect(waiting(yes)).toEqual([]);
    expect(asked(yes)).toEqual([]);
    const no = read(title, lines, { fixed: { standing: 'no' } });
    expect(committed(no)).toHaveLength(2);
    expect(leftOut(no).at(-1)).toContain('Its status is "Allocated".');
    expect(asked(no)).toEqual([]);
  });
});

describe('funds and how far each one is', () => {
  it('are committed to where they are closed, whatever the list is called', () => {
    const reading = read('Funds we follow', [
      'Manager | Fund | Our commitment ($m) | Vehicle | Stage',
      'Example Quarry Partners | Example Quarry Buyout VI | 30 | Sample Beach Fund of Funds IV | IC approved',
      'Sample Alder Capital | Sample Alder Growth Fund II | 25 | Sample Beach Fund of Funds IV | Docs',
      'Demo Oakline Capital | Demo Oakline Mid-Market IV | 20 | Sample Beach Fund of Funds IV | Closed 14 Aug 2026',
      'Trial Larch Partners | Trial Larch Fund I | 10-15 | Sample Beach Fund of Funds IV | Meeting in January',
    ]);
    expect(committed(reading)).toEqual(['commitment 20000000.00']);
    expect(leftOut(reading)).toHaveLength(3);
  });

  it('are committed to where the title says so and the fund has the name of its vehicle over it', () => {
    const reading = read('Sample Beach Fund of Funds IV, L.P.\nRegister of fund commitments ($m)', [
      '# | Fund | Manager | Strategy | Vintage | Commitment | Signed | Status',
      '1 | Example Northgate Fund V | Example Northgate Partners | Buyout | 2024 | 40.0 | 2024-03-28 | Closed',
      '2 | Demo Summit Growth III | Demo Summit Equity | Growth | 2025 | 25.0 | 2025-02-19 | Closed',
      '3 | Sample Alder Growth Fund II | Sample Alder Capital | Growth | 2026 | 25.0 | | Signed, first close 30 Oct',
      '4 | Example Quarry Buyout VI | Example Quarry Partners | Buyout | 2027 | 30.0 | | IC approved, docs in review',
      '5 | Mock Birch Healthcare III | Mock Birch Partners | Growth | 2025 | 15.0 | | Withdrawn',
    ]);
    expect(committed(reading)).toEqual([
      'commitment 40000000.00',
      'commitment 25000000.00',
      'commitment 25000000.00',
    ]);
  });
});

describe('a total with the ones that are not signed in it', () => {
  it.each([
    'Total incl. approved',
    'Total including approved, not funded',
    'Total incl. not signed',
    'Grand total (with approved)',
    'Total (closed and soft circled)',
  ])('is no commitment, and nothing is said of a name: %s', (label) => {
    const reading = read('Sample Beach Fund of Funds IV, L.P.: fund commitments ($m)', [
      'Fund | Manager | Commitment | Commitment date | Status',
      'Example Northgate Fund V | Example Northgate Partners | 40.0 | 2024-03-28 | Closed',
      'Demo Summit Growth III | Demo Summit Equity | 25.0 | 2025-02-19 | Closed',
      'Sample Alder Growth Fund II | Sample Alder Capital | 25.0 | | IC approved',
      'Total closed | | 65.0',
      `${label} | | 90.0`,
    ]);
    expect(committed(reading)).toEqual(['commitment 40000000.00', 'commitment 25000000.00']);
    expect(saidLines(sheetOf(reading)).join('\n')).not.toContain('read as a name');
    expect(skippedLines(sheetOf(reading)).at(-1)).toContain('It is a total of other rows');
  });
});

describe('what is held stays, whatever its status is', () => {
  it.each(['On hold', 'IC approved', 'With JM', 'First meeting'])('with a value: %s', (status) => {
    const reading = read(
      'Sample Beach Co-Invest III, L.P.: investments at 30 September 2026 ($m)',
      [
        'Company | Sponsor | Cost | Fair value | Status',
        'Trial Cedar Holdings | Example Northgate Partners | 17.5 | 21.0 | Closed',
        `Trial Oak Holdings | Sample Ridge Partners | 8.0 | 9.5 | ${status}`,
        'Trial Pine Holdings | Example Northgate Partners | 25.0 | 31.0 | Verbal',
      ],
    );
    expect(reading.rows).toHaveLength(3);
    expect(asked(reading)).toEqual([]);
  });

  it('and a register of commitments asks nothing new for the life of its funds', () => {
    const reading = read('Sample Beach Fund of Funds I, L.P.: fund commitments ($m)', [
      'Fund | Manager | Vintage | Commitment | Status',
      'Example Growth Partners III | Example Growth Partners | 2019 | 25.0 | Investing',
      'Trial Meridian Fund II | Trial Meridian Partners | 2015 | 30.0 | Harvesting',
      'Demo Summit Growth III | Demo Summit Equity | 2012 | 20.0 | Term extended to 2028',
      'Sample Ridge Buyout V | Sample Ridge Partners | 2021 | 40.0 | Closed',
      'Mock Birch Healthcare III | Mock Birch Partners | 2010 | 15.0 | Fully realised',
      'Placeholder Larch Fund I | Placeholder Larch Partners | 2024 | 10.0 | New',
    ]);
    expect(reading.rows).toHaveLength(6);
    expect(asked(reading)).toEqual([]);
    expect(saidLines(sheetOf(reading)).join('\n')).not.toContain('signed');
  });
});

describe('payments and how far each is', () => {
  const LINES = [
    'Date | Investment | Type | Amount ($m) | Status',
    '2026-11-20 | Trial Cedar Holdings | Contribution | 5.0 | Paid',
    '2026-12-04 | Trial Oak Holdings | Distribution | 2.0 | Received',
    '2026-12-18 | Trial Pine Holdings | Contribution | 3.0 | Notice in, not due yet',
    '2026-12-21 | Trial Cedar Holdings | Contribution | 4.0 | Approved',
    '2026-12-22 | Trial Oak Holdings | Contribution | 1.0 | Expected',
  ];

  it('are read once they are paid, also where the title is of a plan', () => {
    const reading = read('Sample Beach Co-Invest III, L.P.: cash plan to March 2027', LINES);
    expect(reading.rows.map(({ row, kind }) => `${row} ${kind}`)).toEqual([
      '4 cash_flow',
      '5 cash_flow',
    ]);
    expect(leftOut(reading)).toHaveLength(3);
  });

  it('are left out with their title where nothing tells which were paid', () => {
    const lines = LINES.map((line) => line.replace(/ \| [^|]*$/, ''));
    const reading = read('Sample Beach Co-Invest III, L.P.: cash plan to March 2027', lines);
    expect(reading.rows).toEqual([]);
  });

  it('are read under words of a type or a description', () => {
    const reading = read('Sample Beach Co-Invest III, L.P.: cash flows', [
      'Date | Investment | Description | Amount ($m)',
      '2026-03-20 | Trial Cedar Holdings | Called for fees | -0.5',
      '2026-05-04 | Trial Oak Holdings | Paid | -2.0',
      '2026-06-18 | Trial Pine Holdings | Approved add-on | -3.0',
      '2026-09-30 | Trial Pine Holdings | Received | 1.0',
    ]);
    expect(reading.rows).toHaveLength(4);
  });
});

describe('yes and no', () => {
  it.each(['no', 'not yet', 'N'])('are no amount paid in: %s', (funded) => {
    const reading = read('Equity commitment letters, 30 November 2026', [
      'Company | Our vehicle | Commitment | Funded',
      `Trial Cedar Holdings | Sample Beach Co-Invest III, L.P. | $17,500,000 | ${funded}`,
      `Trial Oak Holdings | Sample Beach Co-Invest III, L.P. | $7,500,000 | ${funded}`,
    ]);
    expect(committed(reading)).toEqual(['holding 17500000.00', 'holding 7500000.00']);
    expect(reading.rows.flatMap(({ findings }) => findings)).toEqual([]);
    expect(saidLines(sheetOf(reading)).join('\n')).toContain(
      'Column D, "Funded", is not read: its cells say yes or no, and not how much.',
    );
  });
});

describe('a line over some rows that says how far they are', () => {
  /** Two commitments under "Signed", and one more under another line. */
  const under = (
    line: string,
    first = 'Signed',
    choice?: Partial<BookSheetChoice>,
  ): BookFileReading =>
    read(
      'Sample Beach Fund of Funds IV, L.P.: fund commitments ($m)',
      [
        'Fund | Manager | Commitment | Vintage',
        first,
        'Example Northgate Fund V | Example Northgate Partners | 40.0 | 2024',
        'Demo Summit Growth III | Demo Summit Equity | 25.0 | 2025',
        line,
        'Sample Alder Growth Fund II | Sample Alder Capital | 25.0 | 2026',
      ],
      choice,
    );
  const TWO = ['commitment 40000000.00', 'commitment 25000000.00'];

  it.each(
    (
      'Approved, not signed|Approved|IC approved|Prospects|Pipeline|Soft circles|Verbal|Pending|' +
      'To be signed|Not signed yet|In documentation|In due diligence|Screening|First meetings|' +
      'NDA signed|DDQ sent|Declined|Passed|Turned down|Withdrawn|To come|Awaiting closing|Expected'
    ).split('|'),
  )('leaves out what nobody signed: %s', (line) => {
    const reading = under(line);
    expect(committed(reading)).toEqual(TWO);
    expect(asked(reading)).toEqual([]);
  });

  it('says so of the line and of the rows under it', () => {
    expect(skippedLines(sheetOf(under('Approved, not signed'))).slice(-2)).toEqual([
      '7: It is a heading over the rows under it, and says that they are not signed yet.',
      '8: It stands under "Approved, not signed". What is not signed yet is no commitment.',
    ]);
  });

  it.each(['On hold', 'Under review', 'TBC'])('asks beside signed ones alone: %s', (line) => {
    const reading = under(line);
    expect(waiting(reading)).toEqual([
      `8: It stands under "${line}". Say for the sheet whether such a commitment is signed.`,
    ]);
    expect(sheetOf(reading).needs).toMatchObject([
      {
        field: 'standing',
        reason: `The lines over the rows say how far they are, and nothing tells whether what stands under "${line}" is signed.`,
      },
    ]);
    expect(committed(under(line, 'Signed', { fixed: { standing: 'no' } }))).toEqual(TWO);
    expect(committed(under(line, 'Signed', { fixed: { standing: 'yes' } }))).toHaveLength(3);
  });

  it.each(
    (
      'Active|New|Current investments|Realized|Closed in 2026|Final close|Buyout|Growth|' +
      'North America|Example Quarry Partners|Prospect Capital|Pipeline Partners|' +
      'Meeting Point Capital|Approved Lending Group|Candidate Capital Group|Likely Partners|' +
      'Sample Beach Fund of Funds V, L.P.|Unfunded|Not funded'
    ).split('|'),
  )('leaves the rows under it where it says nothing of the kind: %s', (line) => {
    expect(committed(under(line))).toHaveLength(3);
  });

  it('is no line where a name is still to come', () => {
    const reading = read('Sample Beach Co-Invest IV, L.P.: investors ($m)', [
      'Client | Commitment | Date',
      'Placeholder Teachers Pension | 50.0 | 2026-03-31',
      'TBC | | ',
      'Trial Family Office | 40.0 | 2026-03-31',
    ]);
    expect(reading.rows).toHaveLength(2);
    expect(asked(reading)).toEqual([]);
  });

  it('keeps an investment that has a value, whatever it stands under', () => {
    const held = (line: string): number =>
      read('Sample Beach Co-Invest III, L.P. at 30 September 2026 ($m)', [
        'Company | Sponsor | Cost | Value',
        'Invested',
        'Example Granite Foods | Placeholder Oakline Capital | 17.5 | 21.0',
        line,
        'Mock Tidewater Clinics | Example Northgate Partners | 25.5 | 25.5',
      ]).rows.length;
    expect(held('Proposed exits')).toBe(2);
    expect(held('Approved, not yet funded')).toBe(2);
    expect(held('Under review')).toBe(2);
  });

  it.each(['Announced, not paid', 'Coming up', 'Approved', 'Due', 'Not yet paid', 'Notice in'])(
    'leaves out what was not paid: %s',
    (line) => {
      const reading = read('Sample Beach Co-Invest III, L.P.: capital calls ($m)', [
        'Date | Company | Type | Amount',
        'Paid',
        '2026-09-04 | Example Granite Foods | Contribution | 5.0',
        line,
        '2026-12-18 | Mock Tidewater Clinics | Contribution | 25.5',
      ]);
      expect(reading.rows).toHaveLength(1);
      expect(asked(reading)).toEqual([]);
    },
  );
});
