import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  BOOK_NEEDS,
  HELD_BACK,
  commitmentList,
  investmentDetail,
  investmentValueCreation,
  missingData,
  positionSecurities,
  underwritingRead,
} from '@pb/contracts';
import type {
  BookNeed,
  BookValues,
  HeldBack,
  MissingData,
  MissingItem,
  MissingRecord,
} from '@pb/contracts';
import {
  CO_INVEST,
  FUND_FOUR,
  FUND_THREE,
  PROGRAM,
  bookAs,
  effectsOf,
  problemsOf,
  rowsReader,
  takeAndApprove,
} from './book-kit.js';
import type { BookAs, GivenRow } from './book-kit.js';
import { startHarness } from './harness.js';
import type { Harness } from './harness.js';

/*
 * What is missing, held against a list made by hand (docs/04 M1, decision 0041 D17): thirteen
 * investments with every mix of gaps, what each lacks and what that holds back, and three funds.
 * Then the other way round: a figure that a page leaves open for want of a record is named by some
 * gap, so "Nothing is missing" is never said over a dash.
 */

const AS_OF = '2025-06-30';
const Q1 = '2025-03-31';
const YEAR_END = '2024-12-31';
const ENTRY = '2022-05-31';
const ENTRY_QUARTER = '2022-06-30';
const MANAGER = 'Example Growth Partners';
const OTHER_MANAGER = 'Sample Harbor Partners';
const FUND_FIVE = 'Example Growth Partners V';

let h: Harness;
let ops: BookAs;

/* ---- The book ---- */

const FIGURES = {
  revenueLtm: '60000000.00',
  ebitdaLtm: '12000000.00',
  ev: '120000000.00',
  netDebt: '40000000.00',
};
const IN = 'flow_type.contribution';
const BACK = 'flow_type.distribution';

interface Asked {
  /** The words of a schedule beside the names; a sector and a geography unless they say otherwise. */
  facts?: BookValues;
  /** Each payment: the day, the way and the amount. */
  paid?: readonly (readonly [day: string, way: string, amount: string])[];
  /** The company's quarter at entry and the latest one; null for one that is not there. */
  entry?: BookValues | null;
  latest?: BookValues | null;
  more?: readonly GivenRow[];
}

function investment(number: string, company: string, asked: Asked = {}): GivenRow[] {
  const {
    facts = {},
    paid = [[ENTRY, IN, '10000000.00']],
    entry = FIGURES,
    latest = FIGURES,
  } = asked;
  const names = { investmentNumber: number, company, vehicle: CO_INVEST };
  const quarter = (values: BookValues | null, at: BookValues): GivenRow[] =>
    values === null ? [] : [{ kind: 'quarter', values: { ...names, ...values, ...at } }];
  return [
    {
      kind: 'holding',
      values: {
        ...names,
        sponsor: MANAGER,
        dealType: 'deal_type.co_invest_equity',
        sector: 'sector.software',
        geography: 'geography.north_america',
        entryDate: ENTRY,
        asOf: Q1,
        value: '14000000.00',
        ...facts,
      },
    },
    ...paid.map(([date, flowType, amount]): GivenRow => ({
      kind: 'cash_flow',
      values: { ...names, date, flowType, amount },
    })),
    ...quarter(entry, { periodEnd: ENTRY_QUARTER, atEntry: 'true' }),
    ...quarter(latest, { periodEnd: Q1 }),
    ...(asked.more ?? []),
  ];
}

/** A call the statement of March counted before it was paid, and money that came back in between. */
const COUNTED_AHEAD = [
  [ENTRY, IN, '9000000.00'],
  ['2025-04-03', BACK, '1500000.00'],
  ['2025-04-05', IN, '1000000.00'],
] as const;

const book: readonly GivenRow[] = [
  { kind: 'vehicle', values: { vehicle: CO_INVEST, vehicleType: 'vehicle_type.co_invest' } },
  { kind: 'vehicle', values: { vehicle: PROGRAM, vehicleType: 'vehicle_type.primary_program' } },
  // Everything is there.
  ...investment('BK-01', 'Trial Alder Holdings'),
  // A value, and nothing else.
  ...investment('BK-02', 'Trial Birch Clinics', {
    facts: { sponsor: OTHER_MANAGER, entryDate: null, sector: null, geography: null },
    paid: [],
    entry: null,
    latest: null,
  }),
  // Everything but a value.
  ...investment('BK-03', 'Trial Cedar Foods', {
    facts: { value: null, committed: '12000000.00' },
  }),
  // Totals alone, and nobody says since when.
  ...investment('BK-04', 'Trial Dune Logistics', {
    facts: { entryDate: null, paidIn: '10000000.00', distributions: '1000000.00' },
    paid: [],
  }),
  // What was paid in is on record, and what the schedule says came back is not.
  ...investment('BK-05', 'Trial Elder Software', {
    facts: { paidIn: '10000000.00', distributions: '2000000.00' },
  }),
  // Of what was paid in 2,000,000 is not on record.
  ...investment('BK-06', 'Trial Fern Dental', {
    facts: { paidIn: '12000000.00', distributions: '0.00' },
  }),
  // Of each of the two some is not on record.
  ...investment('BK-07', 'Trial Grove Packaging', {
    facts: { paidIn: '12000000.00', distributions: '2000000.00' },
  }),
  // The schedule of December agrees with the record, and a statement of March says more came back.
  ...investment('BK-08', 'Trial Hazel Bakeries', {
    facts: { asOf: YEAR_END, paidIn: '10000000.00', distributions: '0.00', value: '13000000.00' },
    more: [
      {
        kind: 'statement',
        values: {
          investmentNumber: 'BK-08',
          asOf: Q1,
          distributions: '3000000.00',
          value: '14000000.00',
        },
      },
    ],
  }),
  // Every payment is on record, and no day has all that the schedule counts (docs/08 section 18,
  // worked example 10): the IRR comes back with the next statement.
  ...investment('BK-09', 'Trial Iris Optics', {
    facts: { paidIn: '10000000.00', distributions: '0.00' },
    paid: COUNTED_AHEAD,
  }),
  // The same, where the schedule gives what is left at cost and no total: the next value is enough.
  ...investment('BK-10', 'Trial Juniper Media', {
    facts: { cost: '10000000.00' },
    paid: COUNTED_AHEAD,
  }),
  // Sold, and nothing says what was paid for it.
  ...investment('BK-11', 'Trial Kestrel Foods', {
    facts: { value: null, committed: '12000000.00', exitDate: YEAR_END, asOf: '2024-09-30' },
    paid: [[YEAR_END, BACK, '25000000.00']],
    latest: null,
    more: [
      {
        kind: 'quarter',
        values: { investmentNumber: 'BK-11', ...FIGURES, periodEnd: '2024-09-30' },
      },
    ],
  }),
  // A figure short here and there, and a base case nobody has confirmed.
  ...investment('BK-12', 'Trial Linden Labs', {
    facts: { geography: null },
    entry: { ...FIGURES, ev: null },
    latest: { ...FIGURES, revenueLtm: null },
  }),
  // Nothing was paid in by September, as its schedule says. The value of March rests on a payment
  // since that is not on record, and the small one after it is not that.
  ...investment('BK-13', 'Trial Maple Dental', {
    facts: { asOf: '2024-09-30', paidIn: '0.00', distributions: '0.00', value: null },
    paid: [['2025-04-30', IN, '1000000.00']],
    more: [{ kind: 'mark', values: { investmentNumber: 'BK-13', asOf: Q1, value: '14000000.00' } }],
  }),
  // A fund of which a schedule leaves out what came back, and one that says all of it.
  {
    kind: 'commitment',
    values: {
      vehicle: PROGRAM,
      sponsor: MANAGER,
      fund: FUND_FOUR,
      committed: '20000000.00',
      asOf: Q1,
      paidIn: '5000000.00',
      value: '5500000.00',
    },
  },
  {
    kind: 'commitment',
    values: {
      vehicle: PROGRAM,
      sponsor: OTHER_MANAGER,
      fund: FUND_THREE,
      committed: '15000000.00',
      commitmentDate: '2023-01-15',
      asOf: Q1,
      value: '4400000.00',
    },
  },
  {
    kind: 'cash_flow',
    values: {
      vehicle: PROGRAM,
      fund: FUND_THREE,
      date: '2023-02-28',
      flowType: IN,
      amount: '4000000.00',
    },
  },
  // One whose payments are on record as those of BK-09 are, and whose commitment nobody dated.
  {
    kind: 'commitment',
    values: {
      vehicle: PROGRAM,
      sponsor: MANAGER,
      fund: FUND_FIVE,
      committed: '20000000.00',
      asOf: Q1,
      paidIn: '10000000.00',
      distributions: '0.00',
      value: '12000000.00',
    },
  },
  ...COUNTED_AHEAD.map(([date, flowType, amount]): GivenRow => ({
    kind: 'cash_flow',
    values: { vehicle: PROGRAM, fund: FUND_FIVE, date, flowType, amount },
  })),
];
/** Those with a confirmed base case. One more has a draft. */
const WITH_CASE = [1, 3, 4, 5, 6, 7, 8, 9, 10, 13].map((n) => `BK-${String(n).padStart(2, '0')}`);
const DRAFTED = 'BK-12';

/* ---- What each lacks, by hand ---- */

/** Why, what it holds back, and the record that closes it: its kind and the fields to fill in. */
type Lacks = readonly [why: string | null, holdsBack: readonly HeldBack[], record: string | null];
const PAYMENT_IN = 'cash_flow flow_type.contribution: date, amount';
const PAYMENT_BACK = 'cash_flow flow_type.distribution: date, amount';
const NO_QUARTERS: Partial<Record<BookNeed, Lacks>> = {
  quarter: [
    null,
    ['company_figures', 'value_creation'],
    'quarter: periodEnd, revenueLtm, ebitdaLtm, ev, netDebt',
  ],
  entry_quarter: [
    null,
    ['value_creation', 'entry_metrics'],
    'quarter: periodEnd, revenueLtm, ebitdaLtm, ev, netDebt',
  ],
};
const COUNTS_ONE = 'counts one payment made after that day and leaves out another';
/** What is useful, and holds back no other figure. */
const CLASSES: Partial<Record<BookNeed, Lacks>> = {
  securities: [null, ['sale_proceeds'], 'security: securityClass, securityType, sharesHeld, cost'],
};
const TERMS: Partial<Record<BookNeed, Lacks>> = {
  fund_terms: [
    null,
    ['fund_terms'],
    'fund: managementFee, carriedInterest, preferredReturn, investmentPeriodEnd, termEnd, noticeDays',
  ],
};
const NO_CASE: Partial<Record<BookNeed, Lacks>> = {
  base_case: [null, ['plan'], 'base_case: caseDate, plannedExit, exitMultiple, moic, irr'],
};

const BY_HAND: Record<string, Partial<Record<BookNeed, Lacks>>> = {
  'Trial Alder Holdings': CLASSES,
  'Trial Birch Clinics': {
    payments: [
      'No payment is on record on or before the Locked valuation for Mar 31, 2025.',
      ['paid_in', 'received', 'multiple', 'irr', 'holding_period'],
      PAYMENT_IN,
    ],
    entry_date: [
      'The first date on record for it is Mar 31, 2025.',
      ['holding_period', 'vintage', 'earlier_dates'],
      'holding: entryDate',
    ],
    ...NO_QUARTERS,
    ...NO_CASE,
    company: [
      'Neither the sector nor the geography is on record.',
      ['sector', 'geography'],
      'company: sector, geography',
    ],
    ...CLASSES,
  },
  'Trial Cedar Foods': {
    value: [null, ['value', 'multiple', 'irr'], 'mark: asOf, value'],
    ...CLASSES,
  },
  'Trial Dune Logistics': {
    payments: [
      'What was paid in and what was received are known as totals only, from the schedule of Mar 31, 2025.',
      ['irr', 'holding_period'],
      PAYMENT_IN,
    ],
    entry_date: [
      'The first date on record for it is Mar 31, 2025.',
      ['holding_period', 'vintage', 'earlier_dates'],
      'holding: entryDate',
    ],
    ...CLASSES,
  },
  'Trial Elder Software': {
    payments: [
      'What was received is known as a total only, from the schedule of Mar 31, 2025.',
      ['irr'],
      PAYMENT_BACK,
    ],
    ...CLASSES,
  },
  'Trial Fern Dental': {
    payments: [
      'What was paid in is known as a total only, from the schedule of Mar 31, 2025.',
      ['irr'],
      PAYMENT_IN,
    ],
    ...CLASSES,
  },
  'Trial Grove Packaging': {
    payments: [
      'What was paid in and what was received are known as totals only, from the schedule of Mar 31, 2025.',
      ['irr'],
      'cash_flow: date, flowType, amount',
    ],
    ...CLASSES,
  },
  'Trial Hazel Bakeries': {
    payments: [
      'The statement of Mar 31, 2025 says that more was received than is on record.',
      ['received', 'multiple', 'irr'],
      PAYMENT_BACK,
    ],
    ...CLASSES,
  },
  'Trial Iris Optics': {
    value: [
      `The schedule of Mar 31, 2025 ${COUNTS_ONE}: the IRR has to wait for the next statement.`,
      ['irr'],
      'statement: asOf, value, paidIn, distributions',
    ],
    ...CLASSES,
  },
  'Trial Juniper Media': {
    value: [
      `The value for Mar 31, 2025 ${COUNTS_ONE}: the IRR has to wait for the next value.`,
      ['irr'],
      'mark: asOf, value',
    ],
    ...CLASSES,
  },
  // It is sold, so nobody asks what classes of it were held.
  'Trial Kestrel Foods': {
    payments: [
      'No payment is on record before the first money received, on Dec 31, 2024.',
      ['paid_in', 'received', 'multiple', 'irr'],
      PAYMENT_IN,
    ],
    ...NO_CASE,
  },
  'Trial Linden Labs': {
    quarter: [
      'Its quarter to Mar 31, 2025 lacks the revenue.',
      ['company_figures'],
      'quarter: revenueLtm',
    ],
    entry_quarter: [
      'Its quarter at entry to Jun 30, 2022 lacks the enterprise value.',
      ['value_creation', 'entry_metrics'],
      'quarter: ev',
    ],
    base_case: ['A draft of it waits for a second person to confirm it.', ['plan'], null],
    company: ['The geography is not on record.', ['geography'], 'company: geography'],
    ...CLASSES,
  },
  'Trial Maple Dental': {
    payments: [
      'No payment is on record on or before the Locked valuation for Mar 31, 2025.',
      ['paid_in', 'received', 'multiple', 'irr'],
      PAYMENT_IN,
    ],
    ...CLASSES,
  },
  [FUND_FOUR]: {
    payments: [
      'What was paid in is known as a total only, from the schedule of Mar 31, 2025.',
      ['irr', 'holding_period'],
      PAYMENT_IN,
    ],
    received: [
      'The schedule of Mar 31, 2025 does not say what was received.',
      ['received', 'multiple'],
      'commitment: distributions',
    ],
    commitment_date: [
      'The first date on record for it is Mar 31, 2025.',
      ['holding_period', 'earlier_dates'],
      'commitment: commitmentDate',
    ],
    ...TERMS,
  },
  [FUND_THREE]: TERMS,
  [FUND_FIVE]: {
    value: [
      `The schedule of Mar 31, 2025 ${COUNTS_ONE}: the IRR has to wait for the next statement.`,
      ['irr'],
      'statement: asOf, value, paidIn, distributions',
    ],
    commitment_date: [
      'The first date on record for it is May 31, 2022.',
      ['holding_period', 'earlier_dates'],
      'commitment: commitmentDate',
    ],
    ...TERMS,
  },
};

/** How many of the sixteen need each. */
const NEED_IT: Partial<Record<BookNeed, number>> = {
  value: 16,
  payments: 16,
  // Not of the three whose payments are missing, nor of the one a statement contradicts: what is
  // asked of those is the payment.
  received: 12,
  entry_date: 13,
  quarter: 13,
  entry_quarter: 13,
  base_case: 13,
  company: 13,
  commitment_amount: 3,
  commitment_date: 3,
  fund_terms: 3,
  // Of the thirteen one is sold.
  securities: 12,
};
/** The lines those make with what the list says is lacking, but for what is not to be seen. */
const countedByHand = (
  needIt: typeof NEED_IT,
  hidden: readonly string[] = [],
): MissingData['lines'] =>
  BOOK_NEEDS.flatMap((need) => {
    const of = needIt[need];
    const lack = Object.entries(BY_HAND).filter(
      ([name, lacks]) => !hidden.includes(name) && lacks[need] !== undefined,
    );
    return of === undefined ? [] : [{ need, has: of - lack.length, of }];
  });

/** What somebody who has the papers writes into the record that is asked for, or into two like it. */
const FILLED_IN: Record<string, Partial<Record<BookNeed, readonly BookValues[]>>> = {
  'Trial Birch Clinics': {
    payments: [{ date: ENTRY, amount: '10000000.00' }],
    entry_date: [{ entryDate: ENTRY }],
    quarter: [{ periodEnd: Q1, ...FIGURES }],
    entry_quarter: [{ periodEnd: ENTRY_QUARTER, ...FIGURES }],
    company: [{ sector: 'sector.software', geography: 'geography.north_america' }],
  },
  'Trial Cedar Foods': { value: [{ asOf: Q1, value: '14000000.00' }] },
  'Trial Dune Logistics': {
    payments: [
      { date: ENTRY, amount: '10000000.00' },
      { date: YEAR_END, flowType: BACK, amount: '1000000.00' },
    ],
    entry_date: [{ entryDate: ENTRY }],
  },
  'Trial Elder Software': { payments: [{ date: YEAR_END, amount: '2000000.00' }] },
  'Trial Fern Dental': { payments: [{ date: YEAR_END, amount: '2000000.00' }] },
  'Trial Grove Packaging': {
    payments: [IN, BACK].map((flowType) => ({ date: YEAR_END, flowType, amount: '2000000.00' })),
  },
  'Trial Hazel Bakeries': { payments: [{ date: '2025-02-14', amount: '3000000.00' }] },
  'Trial Iris Optics': {
    value: [
      { asOf: AS_OF, value: '13000000.00', paidIn: '10000000.00', distributions: '1500000.00' },
    ],
  },
  'Trial Juniper Media': { value: [{ asOf: AS_OF, value: '13000000.00' }] },
  'Trial Kestrel Foods': { payments: [{ date: ENTRY, amount: '10000000.00' }] },
  'Trial Linden Labs': {
    quarter: [{ revenueLtm: FIGURES.revenueLtm }],
    entry_quarter: [{ ev: FIGURES.ev }],
    company: [{ geography: 'geography.north_america' }],
  },
  'Trial Maple Dental': { payments: [{ date: '2024-10-31', amount: '10000000.00' }] },
  [FUND_FOUR]: {
    payments: [{ date: '2023-02-28', amount: '5000000.00' }],
    received: [{ distributions: '0.00' }],
    commitment_date: [{ commitmentDate: '2023-01-15' }],
  },
  [FUND_FIVE]: {
    value: [
      { asOf: AS_OF, value: '13000000.00', paidIn: '10000000.00', distributions: '1500000.00' },
    ],
    commitment_date: [{ commitmentDate: '2022-01-15' }],
  },
};

/** What is useful is filled in alike for each. A base case waits for a second person then. */
const USEFUL: Partial<Record<BookNeed, readonly BookValues[]>> = {
  base_case: [
    { caseDate: ENTRY, plannedExit: '2027-03-31', exitMultiple: '11', moic: '2.5', irr: '0.2' },
  ],
  fund_terms: [
    {
      managementFee: '0.02',
      carriedInterest: '0.2',
      preferredReturn: '0.08',
      investmentPeriodEnd: '2027-12-31',
      termEnd: '2032-12-31',
      noticeDays: '10',
    },
  ],
  securities: [
    {
      securityClass: 'Series A Preferred',
      securityType: 'security_type.preferred',
      sharesHeld: '500000',
      cost: '10000000.00',
    },
  ],
};

/* ---- What is asked of it ---- */

const get = async (path: string): Promise<unknown> =>
  (
    await h
      .http()
      .get(`/api/v1${path}?asOf=${AS_OF}`)
      .set('authorization', h.as('ops.one'))
      .expect(200)
  ).body;
const missing = async (): Promise<MissingData> => missingData.parse(await get('/data/missing'));
const itemsOf = ({ gaps }: MissingData): { need: BookNeed; item: MissingItem }[] =>
  gaps.flatMap(({ need, items }) => items.map((item) => ({ need, item })));
const lacksOf = ({ why, holdsBack, record }: MissingItem): Lacks => {
  if (record === null) return [why, holdsBack, null];
  const way = record.kind === 'cash_flow' ? (record.values.flowType ?? null) : null;
  return [
    why,
    holdsBack,
    `${record.kind}${way === null ? '' : ` ${way}`}: ${record.missing.join(', ')}`,
  ];
};

/** Of each investment, the figures its pages leave open and those that some gap says are held back. */
async function figuresHeldBack(
  of: MissingData,
): Promise<Record<'open' | 'named', Record<string, HeldBack[]>>> {
  const { items: funds } = commitmentList.parse(await get('/commitments'));
  const rows = await h.runtime.db.query<{ id: string }>('select id from core.investment');
  const [open, named]: [Record<string, HeldBack[]>, Record<string, HeldBack[]>] = [{}, {}];
  for (const { id } of rows) {
    const page = investmentDetail.parse(await get(`/investments/${id}`));
    const { position: created } = investmentValueCreation.parse(
      await get(`/investments/${id}/value-creation`),
    );
    const plan = underwritingRead.parse(await get(`/investments/${id}/underwriting`));
    const fund = funds.find(({ positionId }) => positionId === id);
    // A position in a fund has no classes of ours to tell apart, and no page of them.
    const classes =
      fund === undefined
        ? positionSecurities.parse(await get(`/investments/${id}/securities`)).classes
        : [];
    const current = created?.current;
    const isOpen: Partial<Record<HeldBack, boolean>> = {
      value: page.nav === null,
      paid_in: page.invested === null,
      received: page.distributions === null,
      multiple: page.grossMoic === null,
      irr: page.grossIrr === null,
      holding_period: page.holdingPeriodYears === null,
      ...(fund === undefined
        ? {
            vintage: !page.entryDateKnown,
            earlier_dates: !page.entryDateKnown,
            company_figures: [
              current?.revenueLtm,
              current?.ebitdaLtm,
              current?.ev,
              current?.netDebt,
            ].some((figure) => (figure ?? null) === null),
            value_creation: (created?.bridge ?? null) === null,
            entry_metrics: (created?.entry?.evToEbitda ?? null) === null,
            plan: plan.comparison === null,
            sector: page.sector === null,
            geography: page.geography === null,
            // What is sold has nothing left that a sale would bring.
            sale_proceeds: page.isActive && classes.length === 0,
          }
        : {
            unfunded: fund.unfunded === null,
            fund_terms: Object.values(fund.terms).every((term) => term === null),
          }),
    };
    const name = fund?.sponsorFundName ?? page.companyName;
    open[name] = HELD_BACK.filter((figure) => isOpen[figure] === true);
    // The terms of a fund are the fund's and no position's.
    const held = new Set(
      itemsOf(of).flatMap(({ need, item }) =>
        item.investmentId === id || (need === 'fund_terms' && item.name === name)
          ? item.holdsBack
          : [],
      ),
    );
    // A commitment made before anything was called is no figure of a page.
    if (fund !== undefined) held.delete('earlier_dates');
    named[name] = HELD_BACK.filter((figure) => held.has(figure));
  }
  return { open, named };
}

const send = async (who: string, path: string, body: object): Promise<{ id: string }> =>
  (
    await h
      .http()
      .post(`/api/v1/${path}`)
      .set('authorization', h.as(who))
      .set('idempotency-key', randomUUID())
      .send(body)
      .expect((res) => {
        if (res.status >= 300) throw new Error(JSON.stringify(res.body));
      })
  ).body as { id: string };
async function draftCase(number: string): Promise<string> {
  const [found] = await h.runtime.db.query<{ id: string }>(
    'select id from core.investment where investment_number = $1',
    [number],
  );
  const { id } = await send('deal.one', `investments/${found?.id ?? ''}/underwriting`, {
    caseDate: ENTRY,
    plannedExitDate: '2027-03-31',
    exitMultiple: '11',
    grossMoic: '2.5',
    grossIrr: '0.2',
    sourceNote: 'Made up for a test',
    points: [ENTRY_QUARTER, '2027-03-31'].map((periodEnd, i) => ({
      periodEnd,
      revenueLtm: null,
      ebitdaLtm: ['12000000.00', '20000000.00'][i],
      netDebt: null,
    })),
  });
  return id;
}

let data: MissingData;
beforeAll(async () => {
  h = await startHarness({ emptyBook: true, bookReader: rowsReader });
  ops = bookAs(h, 'ops.one');
  await takeAndApprove(ops, book);
  for (const number of WITH_CASE)
    await send('head.one', `underwriting-cases/${await draftCase(number)}/commands`, {
      command: 'confirm',
    });
  await draftCase(DRAFTED);
  data = await missing();
}, 120_000);
afterAll(async () => {
  await h.close();
});

describe('thirteen investments and three funds with every mix of gaps', () => {
  it('lacks what a list made by hand says each lacks, and nothing else', () => {
    const found: typeof BY_HAND = Object.fromEntries(
      Object.keys(BY_HAND).map((name) => [name, {}]),
    );
    for (const { need, item } of itemsOf(data)) found[item.name]![need] = lacksOf(item);
    expect(found).toEqual(BY_HAND);
  });

  it('counts what the list counts', () => {
    expect(data.lines).toEqual(countedByHand(NEED_IT));
  });

  it('names every figure that a page leaves open, and none that a page shows', async () => {
    const { open, named } = await figuresHeldBack(data);
    expect(named).toEqual(open);
  });
});

describe('for somebody outside a wall', () => {
  /** The same questions while a record is behind a wall that nobody here is inside of. */
  async function behindWall(entity: 'investment' | 'sponsor', id: string): Promise<MissingData> {
    const wall = randomUUID();
    const { db } = h.runtime;
    await db.query(`insert into core.wall (id, name) values ($1, 'Test wall')`, [wall]);
    await db.query(
      'insert into core.walled_record (wall_id, entity, entity_id) values ($1, $2, $3)',
      [wall, entity, id],
    );
    try {
      return await missing();
    } finally {
      await db.query('delete from core.walled_record where wall_id = $1', [wall]);
      await db.query('delete from core.wall where id = $1', [wall]);
    }
  }
  const byNeed = (all: MissingData): object[] =>
    BOOK_NEEDS.flatMap((need) => itemsOf(all).filter((one) => one.need === need));
  const COMPANY = {
    entry_date: 12,
    quarter: 12,
    entry_quarter: 12,
    base_case: 12,
    company: 12,
    securities: 11,
  };
  const FUND = { commitment_amount: 2, commitment_date: 2, fund_terms: 2 };

  it.each([
    {
      what: 'an investment',
      entity: 'investment' as const,
      sql: `select id from core.investment where investment_number = 'BK-07'`,
      hidden: ['Trial Grove Packaging'],
      needIt: { ...NEED_IT, ...COMPANY, value: 15, payments: 15, received: 11 },
    },
    {
      what: 'our position in a fund',
      entity: 'investment' as const,
      sql: `select c.position_id as id from core.commitment c
            join core.sponsor_fund f on f.id = c.sponsor_fund_id where f.name = '${FUND_FOUR}'`,
      hidden: [FUND_FOUR],
      needIt: { ...NEED_IT, ...FUND, value: 15, payments: 15, received: 11 },
    },
    {
      what: 'a manager, with an investment and a fund of its',
      entity: 'sponsor' as const,
      sql: `select id from core.sponsor where name = '${OTHER_MANAGER}'`,
      hidden: ['Trial Birch Clinics', FUND_THREE],
      needIt: { ...NEED_IT, ...COMPANY, ...FUND, value: 14, payments: 14, received: 11 },
    },
  ])('has no word of $what, in no count and no gap', async ({ entity, sql, hidden, needIt }) => {
    const [{ id }] = (await h.runtime.db.query<{ id: string }>(sql)) as [{ id: string }];
    const outside = await behindWall(entity, id);
    expect(outside.lines).toEqual(countedByHand(needIt, hidden));
    const seen = (all: MissingData): MissingData => ({
      ...all,
      gaps: all.gaps.map((gap) => ({
        ...gap,
        items: gap.items.filter(({ name }) => !hidden.includes(name)),
      })),
    });
    expect(byNeed(outside)).toEqual(byNeed(seen(data)));
    const gone = itemsOf(data).filter(({ item }) => hidden.includes(item.name));
    const words = JSON.stringify(outside);
    for (const trace of [
      id,
      ...hidden,
      ...gone.flatMap(({ item }) => [item.investmentId, item.commitmentId, item.number]),
      ...(entity === 'sponsor' ? [OTHER_MANAGER] : []),
    ])
      if (trace !== null) expect(words).not.toContain(trace);
  });
});

describe('the records that close them', () => {
  const recordsOf = (): MissingRecord[] =>
    itemsOf(data).flatMap(({ item: { record } }) => record ?? []);
  const given = (values: BookValues): BookValues =>
    Object.fromEntries(Object.entries(values).filter(([, value]) => value !== null));

  it('hold everything their form asks for but what is missing', () => {
    const fund = recordsOf().find(
      ({ kind, missing: open }) => kind === 'commitment' && open.includes('distributions'),
    );
    // A schedule says what was paid in, and not again what was committed.
    expect(fund?.values).toMatchObject({
      fund: FUND_FOUR,
      committed: '20000000.00',
      asOf: Q1,
      paidIn: '5000000.00',
      distributions: null,
    });
  });

  it('change nothing when they are added again as they are', async () => {
    const whole = recordsOf().filter(
      ({ id, values }) => id !== null || (values.asOf ?? values.date ?? null) !== null,
    );
    const { rows } = await ops.read(
      whole.map(({ kind, values }) => ({ kind, values: given(values) })),
    );
    expect(problemsOf(rows)).toEqual([]);
    expect(effectsOf(rows)).toEqual(whole.map(() => 'unchanged'));
  });

  it('bring back what they are said to hold: the day of a commitment its holding period alone', async () => {
    const dated = itemsOf(data).filter(({ need }) => need === 'commitment_date');
    await takeAndApprove(
      ops,
      dated.map(({ item: { name, record } }): GivenRow => ({
        kind: 'commitment',
        values: given({ ...record?.values, ...FILLED_IN[name]!.commitment_date![0] }),
      })),
    );
    const { open } = await figuresHeldBack(await missing());
    expect([open[FUND_FOUR], open[FUND_FIVE]]).toEqual([
      ['received', 'multiple', 'irr', 'fund_terms'],
      ['irr', 'fund_terms'],
    ]);
  });

  it('close each of them once they are filled in, and leave no figure open but by a base case', async () => {
    const rows = itemsOf(data).flatMap(({ need, item: { name, record } }): GivenRow[] =>
      record === null
        ? []
        : (FILLED_IN[name]?.[need] ?? USEFUL[need])!.map((filled) => {
            const values = { ...record.values, ...filled };
            // Every field that is asked for is one somebody can fill in, and nothing else is needed.
            expect(Object.keys(filled).sort(), `${name} ${need}`).toEqual(
              expect.arrayContaining([...record.missing].sort()),
            );
            return { kind: record.kind, values: given(values) };
          }),
    );
    // The payments that were there already are not on the sheet: they are to stay as they are.
    const besides = (await ops.read(rows)).rows
      .flatMap(({ findings }) => findings)
      .filter(({ code }) => code === 'left_out_of_sheet');
    expect(besides).toHaveLength(4);
    for (const { message } of besides)
      expect(message).toContain('still counts, which is right if this sheet only adds');
    await takeAndApprove(ops, rows);
    const now = await missing();
    expect(itemsOf(now).map(({ need, item }) => [need, item.name])).toEqual(
      ['Trial Birch Clinics', 'Trial Kestrel Foods', 'Trial Linden Labs'].map((name) => [
        'base_case',
        name,
      ]),
    );
    const { open, named } = await figuresHeldBack(now);
    expect(named).toEqual(open);
    expect(Object.values(open).flat()).toEqual(['plan', 'plan', 'plan']);
  });
});
