import type { BookValues } from '@pb/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  CLIENT,
  CLIENT_FUND,
  CO_INVEST,
  CO_INVEST_TWO,
  FUND_FOUR,
  FUND_THREE,
  PROGRAM,
  bookAs,
  changesOf,
  problemsOf,
  smallBook,
  takeAndApprove,
} from './book-kit.js';
import type { BookAs, GivenRow } from './book-kit.js';
import { clientRows } from './client-rows.js';
import type { Harness } from './harness.js';
import { differences, outcomeInList, takeBackAs, takeItBack, wholeBook } from './take-back-kit.js';
import { startEmpty } from './whole-kit.js';

/*
 * The first week of a book: a list is loaded, the same list comes a second time with something put
 * right, and then the first one is taken back. What the second says too stays, whichever table it
 * is kept in, also where the second found it as it stood and wrote nothing (decision 0041 D39).
 */

let h: Harness;
let owner: BookAs;
let head: BookAs;
const by = { asker: 'owner.one', approver: 'head.one' };

beforeAll(async () => {
  h = await startEmpty();
  owner = bookAs(h, 'owner.one');
  head = bookAs(h, 'head.one');
  await takeAndApprove(owner, smallBook);
}, 180_000);
afterAll(async () => {
  await h.close();
});

const CEDAR = {
  investmentNumber: 'SB-001',
  company: 'Trial Cedar Holdings',
  vehicle: CO_INVEST,
};
const HARBOR = {
  investmentNumber: 'SB-002',
  company: 'Sample Harbor Foods',
  vehicle: CO_INVEST,
};
const POOLED = {
  vehicle: PROGRAM,
  fund: FUND_FOUR,
  sponsor: 'Example Growth Partners',
  committed: '20000000.00',
  commitmentDate: '2023-01-15',
};
const COMMON = {
  ...CEDAR,
  securityClass: 'Common',
  securityType: 'security_type.common',
  termsFrom: '2024-01-31',
};
const PLAN = { ...CEDAR, caseDate: '2023-03-31' };
const EURO = { currency: 'EUR' };

interface Said {
  /** On record before either of the two came. */
  before?: readonly GivenRow[];
  first: readonly GivenRow[];
  /** What the second file says of it; the same rows when nothing is given. */
  second?: readonly GivenRow[];
}

const CASES: Readonly<Record<string, Said>> = {
  'an investment with its figures': {
    first: [
      {
        kind: 'holding',
        values: {
          investmentNumber: 'SB-031',
          company: 'Trial Osprey Works',
          vehicle: CO_INVEST_TWO,
          sponsor: 'Placeholder Capital',
          dealType: 'deal_type.co_invest_equity',
          entryDate: '2023-06-30',
          asOf: '2025-06-30',
          cost: '3000000.00',
          value: '3500000.00',
        },
      },
    ],
  },
  'the figures of an investment on record': {
    first: [
      {
        kind: 'holding',
        values: { ...CEDAR, asOf: '2025-06-30', value: '12000000.00', paidIn: '9000000.00' },
      },
    ],
  },
  'one figure more for a day on record': {
    first: [
      {
        kind: 'holding',
        values: { ...CEDAR, asOf: '2025-03-31', cost: '10000000.00', distributions: '400000.00' },
      },
    ],
  },
  'a value that a list of values gives': {
    first: [{ kind: 'holding', values: { ...CEDAR, asOf: '2025-06-30', value: '12000000.00' } }],
    second: [{ kind: 'mark', values: { ...CEDAR, asOf: '2025-06-30', value: '12000000.00' } }],
  },
  'a value that a statement gives': {
    first: [{ kind: 'mark', values: { ...CEDAR, asOf: '2025-06-30', value: '12000000.00' } }],
    second: [
      {
        kind: 'statement',
        values: { ...CEDAR, asOf: '2025-06-30', value: '12000000.00', paidIn: '9000000.00' },
      },
    ],
  },
  'the figures of a fund commitment': {
    first: [
      {
        kind: 'commitment',
        values: { ...POOLED, asOf: '2025-06-30', paidIn: '5000000.00', value: '5500000.00' },
      },
    ],
  },
  'the statement of a fund': {
    first: [
      {
        kind: 'statement',
        values: {
          vehicle: PROGRAM,
          fund: FUND_FOUR,
          asOf: '2025-06-30',
          paidIn: '5000000.00',
          distributions: '100000.00',
          value: '5500000.00',
        },
      },
    ],
  },
  'a quarter of a company that two vehicles hold': {
    first: [
      {
        kind: 'quarter',
        values: {
          company: 'Trial Fern Logistics',
          periodEnd: '2025-06-30',
          revenueLtm: '7000000.00',
          ebitdaLtm: '700000.00',
        },
      },
    ],
  },
  'one figure more for a quarter on record': {
    before: [
      {
        kind: 'quarter',
        values: {
          company: 'Trial Fern Logistics',
          periodEnd: '2025-06-30',
          revenueLtm: '7000000.00',
        },
      },
    ],
    first: [
      {
        kind: 'quarter',
        values: {
          company: 'Trial Fern Logistics',
          periodEnd: '2025-06-30',
          ebitdaLtm: '700000.00',
          commentary: 'A good quarter',
        },
      },
    ],
  },
  'a row of a ledger with two payments': {
    first: [
      {
        kind: 'cash_flow',
        values: {
          ...CEDAR,
          date: '2025-06-30',
          contribution: '1000000.00',
          distribution: '250000.00',
        },
      },
    ],
  },
  'the first payment of an investment without a date': {
    first: [
      {
        kind: 'cash_flow',
        values: {
          ...HARBOR,
          flowType: 'flow_type.contribution',
          date: '2022-02-15',
          amount: '3500000.00',
        },
      },
    ],
  },
  'a notice': {
    first: [
      {
        kind: 'notice',
        values: {
          noticeType: 'notice_type.capital_call',
          ...CEDAR,
          issueDate: '2025-07-01',
          dueDate: '2025-08-15',
          amount: '1000000.00',
        },
      },
    ],
  },
  'what a client committed': {
    first: [
      {
        kind: 'client_commitment',
        values: {
          client: CLIENT,
          vehicle: CO_INVEST,
          committed: '1000000.00',
          commitmentDate: '2022-01-31',
        },
      },
    ],
  },
  'a class with what is held and how many there are': {
    first: [
      {
        kind: 'security',
        values: {
          ...COMMON,
          sharesHeld: '1000',
          cost: '100000.00',
          sharesOutstanding: '7000000',
          votesPerShare: '1',
        },
      },
    ],
  },
  'what is held of a class on record': {
    before: [{ kind: 'security', values: { ...COMMON, votesPerShare: '1' } }],
    first: [{ kind: 'security', values: { ...COMMON, sharesHeld: '1000' } }],
  },
  'how many there are of a class on record': {
    before: [{ kind: 'security', values: { ...COMMON, sharesHeld: '1000' } }],
    first: [{ kind: 'security', values: { ...COMMON, sharesOutstanding: '7000000' } }],
  },
  'a term of a class on record': {
    before: [{ kind: 'security', values: { ...COMMON, sharesHeld: '1000' } }],
    first: [{ kind: 'security', values: { ...COMMON, votesPerShare: '1' } }],
  },
  'a right of a class': {
    before: [{ kind: 'security', values: { ...COMMON, sharesHeld: '1000' } }],
    first: [
      {
        kind: 'security_right',
        values: {
          ...CEDAR,
          securityClass: 'Common',
          rightType: 'right_type.board_seat',
          summary: 'Holders appoint one director.',
        },
      },
    ],
  },
  'a base case with its years': {
    first: [
      {
        kind: 'base_case',
        values: {
          ...PLAN,
          plannedExit: '2028-03-31',
          exitMultiple: '10',
          moic: '2.0',
          irr: '0.15',
        },
      },
      {
        kind: 'base_case_year',
        sheet: 'Years',
        values: { ...PLAN, periodEnd: '2024-12-31', revenueLtm: '7000000.00' },
      },
      {
        kind: 'base_case_year',
        sheet: 'Years',
        values: { ...PLAN, periodEnd: '2025-12-31', revenueLtm: '8000000.00' },
      },
    ],
  },
  'a year of a commitment plan': {
    first: [
      {
        kind: 'commitment_plan',
        values: { vehicle: PROGRAM, year: '2027', planned: '7000000.00' },
      },
    ],
  },
  'what a euro was worth on a day': {
    first: [{ kind: 'exchange_rate', values: { date: '2025-06-30', ...EURO, dollars: '1.1720' } }],
  },
  'a rate on record that was put right': {
    before: [{ kind: 'exchange_rate', values: { date: '2025-03-31', ...EURO, dollars: '1.8010' } }],
    first: [{ kind: 'exchange_rate', values: { date: '2025-03-31', ...EURO, dollars: '1.0810' } }],
  },
  'an investment in euros with its value': {
    first: [
      {
        kind: 'holding',
        values: {
          investmentNumber: 'SB-032',
          company: 'Trial Kestrel Works',
          vehicle: CO_INVEST_TWO,
          sponsor: 'Placeholder Capital',
          dealType: 'deal_type.co_invest_equity',
          ...EURO,
          asOf: '2025-06-30',
          cost: '3000000.00',
          value: '3500000.00',
        },
      },
    ],
  },
  'the figures of a company of a fund': {
    first: [
      {
        kind: 'fund_holding',
        values: {
          fund: CLIENT_FUND,
          company: 'Trial Osprey Works',
          asOf: '2025-06-30',
          cost: '1000000.00',
          value: '1200000.00',
        },
      },
    ],
  },
  'a fact of an investment': {
    first: [{ kind: 'holding', values: { ...HARBOR, entryDate: '2022-06-30' } }],
  },
  'a fact of a sponsor': {
    first: [
      { kind: 'sponsor', values: { sponsor: 'Placeholder Capital', description: 'Buys mills' } },
    ],
  },
  'a fact of a fund that a list of commitments gives': {
    first: [
      {
        kind: 'fund',
        values: { fund: FUND_FOUR, sponsor: 'Example Growth Partners', vintage: '2022' },
      },
    ],
    second: [{ kind: 'commitment', values: { ...POOLED, vintage: '2022' } }],
  },
  'a fact of a company that a list of holdings gives': {
    first: [
      {
        kind: 'company',
        values: { company: 'Trial Cedar Holdings', sector: 'sector.industrials' },
      },
    ],
    second: [{ kind: 'holding', values: { ...CEDAR, sector: 'sector.industrials' } }],
  },
  'another name of a company': {
    first: [
      {
        kind: 'company',
        values: { company: 'Trial Cedar Holdings', alsoKnownAs: 'Trial Cedar Doors' },
      },
    ],
  },
  'another name a list goes by': {
    first: [
      {
        kind: 'company',
        values: { company: 'Trial Cedar Holdings', alsoKnownAs: 'Trial Cedar Doors' },
      },
    ],
    second: [
      {
        kind: 'holding',
        values: {
          company: 'Trial Cedar Doors',
          vehicle: CO_INVEST,
          asOf: '2025-06-30',
          cost: '10500000.00',
        },
      },
    ],
  },
  'what investor relations keeps of a client': { first: clientRows },
  'a fact of a fund': {
    first: [
      {
        kind: 'fund',
        values: { fund: FUND_THREE, sponsor: 'Example Growth Partners', vintage: '2019' },
      },
    ],
  },
};

const load = async (rows: readonly GivenRow[], name: string): Promise<string> => {
  const taken = await owner.take(rows, undefined, `${name}.xlsx`);
  expect(problemsOf(taken.rows)).toEqual([]);
  const approve = { command: 'approve', reason: `As ${name} says` } as const;
  const { status } = await owner.command(taken.id, approve);
  // Another value of a day that has one waits for a second person.
  if (status !== 'promoted') await head.command(taken.id, approve);
  return taken.id;
};
/** What a list says otherwise than the book. */
const says = async (rows: readonly GivenRow[]): Promise<string[]> => {
  const read = await owner.read(rows);
  return [
    ...problemsOf(read.rows),
    ...read.rows.flatMap((row) => (row.effect === 'unchanged' ? [] : [row.effect])),
    ...read.rows.flatMap(changesOf),
  ];
};
/** Takes a file back, or the rest of it where later work rests on some. */
const takeBack = async (id: string): Promise<void> => {
  const { stays, stops } = await takeBackAs(h, 'owner.one').show(id);
  expect(stops).toBeNull();
  await takeItBack(h, id, { ...by, restOnly: stays.length > 0 });
};
/** An investment that no list of the small book has. */
const OSPREY = { company: 'Trial Osprey Works', vehicle: CO_INVEST_TWO };

describe('what a later file says too', () => {
  it.each(Object.entries(CASES))(
    'stays when the first file goes: %s',
    async (name, { before = [], first, second = first }) => {
      const start = await wholeBook(h);
      const there = before.length === 0 ? null : await load(before, 'before');
      const base = await wholeBook(h);
      const one = await load(first, 'first');
      // The other list has something new too, so it is no copy of the first.
      const other: GivenRow = {
        kind: 'client',
        sheet: 'Clients',
        values: { client: `Trial Client of ${name}` },
      };
      const two = await load([...second, other], 'second');
      const both = await wholeBook(h);
      expect(await says(second)).toEqual([]);

      const shown = await takeBackAs(h, 'owner.one').show(one);
      expect(shown.stays.map(({ because, fileId }) => [because, fileId])).toContainEqual([
        'file',
        two,
      ]);
      if (shown.stops === null) await takeItBack(h, one, { ...by, restOnly: true });
      // Every row of the list that is still in the book finds the book as it says.
      expect(await says(second)).toEqual([]);
      if (second === first) expect(differences(both, await wholeBook(h))).toEqual([]);

      // The later one first, and then nothing holds on to the first.
      await takeItBack(h, two, by);
      expect(await takeBackAs(h, 'owner.one').show(one)).toMatchObject({ stays: [], stops: null });
      await takeItBack(h, one, by);
      expect(await outcomeInList(h, one)).toBe('taken_back');
      expect(differences(base, await wholeBook(h))).toEqual([]);
      if (there !== null) await takeItBack(h, there, by);
      expect(differences(start, await wholeBook(h))).toEqual([]);
    },
    200_000,
  );
});

/*
 * A list between two others says what the first one put right, and a third one says otherwise since.
 * What it says lies under what the third gave, also once the first list was taken back.
 */
describe('what a list between two others says too', () => {
  const FUND = { fund: 'Trial Heron Fund II', sponsor: 'Example Growth Partners' };
  const FUND_OF_POOL = { fund: FUND_FOUR, sponsor: 'Example Growth Partners' };
  const revenue = (revenueLtm: string): GivenRow => ({
    kind: 'quarter',
    values: { company: 'Trial Cedar Holdings', periodEnd: '2024-03-31', revenueLtm },
  });
  const value = (given: string): GivenRow => ({
    kind: 'mark',
    values: { ...HARBOR, asOf: '2024-03-31', value: given },
  });
  const paidIn = (given: string): GivenRow => ({
    kind: 'holding',
    values: { ...HARBOR, asOf: '2024-03-31', paidIn: given },
  });
  /** What is on record, what the first list and the second say of it, and what the third says. */
  const CHANGED: Readonly<Record<string, readonly [GivenRow, GivenRow, GivenRow]>> = {
    'a fact of a fund': [
      { kind: 'fund', values: FUND },
      { kind: 'fund', values: { ...FUND, vintage: '2019' } },
      { kind: 'fund', values: { ...FUND, vintage: '2020' } },
    ],
    'the city of a company': [
      { kind: 'company', values: { company: OSPREY.company, description: 'Makes doors' } },
      { kind: 'company', values: { company: OSPREY.company, headOfficeCity: 'Oslo' } },
      { kind: 'company', values: { company: OSPREY.company, headOfficeCity: 'Lisbon' } },
    ],
    'the sector that a list of holdings gives a company': [
      { kind: 'company', values: { company: 'Sample Harbor Foods', headOfficeCity: 'Oslo' } },
      { kind: 'holding', values: { ...HARBOR, sector: 'sector.industrials' } },
      { kind: 'company', values: { company: 'Sample Harbor Foods', sector: 'sector.software' } },
    ],
    'the vintage that a list of commitments gives a fund': [
      { kind: 'fund', values: { ...FUND_OF_POOL, sizeFinal: '900000000.00' } },
      { kind: 'commitment', values: { ...POOLED, vintage: '2019' } },
      { kind: 'fund', values: { ...FUND_OF_POOL, vintage: '2020' } },
    ],
    'the revenue of a quarter': [revenue('7000000'), revenue('7100000'), revenue('7200000')],
    'the value of a day': [value('3000000.00'), value('3100000.00'), value('3200000.00')],
    'a total of a day': [paidIn('1000000.00'), paidIn('1100000.00'), paidIn('1200000.00')],
  };

  it.each(Object.entries(CHANGED))(
    'is there again once the third is taken back: %s',
    async (_name, [was, said, since]) => {
      const start = await wholeBook(h);
      const before = await load([was], 'what was there');
      const base = await wholeBook(h);
      const more: GivenRow = { kind: 'client', values: { client: 'Trial Client of the first' } };
      const first = await load([said, more], 'the first');
      const second = await load([said], 'the second');
      const third = await load([since], 'the third');

      // The first list goes, but for what the second says too.
      await takeBack(first);
      expect(await outcomeInList(h, first)).toBe('partly_taken_back');
      await takeBack(third);
      expect(await says([said])).toEqual([]);

      await takeBack(second);
      await takeBack(first);
      expect(await outcomeInList(h, first)).toBe('taken_back');
      expect(differences(base, await wholeBook(h))).toEqual([]);
      await takeBack(before);
      expect(differences(start, await wholeBook(h))).toEqual([]);
    },
    200_000,
  );
});

describe('two files about one record', () => {
  // Each held on to the other: the first names what the second changed, and the second names what
  // the first added, so neither could ever be taken back.
  it('lets go of the later one first, and then of the earlier one', async () => {
    const start = await wholeBook(h);
    const opened = {
      ...OSPREY,
      investmentNumber: 'SB-022',
      dealType: 'deal_type.co_invest_equity',
    };
    const one = await load(
      [
        {
          kind: 'holding',
          values: {
            ...opened,
            sponsor: 'Placeholder Capital',
            asOf: '2025-03-31',
            value: '3500000.00',
          },
        },
      ],
      'the first list',
    );
    const between = await wholeBook(h);
    const two = await load(
      [
        {
          kind: 'holding',
          values: {
            ...opened,
            sponsor: 'Sample Ridge Partners',
            entryDate: '2022-06-30',
            asOf: '2025-06-30',
            value: '3500000.00',
          },
        },
      ],
      'the second list',
    );
    // The first came before the second: what it says is no later work on what the second changed.
    expect(await takeBackAs(h, 'owner.one').show(two)).toMatchObject({ stays: [], stops: null });
    expect((await takeBackAs(h, 'owner.one').show(one)).stays).toMatchObject([{ fileId: two }]);

    await takeBack(two);
    expect(differences(between, await wholeBook(h))).toEqual([]);
    await takeBack(one);
    expect(differences(start, await wholeBook(h))).toEqual([]);
  }, 200_000);
});

/*
 * A position that nobody gave a date begins on the earliest day the record knows of it (docs/03,
 * core.investment). When the figure of that day leaves, it begins on the earliest one that stays: a
 * list with a wrong year would else leave its date on an investment that a later list is right about.
 */
describe('the first date known of a position', () => {
  /** When the investment of this number began, and whether anybody said so. */
  const beganOn = async (number: string): Promise<string> => {
    const found = await h.runtime.db.query<{ began: string }>(
      `select entry_date::text || ', ' || entry_date_basis as began from core.investment
        where investment_number = $1 and taken_out_by is null`,
      [number],
    );
    return found[0]?.began ?? 'not on record';
  };
  /** When the commitment of the program to the fund began, and its position with it. */
  const pooledBegan = async (): Promise<string[]> => {
    const found = await h.runtime.db.query<{ of: string; began: string }>(
      `select c.commitment_date::text || ', ' || c.date_basis as of,
          i.entry_date::text || ', ' || i.entry_date_basis as began
         from core.commitment c join core.investment i on i.id = c.position_id
         join core.sponsor_fund f on f.id = c.sponsor_fund_id
        where f.name = 'Placeholder Fund IX' and c.taken_out_by is null`,
    );
    return found.flatMap(({ of, began }) => [of, began]);
  };
  const paid = (date: string, amount: string, of: BookValues = HARBOR): GivenRow => ({
    kind: 'cash_flow',
    sheet: 'Cash flows',
    values: { ...of, flowType: 'flow_type.contribution', date, amount },
  });
  it('is that of the earliest payment that stays', async () => {
    const start = await wholeBook(h);
    expect(await beganOn('SB-002')).toBe('2025-03-31, first_on_record');
    const wrong = await load([paid('2002-02-15', '3500000.00')], 'wrong year');
    expect(await beganOn('SB-002')).toBe('2002-02-15, first_on_record');
    const right = await load(
      [paid('2022-02-15', '3500000.00'), paid('2022-06-30', '100000.00')],
      'right year',
    );
    expect(await beganOn('SB-002')).toBe('2002-02-15, first_on_record');

    expect(await takeBackAs(h, 'owner.one').show(wrong)).toMatchObject({
      stays: [],
      goesBack: [
        {
          title: `Investment: Sample Harbor Foods in ${CO_INVEST}`,
          changes: [{ label: 'Investment date', now: 'Feb 15, 2002', before: 'Feb 15, 2022' }],
        },
      ],
    });
    await takeBack(wrong);
    expect(await beganOn('SB-002')).toBe('2022-02-15, first_on_record');

    await takeBack(right);
    expect(await beganOn('SB-002')).toBe('2025-03-31, first_on_record');
    expect(differences(start, await wholeBook(h))).toEqual([]);
  }, 200_000);

  it('is right also for an investment that the wrong list opened and a later one holds on to', async () => {
    const start = await wholeBook(h);
    const opens: GivenRow = {
      kind: 'holding',
      values: {
        ...OSPREY,
        investmentNumber: 'SB-031',
        sponsor: 'Placeholder Capital',
        dealType: 'deal_type.co_invest_equity',
        asOf: '2025-06-30',
        cost: '3000000.00',
      },
    };
    const wrong = await load([opens, paid('2002-02-15', '3000000.00', OSPREY)], 'wrong year');
    expect(await beganOn('SB-031')).toBe('2002-02-15, first_on_record');
    const right = await load([opens, paid('2022-02-15', '3000000.00', OSPREY)], 'right year');
    await takeBack(wrong);
    expect(await beganOn('SB-031')).toBe('2022-02-15, first_on_record');

    // The date it was given then is nobody's later work: the rest can still be taken back.
    await takeBack(right);
    expect(await takeBackAs(h, 'owner.one').show(wrong)).toMatchObject({ stays: [], stops: null });
    await takeBack(wrong);
    expect(await outcomeInList(h, wrong)).toBe('taken_back');
    expect(differences(start, await wholeBook(h))).toEqual([]);
  }, 200_000);

  it('is that of the commitment and of its position', async () => {
    const start = await wholeBook(h);
    const fund = { vehicle: PROGRAM, fund: 'Placeholder Fund IX' };
    const opens = await load(
      [
        {
          kind: 'commitment',
          values: {
            ...fund,
            sponsor: 'Placeholder Capital',
            committed: '5000000.00',
            asOf: '2025-06-30',
            paidIn: '1000000.00',
            value: '1100000.00',
          },
        },
      ],
      'commitments',
    );
    const wrong = await load([paid('2002-02-15', '1000000.00', fund)], 'wrong year');
    const right = await load([paid('2022-02-15', '1000000.00', fund)], 'right year');
    expect(await pooledBegan()).toEqual(Array(2).fill('2002-02-15, first_on_record'));
    await takeBack(wrong);
    expect(await pooledBegan()).toEqual(Array(2).fill('2022-02-15, first_on_record'));
    await takeBack(right);
    expect(await pooledBegan()).toEqual(Array(2).fill('2025-06-30, first_on_record'));
    await takeBack(opens);
    expect(differences(start, await wholeBook(h))).toEqual([]);
  }, 200_000);

  it('stays once a later list says it is the day it began', async () => {
    const start = await wholeBook(h);
    const first = await load([paid('2022-02-15', '3500000.00')], 'payments');
    const states = await load(
      [{ kind: 'holding', values: { ...HARBOR, entryDate: '2022-02-15' } }],
      'holdings',
    );
    expect(await beganOn('SB-002')).toBe('2022-02-15, stated');
    await takeBack(first);
    expect(await beganOn('SB-002')).toBe('2022-02-15, stated');
    await takeBack(states);
    expect(await beganOn('SB-002')).toBe('2025-03-31, first_on_record');
    expect(differences(start, await wholeBook(h))).toEqual([]);
  }, 200_000);

  it('is known again once a list that gave another date is taken back', async () => {
    const start = await wholeBook(h);
    const states = await load(
      [{ kind: 'holding', values: { ...HARBOR, entryDate: '2020-01-31' } }],
      'holdings',
    );
    const payments = await load([paid('2022-02-15', '3500000.00')], 'payments');
    expect(await beganOn('SB-002')).toBe('2020-01-31, stated');
    await takeBack(states);
    expect(await beganOn('SB-002')).toBe('2022-02-15, first_on_record');
    await takeBack(payments);
    expect(differences(start, await wholeBook(h))).toEqual([]);
  }, 200_000);

  it('stays the one that a later list states when an earlier list that stated another goes', async () => {
    const start = await wholeBook(h);
    const dated = (entryDate: string): GivenRow[] => [
      { kind: 'holding', values: { ...HARBOR, entryDate } },
    ];
    const one = await load(dated('2020-01-31'), 'one date');
    const two = await load(dated('2021-01-31'), 'another date');
    await takeBack(one);
    expect(await beganOn('SB-002')).toBe('2021-01-31, stated');
    await takeBack(two);
    expect(await beganOn('SB-002')).toBe('2025-03-31, first_on_record');
    expect(differences(start, await wholeBook(h))).toEqual([]);
  }, 200_000);

  it('is the day of a list that named the investment and gave no figure of it', async () => {
    const start = await wholeBook(h);
    const names = await load(
      [
        {
          kind: 'holding',
          values: {
            ...OSPREY,
            investmentNumber: 'SB-031',
            sponsor: 'Placeholder Capital',
            dealType: 'deal_type.co_invest_equity',
            asOf: '2024-12-31',
          },
        },
      ],
      'names',
    );
    const values = await load(
      [{ kind: 'mark', values: { ...OSPREY, asOf: '2025-06-30', value: '3200000.00' } }],
      'values',
    );
    const wrong = await load([paid('2002-02-15', '3000000.00', OSPREY)], 'wrong year');
    const right = await load([paid('2022-02-15', '3000000.00', OSPREY)], 'right year');
    await takeBack(wrong);
    expect(await beganOn('SB-031')).toBe('2022-02-15, first_on_record');
    await takeBack(right);
    expect(await beganOn('SB-031')).toBe('2024-12-31, first_on_record');
    await takeBack(values);
    await takeBack(names);
    expect(differences(start, await wholeBook(h))).toEqual([]);
  }, 200_000);
});
