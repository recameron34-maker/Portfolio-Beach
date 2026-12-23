import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  BOOK_NEEDS,
  commitmentList,
  investmentDetail,
  investmentPage,
  investmentValueCreation,
  missingData,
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
import { bookFieldsOf } from '@pb/validation';
import {
  CLIENT,
  CLIENT_FUND,
  CO_INVEST,
  CO_INVEST_TWO,
  FUND_FOUR,
  PROGRAM,
  bookAs,
  changesOf,
  confirmCases,
  effectsOf,
  eventsOf,
  problemsOf,
  rowsReader,
  takeAndApprove,
} from './book-kit.js';
import type { BookAs, GivenRow } from './book-kit.js';
import { startHarness } from './harness.js';
import type { Harness } from './harness.js';

/*
 * What is missing (docs/04 M1, decision 0041 D17): a book in which each position lacks one thing
 * and has the rest, so that each count and each gap can be told apart. Every gap is what a figure
 * could not be worked out for, every record it names closes it, and nothing of it is there for a
 * person who may not see the position.
 */

const AS_OF = '2025-06-30';
const Q1 = '2025-03-31';
const ENTRY = '2022-05-31';
const ENTRY_QUARTER = '2022-06-30';
const FUND_FIVE = 'Example Growth Partners V';
const ORCHARD = 'Sample Orchard Fund I';
const FOUNDATION = 'Sample Foundation';
const MANAGER = 'Example Growth Partners';

let h: Harness;
let ops: BookAs;
const INSIDER = 'ops.inside';
const INSIDER_ID = randomUUID();

/* ---- The book ---- */

/** The parts a position is whole with. */
type Part = 'date' | 'payment' | 'value' | 'entry' | 'quarter';

const FIGURES = {
  revenueLtm: '60000000.00',
  ebitdaLtm: '12000000.00',
  ev: '120000000.00',
  netDebt: '40000000.00',
};

/** A position with everything it needs but for what is left out, and with what is given on top. */
function position(
  number: string,
  company: string,
  { without = [], facts = {}, figures = FIGURES }: Partial<Whole> = {},
): GivenRow[] {
  const has = (part: Part): boolean => !without.includes(part);
  const names = { investmentNumber: number, company, vehicle: CO_INVEST };
  return [
    {
      kind: 'holding',
      values: {
        ...names,
        sponsor: MANAGER,
        dealType: 'deal_type.co_invest_equity',
        sector: 'sector.software',
        geography: 'geography.north_america',
        asOf: Q1,
        ...(has('date') ? { entryDate: ENTRY } : {}),
        ...(has('value') ? { value: '15000000.00' } : { committed: '12000000.00' }),
        ...facts,
      },
    },
    ...(has('payment')
      ? [
          {
            kind: 'cash_flow' as const,
            values: {
              ...names,
              date: ENTRY,
              flowType: 'flow_type.contribution',
              amount: '10000000.00',
            },
          },
        ]
      : []),
    ...(has('entry')
      ? [
          {
            kind: 'quarter' as const,
            values: { ...names, periodEnd: ENTRY_QUARTER, ...FIGURES, atEntry: 'true' },
          },
        ]
      : []),
    ...(has('quarter')
      ? [{ kind: 'quarter' as const, values: { ...names, periodEnd: Q1, ...figures } }]
      : []),
  ];
}
interface Whole {
  without: readonly Part[];
  facts: BookValues;
  figures: BookValues;
}

const PROGRAM_FUND = { vehicle: PROGRAM, sponsor: MANAGER };
const call = (values: BookValues): GivenRow => ({
  kind: 'cash_flow',
  values: { vehicle: PROGRAM, flowType: 'flow_type.contribution', ...values },
});

const book: readonly GivenRow[] = [
  {
    kind: 'vehicle',
    values: {
      vehicle: CO_INVEST,
      vehicleType: 'vehicle_type.co_invest',
      finalCloseDate: '2022-12-15',
    },
  },
  { kind: 'vehicle', values: { vehicle: CO_INVEST_TWO, vehicleType: 'vehicle_type.co_invest' } },
  {
    kind: 'vehicle',
    values: {
      vehicle: PROGRAM,
      vehicleType: 'vehicle_type.primary_program',
      finalCloseDate: '2026-03-31',
    },
  },
  // The one that is whole: nobody gives its date, and its first payment says when it was bought.
  ...position('MI-001', 'Trial Alder Holdings', { without: ['date'] }),
  ...position('MI-002', 'Trial Birch Clinics', { without: ['value'] }),
  ...position('MI-003', 'Trial Cedar Foods', { without: ['payment'] }),
  ...position('MI-004', 'Trial Dune Logistics', {
    without: ['payment'],
    facts: { cost: '9000000.00', paidIn: '10000000.00', distributions: '1000000.00' },
  }),
  ...position('MI-005', 'Trial Elder Software', {
    without: ['payment'],
    facts: { paidIn: '10000000.00' },
  }),
  // Its schedule gives totals and no date, as many do.
  ...position('MI-006', 'Trial Fern Dental', {
    without: ['date', 'payment'],
    facts: { paidIn: '10000000.00', distributions: '0.00' },
  }),
  ...position('MI-007', 'Trial Grove Packaging', { without: ['quarter'] }),
  ...position('MI-008', 'Trial Hazel Bakeries', { without: ['entry'] }),
  ...position('MI-009', 'Trial Iris Optics', { figures: { ...FIGURES, netDebt: null } }),
  ...position('MI-010', 'Trial Juniper Media'),
  ...position('MI-011', 'Trial Kestrel Foods'),
  ...position('MI-012', 'Trial Linden Labs', { facts: { sector: null } }),
  // A fund with everything, one whose date nobody gives, and two accounts of a client's own.
  { kind: 'fund', values: { fund: FUND_FOUR, sponsor: MANAGER, termEnd: '2033-01-15' } },
  // The days to pay a call say nothing of what a fund charges: it is asked for its terms all the same.
  { kind: 'fund', values: { fund: FUND_FIVE, sponsor: MANAGER, noticeDays: '10' } },
  {
    kind: 'commitment',
    values: {
      ...PROGRAM_FUND,
      fund: FUND_FOUR,
      committed: '20000000.00',
      commitmentDate: '2023-01-15',
      asOf: Q1,
      value: '5500000.00',
    },
  },
  call({ fund: FUND_FOUR, date: '2023-02-28', amount: '5000000.00' }),
  {
    kind: 'commitment',
    values: {
      ...PROGRAM_FUND,
      fund: FUND_FIVE,
      committed: '15000000.00',
      asOf: Q1,
      value: '1100000.00',
    },
  },
  call({ fund: FUND_FIVE, date: '2024-03-15', amount: '1000000.00' }),
  {
    kind: 'commitment',
    values: {
      ...PROGRAM_FUND,
      sponsor: 'Sample Harvest Partners',
      fund: CLIENT_FUND,
      client: CLIENT,
      committed: '10000000.00',
      commitmentDate: '2023-02-28',
    },
  },
  {
    kind: 'commitment',
    values: {
      ...PROGRAM_FUND,
      sponsor: 'Sample Orchard Partners',
      fund: ORCHARD,
      client: CLIENT,
      committed: '8000000.00',
      commitmentDate: '2023-06-30',
    },
  },
  call({ fund: ORCHARD, client: CLIENT, date: '2023-09-29', amount: '2000000.00' }),
  ...[
    { client: CLIENT, vehicle: CO_INVEST },
    { client: FOUNDATION, vehicle: CO_INVEST, ownership: '0.25' },
    { client: CLIENT, vehicle: CO_INVEST_TWO },
    { client: CLIENT, vehicle: PROGRAM },
  ].map((values): GivenRow => ({
    kind: 'client_commitment',
    values: { committed: '25000000.00', commitmentDate: '2022-06-30', ...values },
  })),
];

/** The positions that have a confirmed base case, and the one whose case waits for its second person. */
const WITH_CASE = [1, 2, 3, 4, 5, 6, 7, 8, 9, 12].map((n) => `MI-${String(n).padStart(3, '0')}`);
const CASE_DRAFTED = 'MI-011';

/* ---- What is asked of it ---- */

const get = async (path: string, who = 'ops.one', asOf = AS_OF): Promise<unknown> =>
  (
    await h
      .http()
      .get(`/api/v1${path}${path.includes('?') ? '&' : '?'}asOf=${asOf}`)
      .set('authorization', h.as(who))
      .expect(200)
  ).body;
const missing = async (who?: string, asOf?: string): Promise<MissingData> =>
  missingData.parse(await get('/data/missing', who, asOf));

const idOf = async (number: string): Promise<string> =>
  (
    await h.runtime.db.query<{ id: string }>(
      'select id from core.investment where investment_number = $1',
      [number],
    )
  )[0]?.id ?? '';

/** Every line as "38 of 40". */
const countsOf = ({ lines }: MissingData): Partial<Record<BookNeed, string>> =>
  Object.fromEntries(lines.map(({ need, has, of }) => [need, `${has} of ${of}`]));
const itemsOf = ({ gaps }: MissingData, need: BookNeed): MissingItem[] =>
  gaps.find((gap) => gap.need === need)?.items ?? [];
const itemOf = (data: MissingData, need: BookNeed, name: string): MissingItem => {
  const found = itemsOf(data, need).find((item) => item.name === name);
  if (found === undefined) throw new Error(`${need} of ${name} is not among the gaps`);
  return found;
};
const needsOf = ({ gaps }: MissingData, name: string): BookNeed[] =>
  gaps.filter(({ items }) => items.some((item) => item.name === name)).map(({ need }) => need);
/** What is known of a record, as a row of the workbook gives it: a blank cell gives nothing. */
const knownOf = ({ values }: MissingRecord): BookValues =>
  Object.fromEntries(Object.entries(values).filter(([, value]) => value !== null));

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
const confirmCase = (id: string): Promise<unknown> =>
  send('head.one', `underwriting-cases/${id}/commands`, { command: 'confirm' });
async function draftCase(number: string): Promise<string> {
  const { id } = await send('deal.one', `investments/${await idOf(number)}/underwriting`, {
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

beforeAll(async () => {
  h = await startHarness({
    emptyBook: true,
    bookReader: rowsReader,
    extraUsers: () => [
      {
        id: INSIDER_ID,
        externalId: INSIDER,
        displayName: 'Test inside',
        email: 'inside@portfolio-beach.example',
        roles: ['operations' as const],
        clientIds: [],
      },
    ],
  });
  ops = bookAs(h, 'ops.one');
}, 60_000);
afterAll(async () => {
  await h.close();
});

describe('a book with nothing in it', () => {
  it('has nothing to say of any need, and says so by leaving every line out', async () => {
    expect(await missing()).toEqual({ asOf: AS_OF, lines: [], gaps: [] });
  });
});

describe('a book with one position of each gap', () => {
  let data: MissingData;
  beforeAll(async () => {
    await takeAndApprove(ops, book);
    for (const number of WITH_CASE) await confirmCase(await draftCase(number));
    await draftCase(CASE_DRAFTED);
    data = await missing();
  }, 90_000);

  it('counts what has each thing, of what needs it', () => {
    expect(countsOf(data)).toEqual({
      // Twelve companies, two funds and the two accounts of a client's own.
      value: '13 of 16',
      payments: '11 of 16',
      // The two nobody knows the payments of are counted there and not here.
      received: '13 of 14',
      entry_date: '11 of 12',
      quarter: '10 of 12',
      entry_quarter: '11 of 12',
      company: '11 of 12',
      commitment_amount: '4 of 4',
      commitment_date: '3 of 4',
      // The program closes for good next year: until then no share of it is final.
      client_share: '1 of 3',
      base_case: '10 of 12',
      // One term is enough: what a fund's documents leave out nobody can add.
      fund_terms: '1 of 4',
      securities: '0 of 12',
    });
    expect(data.lines.map(({ need }) => need)).toEqual(BOOK_NEEDS);
    for (const line of data.lines)
      expect(itemsOf(data, line.need), line.need).toHaveLength(line.of - line.has);
  });

  it('puts first the gap that holds back most, and in it the position that lacks most; last what is only useful', () => {
    expect(data.gaps.map(({ need }) => need)).toEqual([
      'payments',
      'value',
      'quarter',
      'entry_date',
      'received',
      'entry_quarter',
      'client_share',
      'company',
      'commitment_date',
      // Only useful, so they come last however many lack them: twelve positions here, three funds
      // and two positions.
      'securities',
      'fund_terms',
      'base_case',
    ]);
    expect(itemsOf(data, 'payments').map(({ name }) => name)).toEqual([
      CLIENT_FUND,
      'Trial Cedar Foods',
      'Trial Fern Dental',
      'Trial Dune Logistics',
      'Trial Elder Software',
    ]);
    for (const { need, holdsBack, items } of data.gaps)
      expect(new Set(items.flatMap((item) => item.holdsBack)), need).toEqual(new Set(holdsBack));
  });

  const co = (number: string, company: string): BookValues => ({
    investmentNumber: number,
    company,
    vehicle: CO_INVEST,
  });
  const at = { vehicleName: CO_INVEST, clientName: null, commitmentId: null, since: ENTRY };
  const MARK_WORDS = 'No payment is on record on or before the Locked valuation for Mar 31, 2025.';

  it('names a value that nobody gave, with the form of a value filled in but for it', () => {
    expect(itemOf(data, 'value', 'Trial Birch Clinics')).toMatchObject({
      ...at,
      number: 'MI-002',
      why: null,
      holdsBack: ['value', 'multiple', 'irr'],
      record: {
        kind: 'mark',
        id: null,
        values: { ...co('MI-002', 'Trial Birch Clinics'), currency: 'USD', asOf: null },
        missing: ['asOf', 'value'],
      },
    });
    // A client's own account has no mark of ours: a statement gives its value, and what was paid
    // in and received too where nothing says that.
    expect(itemOf(data, 'value', CLIENT_FUND).record).toMatchObject({
      kind: 'statement',
      missing: ['asOf', 'value', 'paidIn', 'distributions'],
    });
    expect(itemOf(data, 'value', ORCHARD)).toMatchObject({
      investmentId: null,
      number: null,
      vehicleName: PROGRAM,
      clientName: CLIENT,
      since: '2023-06-30',
      record: {
        kind: 'statement',
        id: null,
        values: { fund: ORCHARD, vehicle: PROGRAM, client: CLIENT, currency: 'USD' },
        missing: ['asOf', 'value'],
      },
    });
  });

  it('names the payments that are not on record, and what shows it', () => {
    expect(itemOf(data, 'payments', 'Trial Cedar Foods')).toMatchObject({
      ...at,
      why: MARK_WORDS,
      holdsBack: ['paid_in', 'received', 'multiple', 'irr'],
      record: {
        kind: 'cash_flow',
        id: null,
        values: {
          ...co('MI-003', 'Trial Cedar Foods'),
          flowType: 'flow_type.contribution',
          currency: 'USD',
          date: null,
          amount: null,
        },
        missing: ['date', 'amount'],
      },
    });
    expect(itemOf(data, 'payments', 'Trial Dune Logistics')).toMatchObject({
      why: 'What was paid in and what was received are known as totals only, from the schedule of Mar 31, 2025.',
      holdsBack: ['irr'],
    });
    // The first of them would say when it was bought, which nobody has said either.
    expect(itemOf(data, 'payments', 'Trial Fern Dental')).toMatchObject({
      since: null,
      holdsBack: ['irr', 'holding_period'],
    });
    expect(itemOf(data, 'payments', CLIENT_FUND)).toMatchObject({
      clientName: CLIENT,
      why: 'No payment is on record.',
      holdsBack: ['paid_in', 'received', 'multiple', 'irr', 'unfunded'],
      record: {
        kind: 'cash_flow',
        values: { fund: CLIENT_FUND, vehicle: PROGRAM, client: CLIENT },
      },
    });
  });

  it('asks for what was received where a schedule leaves it out, on the date of the schedule', () => {
    expect(itemOf(data, 'received', 'Trial Elder Software')).toMatchObject({
      why: 'The schedule of Mar 31, 2025 does not say what was received.',
      holdsBack: ['received', 'multiple'],
      record: {
        kind: 'holding',
        id: null,
        values: {
          ...co('MI-005', 'Trial Elder Software'),
          sponsor: MANAGER,
          entryDate: ENTRY,
          asOf: Q1,
          paidIn: '10000000.00',
          value: '15000000.00',
          distributions: null,
        },
        missing: ['distributions'],
      },
    });
  });

  it('asks when an investment was made where neither a person nor the first payment says it', async () => {
    expect(itemOf(data, 'entry_date', 'Trial Fern Dental')).toMatchObject({
      investmentId: await idOf('MI-006'),
      since: null,
      why: 'The first date on record for it is Mar 31, 2025.',
      holdsBack: ['holding_period', 'vintage', 'earlier_dates'],
      record: {
        kind: 'holding',
        id: await idOf('MI-006'),
        values: { ...co('MI-006', 'Trial Fern Dental'), entryDate: null, value: '15000000.00' },
        missing: ['entryDate'],
      },
    });
    // Every payment of this one is on record, and the first was made the day it was bought
    // (docs/08 rule 18.8). A commitment is another matter: it is made before anything is called.
    expect(needsOf(data, 'Trial Alder Holdings')).toEqual(['securities']);
    expect(itemOf(data, 'commitment_date', FUND_FIVE)).toMatchObject({
      why: 'The first date on record for it is Mar 15, 2024.',
      holdsBack: ['earlier_dates'],
      record: { kind: 'commitment', values: { commitmentDate: null }, missing: ['commitmentDate'] },
    });
  });

  it("asks for the company's quarters: the latest, the one at entry, and what one of them lacks", () => {
    expect(itemOf(data, 'quarter', 'Trial Grove Packaging')).toMatchObject({
      why: 'Only its quarter at entry is on record.',
      holdsBack: ['company_figures', 'value_creation', 'plan'],
      record: {
        kind: 'quarter',
        id: null,
        values: { ...co('MI-007', 'Trial Grove Packaging'), periodEnd: null, atEntry: null },
        missing: ['periodEnd', 'revenueLtm', 'ebitdaLtm', 'ev', 'netDebt'],
      },
    });
    expect(itemOf(data, 'quarter', 'Trial Iris Optics')).toMatchObject({
      why: 'Its quarter to Mar 31, 2025 lacks the net debt.',
      holdsBack: ['company_figures', 'value_creation', 'plan'],
      record: {
        kind: 'quarter',
        id: expect.any(String),
        values: { periodEnd: Q1, ev: '120000000.00', netDebt: null },
        missing: ['netDebt'],
      },
    });
    expect(itemOf(data, 'entry_quarter', 'Trial Hazel Bakeries')).toMatchObject({
      why: null,
      holdsBack: ['value_creation', 'entry_metrics'],
      record: {
        kind: 'quarter',
        id: null,
        values: { ...co('MI-008', 'Trial Hazel Bakeries'), periodEnd: null, atEntry: 'true' },
      },
    });
  });

  it('asks for a base case that is not there, and says of one that waits that nothing is to be added', () => {
    expect(itemOf(data, 'base_case', 'Trial Juniper Media')).toMatchObject({
      why: null,
      holdsBack: ['plan'],
      record: {
        kind: 'base_case',
        id: null,
        values: { ...co('MI-010', 'Trial Juniper Media'), currency: 'USD', caseDate: null },
        missing: ['caseDate', 'plannedExit', 'exitMultiple', 'moic', 'irr'],
      },
    });
    expect(itemOf(data, 'base_case', 'Trial Kestrel Foods')).toMatchObject({
      why: 'A draft of it waits for a second person to confirm it.',
      record: null,
    });
  });

  it('asks for the terms of a fund that has none of them on record, once for each fund', () => {
    expect(itemsOf(data, 'fund_terms').map(({ name }) => name)).toEqual([
      FUND_FIVE,
      CLIENT_FUND,
      ORCHARD,
    ]);
    expect(itemOf(data, 'fund_terms', FUND_FIVE)).toEqual({
      investmentId: null,
      commitmentId: null,
      number: null,
      name: FUND_FIVE,
      vehicleName: PROGRAM,
      clientName: null,
      since: null,
      why: null,
      holdsBack: ['fund_terms'],
      record: {
        kind: 'fund',
        id: expect.any(String),
        values: expect.objectContaining({ fund: FUND_FIVE, sponsor: MANAGER, termEnd: null }),
        missing: [
          'managementFee',
          'carriedInterest',
          'preferredReturn',
          'investmentPeriodEnd',
          'termEnd',
          'noticeDays',
        ],
      },
    });
  });

  it('asks for the sector of the company, and for the share of a client once a vehicle has closed', () => {
    expect(itemOf(data, 'company', 'Trial Linden Labs')).toMatchObject({
      why: 'The sector is not on record.',
      holdsBack: ['sector'],
      record: {
        kind: 'company',
        id: expect.any(String),
        values: {
          company: 'Trial Linden Labs',
          sector: null,
          geography: 'geography.north_america',
        },
        missing: ['sector'],
      },
    });
    expect(
      itemsOf(data, 'client_share').map(({ name, vehicleName, why, record }) => ({
        name,
        vehicleName,
        why,
        missing: record?.missing,
      })),
    ).toEqual([
      {
        name: CLIENT,
        vehicleName: CO_INVEST,
        why: 'The final close was on Dec 15, 2022.',
        missing: ['ownership'],
      },
      {
        name: CLIENT,
        vehicleName: CO_INVEST_TWO,
        why: 'No final close of the vehicle is on record.',
        missing: ['ownership'],
      },
    ]);
  });

  it('names a company none of whose classes is on record, with the form of a class', () => {
    expect(itemOf(data, 'securities', 'Trial Juniper Media')).toMatchObject({
      ...at,
      number: 'MI-010',
      why: null,
      holdsBack: ['sale_proceeds'],
      record: {
        kind: 'security',
        id: null,
        values: {
          ...co('MI-010', 'Trial Juniper Media'),
          currency: 'USD',
          securityClass: null,
          termsFrom: null,
          issuePrice: null,
        },
        missing: ['securityClass', 'securityType', 'sharesHeld', 'cost'],
      },
    });
    // A fund and a client's own account have no shares of ours to tell apart.
    expect(itemsOf(data, 'securities').map(({ commitmentId }) => commitmentId)).toEqual(
      Array.from({ length: 12 }, () => null),
    );
  });

  it('fills in every field of a record that is known, and nothing that is missing', () => {
    for (const { need, items } of data.gaps)
      for (const { name, record } of items) {
        if (record === null) continue;
        expect(Object.keys(record.values), `${need} of ${name}`).toEqual(
          bookFieldsOf(record.kind).map(({ key }) => key),
        );
        for (const key of record.missing) expect(record.values[key], `${name}: ${key}`).toBeNull();
      }
  });

  it('says of no figure that it is held back while a page shows it', async () => {
    const rows = commitmentList.parse(await get('/commitments')).items;
    for (const { need, items } of data.gaps)
      for (const { investmentId, commitmentId, name, holdsBack } of items) {
        const lacks = (...figures: unknown[]): boolean => figures.every((one) => one === null);
        const shown: Partial<Record<HeldBack, () => boolean>> = {};
        if (investmentId !== null) {
          const page = investmentDetail.parse(await get(`/investments/${investmentId}`));
          const { position: created } = investmentValueCreation.parse(
            await get(`/investments/${investmentId}/value-creation`),
          );
          const plan = underwritingRead.parse(
            await get(`/investments/${investmentId}/underwriting`),
          );
          Object.assign(shown, {
            value: () => lacks(page.nav),
            paid_in: () => lacks(page.invested),
            received: () => lacks(page.distributions),
            multiple: () => lacks(page.grossMoic),
            irr: () => lacks(page.grossIrr),
            holding_period: () => lacks(page.holdingPeriodYears),
            company_figures: () => {
              const quarter = created?.current ?? null;
              return (
                quarter === null ||
                [quarter.revenueLtm, quarter.ebitdaLtm, quarter.ev, quarter.netDebt].includes(null)
              );
            },
            value_creation: () => lacks(created?.bridge ?? null),
            entry_metrics: () => lacks(created?.entry?.evToEbitda ?? null),
            plan: () =>
              plan.comparison === null || plan.comparison.metrics.some((m) => m.actual === null),
            sector: () => lacks(page.sector),
            geography: () => lacks(page.geography),
            sale_proceeds: () => page.heldAs?.length === 0,
          });
        } else if (commitmentId !== null) {
          const row = rows.find((one) => one.id === commitmentId)!;
          Object.assign(shown, {
            value: () => lacks(row.nav),
            paid_in: () => lacks(row.called),
            received: () => lacks(row.distributed),
            multiple: () => lacks(row.tvpi),
            irr: () => lacks(row.irr),
            unfunded: () => lacks(row.unfunded),
          });
        }
        for (const one of holdsBack)
          expect(shown[one]?.() ?? true, `${need} of ${name}: ${one}`).toBe(true);
      }
  });

  it('writes down who asked, and that a client was in the answer', async () => {
    const reads = async (who: string): Promise<string[]> => {
      const requestId = `req-missing-${who}`;
      await h
        .http()
        .get('/api/v1/data/missing')
        .set('authorization', h.as(who))
        .set('x-request-id', requestId)
        .expect(200);
      const events = await h.runtime.db.query<{ what: string }>(
        `select action || ' ' || entity as what from audit.event where request_id = $1`,
        [requestId],
      );
      return events.map(({ what }) => what).sort();
    };
    expect(await reads('ops.one')).toEqual([
      'client.read core.client',
      'commitment.read core.commitment',
      'missing.read core.investment',
    ]);
    expect(await reads('viewer.one')).toEqual(['missing.read core.investment']);
  });
});

describe('what each person is told', () => {
  it("leaves a client's own account and share out for a person without that client", async () => {
    const data = await missing('viewer.one');
    expect(countsOf(data)).toMatchObject({
      value: '13 of 14',
      commitment_date: '1 of 2',
      fund_terms: '1 of 2',
    });
    expect(countsOf(data).client_share).toBeUndefined();
    // Nor is a person who reads no classes told that there are none.
    expect(countsOf(data).securities).toBeUndefined();
    const words = JSON.stringify(data);
    for (const name of [CLIENT, FOUNDATION, CLIENT_FUND, ORCHARD])
      expect(words).not.toContain(name);
  });

  it('counts and names no position behind a wall the person is outside of', async () => {
    const wall = randomUUID();
    const walled = await idOf('MI-003');
    await h.runtime.db.query(`insert into core.wall (id, name) values ($1, 'Test wall')`, [wall]);
    await h.runtime.db.query(`insert into core.wall_member (wall_id, user_id) values ($1, $2)`, [
      wall,
      INSIDER_ID,
    ]);
    await h.runtime.db.query(
      `insert into core.walled_record (wall_id, entity, entity_id) values ($1, 'investment', $2)`,
      [wall, walled],
    );
    try {
      const outside = await missing();
      expect(countsOf(outside)).toMatchObject({
        value: '12 of 15',
        payments: '11 of 15',
        entry_date: '10 of 11',
        base_case: '9 of 11',
        securities: '0 of 11',
      });
      expect(JSON.stringify(outside)).not.toContain('Trial Cedar Foods');
      const inside = await missing(INSIDER);
      expect(countsOf(inside)).toMatchObject({ value: '13 of 16', payments: '11 of 16' });
      expect(itemOf(inside, 'payments', 'Trial Cedar Foods').investmentId).toBe(walled);
    } finally {
      await h.runtime.db.query('delete from core.walled_record where wall_id = $1', [wall]);
      await h.runtime.db.query('delete from core.wall_member where wall_id = $1', [wall]);
      await h.runtime.db.query('delete from core.wall where id = $1', [wall]);
    }
  });
});

describe('the book on an earlier day', () => {
  it('needs only what was there then, and has only what was known of it', async () => {
    const data = await missing(undefined, '2023-01-31');
    // The first fund, of which nothing was called or stated yet, and the companies but one: of
    // Trial Fern Dental nobody knows that it was held before the day of its schedule.
    expect(countsOf(data)).toMatchObject({
      value: '0 of 12',
      commitment_amount: '1 of 1',
      fund_terms: '1 of 1',
      entry_date: '11 of 11',
      entry_quarter: '10 of 11',
      quarter: '0 of 11',
    });
    // What a later schedule says was paid in was not on record then.
    expect(itemOf(data, 'payments', 'Trial Dune Logistics').why).toBe(
      'The statement of Mar 31, 2025 says that more was paid in and received than is on record.',
    );
    expect((await missing(undefined, '2022-01-31')).lines).toEqual([]);
  });
});

describe('the records it hands out', () => {
  /** Made-up answers to what is missing, by the field that asks. */
  const ANSWERS: BookValues = {
    paidIn: '1000000.00',
    asOf: AS_OF,
    value: '15500000.00',
    date: ENTRY,
    amount: '10000000.00',
    distributions: '0.00',
    entryDate: '2022-05-20',
    commitmentDate: '2024-02-15',
    periodEnd: '2025-06-30',
    revenueLtm: '61000000.00',
    ebitdaLtm: '12500000.00',
    ev: '125000000.00',
    netDebt: '39000000.00',
    sector: 'sector.software',
    ownership: '0.75',
    caseDate: ENTRY,
    plannedExit: '2027-03-31',
    exitMultiple: '11',
    moic: '2.5',
    irr: '0.2',
    managementFee: '0.02',
    carriedInterest: '0.2',
    preferredReturn: '0.08',
    investmentPeriodEnd: '2029-02-15',
    termEnd: '2034-02-15',
    noticeDays: '10',
    securityClass: 'Common',
    securityType: 'security_type.common',
    sharesHeld: '1000000',
    cost: '10000000.00',
  };
  const recordsOf = (data: MissingData): MissingRecord[] =>
    data.gaps.flatMap(({ items }) => items.flatMap(({ record }) => record ?? []));
  const filled = (record: MissingRecord): BookValues => ({
    ...knownOf(record),
    ...Object.fromEntries(record.missing.map((key) => [key, ANSWERS[key] ?? null])),
    // The quarter at entry is one of its own.
    ...(record.values.atEntry === 'true' ? { periodEnd: ENTRY_QUARTER } : {}),
    ...(record.kind === 'cash_flow' && record.values.fund === CLIENT_FUND
      ? { date: '2023-03-31', amount: '1000000.00' }
      : {}),
  });

  it('change nothing when they come back as they were handed out', async () => {
    const completes = recordsOf(await missing()).filter(
      // What is to be added has no date yet: the reader of a file sets such a row aside.
      ({ id, values }) => id !== null || (values.asOf ?? null) !== null,
    );
    expect(completes.map(({ kind }) => kind).sort()).toEqual([
      'client_commitment',
      'client_commitment',
      'commitment',
      'company',
      'fund',
      'fund',
      'fund',
      'holding',
      'holding',
      'quarter',
    ]);
    const { rows } = await ops.read(
      completes.map((record) => ({ kind: record.kind, values: knownOf(record) })),
    );
    expect(problemsOf(rows)).toEqual([]);
    expect(effectsOf(rows)).toEqual(completes.map(() => 'unchanged'));
  });

  it('close their gap from the form, one that completes a record and one that adds one', async () => {
    const before = await missing();
    const linden = itemOf(before, 'company', 'Trial Linden Labs').record!;
    const saved = await ops.enter({
      kind: linden.kind,
      recordId: linden.id!,
      shown: linden.values,
      values: { sector: 'sector.software' },
    });
    expect(changesOf(saved.rows[0])).toHaveLength(1);
    const birch = itemOf(before, 'value', 'Trial Birch Clinics').record!;
    await ops.enter({ kind: birch.kind, values: filled(birch) });
    const after = await missing();
    expect(countsOf(after)).toMatchObject({ company: '12 of 12', value: '14 of 16' });
    expect(itemsOf(after, 'company')).toEqual([]);
  });

  it('close every gap when the workbook comes back filled in, a base case once the deal team has added it and another person confirmed it', async () => {
    const records = recordsOf(await missing());
    const rows = records.flatMap((record): GivenRow[] => {
      const row = { kind: record.kind, values: filled(record) };
      // Its schedule says that money came back too: the row is there once for each payment.
      return record.kind === 'cash_flow' && record.values.investmentNumber === 'MI-004'
        ? [
            row,
            {
              ...row,
              values: {
                ...row.values,
                date: '2024-06-28',
                flowType: 'flow_type.distribution',
                amount: '1000000.00',
              },
            },
          ]
        : [row];
    });
    // Operations take in the file, and what it holds of base cases waits for the deal team.
    const file = await takeAndApprove(ops, rows);
    expect(file.status).not.toBe('promoted');
    const left = await missing();
    expect(left.gaps.map(({ need }) => need)).toEqual(['base_case']);
    expect(itemOf(left, 'base_case', 'Trial Juniper Media').record).not.toBeNull();
    await bookAs(h, 'deal.one').command(file.id, { command: 'approve' });
    expect(itemOf(await missing(), 'base_case', 'Trial Juniper Media')).toMatchObject({
      why: 'A draft of it waits for a second person to confirm it.',
      record: null,
    });
    expect((await eventsOf(h, await idOf('MI-006'))).at(-1)?.details).toMatchObject({
      entryDate: { before: Q1, after: '2022-05-20' },
    });
    // Confirmed, those are there as well, and nothing is left to add.
    await confirmCases(h, 'head.one');
    const done = await missing();
    expect(done.gaps).toEqual([]);
    expect(done.lines.every(({ has, of }) => has === of)).toBe(true);
    // What the page said rested on them is there: the pooled figures leave nothing open.
    const { items } = investmentPage.parse(await get('/investments?limit=100'));
    expect(items.filter((i) => i.grossMoic === null || i.grossIrr === null)).toEqual([]);
  });
});
