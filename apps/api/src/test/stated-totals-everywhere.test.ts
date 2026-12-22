import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  analyticsSummary,
  approvedStatistic,
  clientList,
  commitmentList,
  investmentDetail,
  investmentPage,
  opportunityFit,
  pacingView,
  problemDetails,
  sponsorDetail,
  valueCreation,
  vehicleDetail,
  weeklyReport,
} from '@pb/contracts';
import type { FundCommitmentRow, InvestmentSummary } from '@pb/contracts';
import { parseCsv } from '@pb/validation';
import { bookAs, rowsReader, takeAndApprove } from './book-kit.js';
import type { GivenRow } from './book-kit.js';
import { startHarness } from './harness.js';
import type { Harness } from './harness.js';

/*
 * One book with a position of every kind docs/08 section 18 tells apart, side by side, read
 * through every place that shows or pools a figure: the same position is the same number
 * everywhere on the same date, and a figure that leaves a position out says so.
 *
 * As of 2025-06-30, each value Locked for 2025-03-31 (in millions, worked out by hand):
 *
 *   Sample Beach Co-Invest I
 *     EV-001  paid from the start    10.0 in on 2023-04-01     14.4   1.44x, 20%
 *     EV-002  totals only             8.0 in, 1.0 back          9.0   1.25x, no IRR
 *     EV-003  totals, then payments   6.0 in; 0.5 in and 0.3 back since: 6.5, 0.3, 7.2
 *     EV-008  a value alone, behind a wall                      2.5   payments missing
 *   Sample Beach Co-Invest II
 *     EV-004  paid in, received not stated   4.0 in             5.0   no multiple
 *     EV-005  a value alone                                     3.0   payments missing
 *     EV-006  sold, paid from the start   2.0 in, 5.0 back      0     2.50x
 *             (of neither of these two does the file give an investment date)
 *     EV-007  sold, totals only           3.0 in, 4.5 back      0     1.50x, no IRR
 *     EV-009  its cost alone          7.0 in                    no value
 *   Trial Beach Primary Program
 *     a pooled commitment of 40.0, by statement: 31.5 called, 9.25 back, 9.7 unfunded, 36.8
 *     a client's own of 10.0, of no given date, paid 5.0 on 2023-01-15 and 3.0 on 2023-11-15,
 *     and stated since
 */

const ONE = 'Sample Beach Co-Invest I';
const TWO = 'Sample Beach Co-Invest II';
const PROGRAM = 'Trial Beach Primary Program';
const GROWTH = 'Example Growth Partners';
const CAPITAL = 'Placeholder Capital';
const FUND = 'Example Growth Partners IV';
const CLIENT_FUND = 'Sample Harvest Fund II';
const PENSION = 'Example Pension Plan';
const ENDOWMENT = 'Trial Endowment Fund';
const AS_OF = '2025-06-30';
const Q1 = '2025-03-31';
const WALLED = 'EV-008';
/** The one held position whose payments are all on record. */
const DATED = 'EV-001';
const INSIDER_ID = randomUUID();
/** On the wall, and off it: both of operations, who read every client. */
const INSIDE = 'ops.inside';
const OUTSIDE = 'ops.one';
/** Off both walls: of what is held, reads only positions known by their totals. */
const APART = 'ops.two';

const vehicle = (name: string, vehicleType: string): GivenRow => ({
  kind: 'vehicle',
  values: { vehicle: name, vehicleType },
});
const holding = (values: GivenRow['values']): GivenRow => ({
  kind: 'holding',
  values: { dealType: 'deal_type.co_invest_equity', sponsor: GROWTH, asOf: Q1, ...values },
});
const paid = (values: GivenRow['values']): GivenRow => ({ kind: 'cash_flow', values });
const IN = 'flow_type.contribution';
const BACK = 'flow_type.distribution';

const book: readonly GivenRow[] = [
  vehicle(ONE, 'vehicle_type.co_invest'),
  vehicle(TWO, 'vehicle_type.co_invest'),
  vehicle(PROGRAM, 'vehicle_type.primary_program'),
  holding({
    investmentNumber: 'EV-001',
    company: 'Trial Alder Holdings',
    vehicle: ONE,
    entryDate: '2023-04-01',
    sector: 'sector.software',
    geography: 'geography.north_america',
    value: '14400000.00',
  }),
  paid({ investmentNumber: 'EV-001', flowType: IN, date: '2023-04-01', amount: '10000000.00' }),
  holding({
    investmentNumber: 'EV-002',
    company: 'Trial Birch Clinics',
    vehicle: ONE,
    entryDate: '2022-11-02',
    paidIn: '8000000.00',
    distributions: '1000000.00',
    value: '9000000.00',
  }),
  holding({
    investmentNumber: 'EV-003',
    company: 'Trial Cedar Logistics',
    vehicle: ONE,
    entryDate: '2023-01-15',
    paidIn: '6000000.00',
    distributions: '0.00',
    value: '7000000.00',
  }),
  paid({ investmentNumber: 'EV-003', flowType: IN, date: '2025-05-15', amount: '500000.00' }),
  paid({ investmentNumber: 'EV-003', flowType: BACK, date: '2025-06-10', amount: '300000.00' }),
  holding({
    investmentNumber: 'EV-004',
    company: 'Trial Dune Foods',
    vehicle: TWO,
    sponsor: CAPITAL,
    entryDate: '2023-06-01',
    paidIn: '4000000.00',
    value: '5000000.00',
  }),
  holding({
    investmentNumber: 'EV-005',
    company: 'Trial Elm Software',
    vehicle: TWO,
    sponsor: CAPITAL,
    value: '3000000.00',
  }),
  holding({
    investmentNumber: 'EV-006',
    company: 'Trial Fern Care',
    vehicle: TWO,
    exitDate: '2024-06-30',
    value: '0.00',
  }),
  paid({ investmentNumber: 'EV-006', flowType: IN, date: '2021-06-30', amount: '2000000.00' }),
  paid({ investmentNumber: 'EV-006', flowType: BACK, date: '2024-06-30', amount: '5000000.00' }),
  holding({
    investmentNumber: 'EV-007',
    company: 'Trial Gorse Media',
    vehicle: TWO,
    entryDate: '2020-02-01',
    exitDate: '2024-09-30',
    paidIn: '3000000.00',
    distributions: '4500000.00',
    value: '0.00',
  }),
  holding({
    investmentNumber: 'EV-008',
    company: 'Trial Heath Energy',
    vehicle: ONE,
    entryDate: '2024-02-01',
    value: '2500000.00',
  }),
  holding({
    investmentNumber: 'EV-009',
    company: 'Trial Iris Tools',
    vehicle: TWO,
    entryDate: '2025-01-15',
    paidIn: '7000000.00',
    distributions: '0.00',
  }),
  {
    kind: 'commitment',
    values: {
      vehicle: PROGRAM,
      fund: FUND,
      sponsor: GROWTH,
      committed: '40000000.00',
      commitmentDate: '2022-02-15',
    },
  },
  {
    kind: 'statement',
    values: {
      vehicle: PROGRAM,
      fund: FUND,
      asOf: Q1,
      paidIn: '31500000.00',
      distributions: '9250000.00',
      recallable: '1200000.00',
      unfunded: '9700000.00',
      value: '36800000.00',
    },
  },
  {
    kind: 'commitment',
    values: {
      vehicle: PROGRAM,
      fund: CLIENT_FUND,
      sponsor: 'Sample Harvest Partners',
      client: PENSION,
      committed: '10000000.00',
    },
  },
  ...(
    [
      ['2023-01-15', '5000000.00'],
      ['2023-11-15', '3000000.00'],
    ] as const
  ).map(([date, amount]) =>
    paid({ vehicle: PROGRAM, fund: CLIENT_FUND, client: PENSION, flowType: IN, date, amount }),
  ),
  {
    kind: 'statement',
    values: {
      vehicle: PROGRAM,
      fund: CLIENT_FUND,
      client: PENSION,
      asOf: '2023-12-31',
      paidIn: '8000000.00',
      distributions: '0.00',
      unfunded: '2000000.00',
      value: '8600000.00',
    },
  },
  ...(
    [
      [PENSION, ONE, '30000000.00', '0.6'],
      [ENDOWMENT, ONE, '20000000.00', '0.4'],
      [ENDOWMENT, TWO, '20000000.00', '1'],
      [PENSION, PROGRAM, '20000000.00', '0.5'],
    ] as const
  ).map(([client, name, committed, ownership]): GivenRow => ({
    kind: 'client_commitment',
    values: { client, vehicle: name, committed, commitmentDate: '2022-01-31', ownership },
  })),
];

let h: Harness;

const get = async (path: string, asOf = AS_OF, who = OUTSIDE): Promise<unknown> =>
  (
    await h
      .http()
      .get(`/api/v1${path}${path.includes('?') ? '&' : '?'}asOf=${asOf}`)
      .set('authorization', h.as(who))
      .expect(200)
  ).body;

beforeAll(async () => {
  h = await startHarness({
    emptyBook: true,
    bookReader: rowsReader,
    extraUsers: () => [
      {
        id: INSIDER_ID,
        externalId: 'ops.inside',
        displayName: 'Test inside the wall',
        email: 'inside@portfolio-beach.example',
        roles: ['operations' as const],
        clientIds: [],
      },
    ],
  });
  await takeAndApprove(bookAs(h, OUTSIDE), book);
  // Written as the database owner, since walls have no route here. The value alone is for the
  // reader inside its wall; the held position whose payments are dated is for them and OUTSIDE.
  const { items } = investmentPage.parse(await get('/investments?limit=200'));
  const [outside] = await h.runtime.db.query<{ id: string }>(
    'select id from core.app_user where external_id = $1',
    [OUTSIDE],
  );
  for (const [number, members] of [
    [WALLED, [INSIDER_ID]],
    [DATED, [INSIDER_ID, outside!.id]],
  ] as const) {
    const wall = randomUUID();
    const { id } = items.find((i) => i.investmentNumber === number)!;
    await h.runtime.db.query('insert into core.wall (id, name) values ($1, $2)', [wall, number]);
    for (const member of members)
      await h.runtime.db.query('insert into core.wall_member (wall_id, user_id) values ($1, $2)', [
        wall,
        member,
      ]);
    await h.runtime.db.query(
      "insert into core.walled_record (wall_id, entity, entity_id) values ($1, 'investment', $2)",
      [wall, id],
    );
  }
}, 120_000);
afterAll(async () => {
  await h.close();
});

describe("a client's own commitment, before its latest payment", () => {
  const own = async (asOf: string): Promise<FundCommitmentRow> =>
    commitmentList
      .parse(await get('/commitments', asOf))
      .items.find((c) => c.sponsorFundName === CLIENT_FUND)!;

  it('says what was called by then: the payments and the statement after it are whole', async () => {
    // Both payments are on record and the statement of 2023-12-31 says as much, so nothing is
    // missing on a day between them: 5,000,000 was called, and 5,000,000 may still be.
    expect(await own('2023-06-30')).toMatchObject({
      payments: 'dated',
      called: '5000000',
      distributed: '0',
      unfunded: '5000000',
    });
    expect(await own('2023-12-31')).toMatchObject({ payments: 'dated', called: '8000000' });
  });
});

/** Every answer that shows or pools a position's figures, as one person reads it on one day. */
async function everything(asOf: string, who: string) {
  const grid = investmentPage.parse(await get('/investments?limit=200', asOf, who)).items;
  const each = async <T>(ids: readonly string[], path: string, read: (body: unknown) => T) => {
    const out: T[] = [];
    for (const id of new Set(ids)) out.push(read(await get(`${path}/${id}`, asOf, who)));
    return out;
  };
  return {
    grid,
    details: await each(
      grid.map((p) => p.id),
      '/investments',
      (body) => investmentDetail.parse(body),
    ),
    vehicles: await each(
      grid.map((p) => p.vehicleId),
      '/vehicles',
      (body) => vehicleDetail.parse(body),
    ),
    sponsors: await each(
      grid.map((p) => p.sponsorId),
      '/sponsors',
      (body) => sponsorDetail.parse(body),
    ),
    summary: analyticsSummary.parse(await get('/analytics/summary', asOf, who)),
    created: valueCreation.parse(await get('/analytics/value-creation', asOf, who)),
    weekly: weeklyReport.parse(await get('/reports/weekly', asOf, who)),
    commitments: commitmentList.parse(await get('/commitments', asOf, who)),
    clients: clientList.parse(await get('/clients', asOf, who)),
  };
}

const figuresOf = (p: InvestmentSummary) => ({
  invested: p.invested,
  distributions: p.distributions,
  nav: p.nav,
  grossMoic: p.grossMoic,
  grossIrr: p.grossIrr,
  irrFlag: p.irrFlag,
});

describe('the same position on the same day', () => {
  it.each([AS_OF, Q1, '2024-12-31', '2024-09-30', '2023-12-31', '2021-12-31'])(
    'is the same number wherever it is shown, as of %s',
    async (asOf) => {
      const seen = await everything(asOf, INSIDE);
      expect(JSON.stringify(seen)).not.toMatch(/NaN|Infinity|undefined/);
      for (const p of seen.grid) {
        const at = `${p.investmentNumber} as of ${asOf}`;
        const figures = figuresOf(p);
        const lists = [
          ...seen.details,
          ...seen.vehicles.flatMap((v) => v.positions),
          ...seen.sponsors.flatMap((s) => s.positions),
        ].filter((other) => other.id === p.id);
        expect(lists.length, at).toBe(3);
        for (const other of lists) {
          expect(figuresOf(other), at).toEqual(figures);
          expect([other.payments, other.stated], at).toEqual([p.payments, p.stated]);
        }
        const line = seen.weekly.schedule
          .flatMap((v) => v.lines)
          .find((l) => l.investmentId === p.id);
        // The weekly report lists what is held, the other lists what was ever held.
        expect(line === undefined, at).toBe(!p.isActive);
        if (line !== undefined) expect(line, at).toMatchObject(figures);
        const created = seen.created.positions.find((c) => c.id === p.id);
        if (p.dealType === 'deal_type.primary_fund') {
          expect(created, at).toBeUndefined();
          expect(
            seen.commitments.items.find((c) => c.positionId === p.id),
            at,
          ).toMatchObject({
            called: p.invested,
            distributed: p.distributions,
            nav: p.nav,
            tvpi: p.grossMoic,
            irr: p.grossIrr,
            payments: p.payments,
          });
        } else expect(created, at).toMatchObject({ ...figures, payments: p.payments });
        const top = seen.summary.topPositions.find((t) => t.id === p.id);
        if (top !== undefined)
          expect(top, at).toMatchObject({
            nav: p.nav,
            grossMoic: p.grossMoic,
            invested: p.invested,
            distributions: p.distributions,
            payments: p.payments,
          });
      }
    },
  );

  it('is the same number in the file of the value creation view, with how its payments are known', async () => {
    const { text } = await h
      .http()
      .get(`/api/v1/analytics/value-creation/export?asOf=${AS_OF}`)
      .set('authorization', h.as(INSIDE))
      .expect(200);
    const { header, rows } = parseCsv(text);
    const { items } = investmentPage.parse(await get('/investments?limit=200', AS_OF, INSIDE));
    const companies = items.filter((p) => p.dealType !== 'deal_type.primary_fund');
    expect(rows).toHaveLength(companies.length);
    for (const p of companies) {
      const row = rows.find((r) => r[header.indexOf('investmentId')] === p.id) ?? [];
      const said = { ...figuresOf(p), payments: p.payments };
      for (const [column, figure] of Object.entries(said))
        expect(row[header.indexOf(column)], `${p.investmentNumber} ${column}`).toBe(figure ?? '');
    }
  });
});

describe('a position whose investment date nobody gave', () => {
  it('has the day of its first payment while all are on record, and otherwise none', async () => {
    const { grid, details, vehicles, sponsors, summary, created } = await everything(AS_OF, INSIDE);
    const shown = (number: string) =>
      [
        ...grid,
        ...details,
        ...vehicles.flatMap((v) => v.positions),
        ...sponsors.flatMap((s) => s.positions),
      ].filter((p) => p.investmentNumber === number);
    expect(shown('EV-006')).toHaveLength(4);
    for (const p of shown('EV-006'))
      expect(p).toMatchObject({ entryDate: '2021-06-30', entryDateKnown: true });
    // Of EV-005 the record has a value for 2025-03-31 and nothing before it. That is the first
    // day it is known of, and no page may give it as the day it was bought, nor as its year.
    expect(shown('EV-005')).toHaveLength(4);
    for (const p of shown('EV-005')) expect(p).toMatchObject({ entryDateKnown: false });
    const year = (label: string) => summary.exposures.vintage.find((b) => b.label === label);
    expect(year('2025')).toMatchObject({ count: 1, invested: '7000000' });
    expect(year('Not recorded')).toMatchObject({ count: 1, nav: '3000000' });
    expect(created.positions.find((p) => p.investmentNumber === 'EV-005')).toMatchObject({
      entryDate: null,
      entryYear: null,
    });
    // Nor is it in the file of the positions bought in that year.
    const { text } = await h
      .http()
      .get(`/api/v1/analytics/value-creation/export?asOf=${AS_OF}&entryYear=2025`)
      .set('authorization', h.as(INSIDE))
      .expect(200);
    const { header, rows } = parseCsv(text);
    expect(rows.map((r) => r[header.indexOf('investmentNumber')])).toEqual(['EV-009']);
  });

  it('is not said to have been held or not before the first day on record', async () => {
    const { items } = investmentPage.parse(await get('/investments?limit=200'));
    const refusalOf = async (number: string, periodEnd: string) => {
      const { body } = await h
        .http()
        .post('/api/v1/valuations')
        .set('authorization', h.as(OUTSIDE))
        .send({
          investmentId: items.find((p) => p.investmentNumber === number)?.id,
          periodEnd,
          method: 'valuation_method.sponsor_mark',
          fairValue: '2900000.00',
        })
        .expect(422);
      return problemDetails.parse(body).detail;
    };
    expect(await refusalOf('EV-005', '2024-12-31')).toBe(
      'valuation: the record knows this investment only from Mar 31, 2025, and nobody gave its investment date; give that date first if it was held at this period end',
    );
    // Of EV-009 somebody said that it was bought on 2025-01-15.
    expect(await refusalOf('EV-009', '2024-12-31')).toBe(
      'valuation: the investment was not yet held at this period end',
    );
  });

  it('goes for a commitment too: its first day on record is not the day it was made', async () => {
    const { items } = commitmentList.parse(await get('/commitments'));
    const dated = (fund: string) => {
      const { commitmentDate, commitmentDateKnown } = items.find(
        (c) => c.sponsorFundName === fund,
      )!;
      return { commitmentDate, commitmentDateKnown };
    };
    expect(dated(FUND)).toEqual({ commitmentDate: '2022-02-15', commitmentDateKnown: true });
    // Of the client's own nobody gave the date: 2023-01-15 is the day of its first call.
    expect(dated(CLIENT_FUND)).toEqual({
      commitmentDate: '2023-01-15',
      commitmentDateKnown: false,
    });
  });

  it('leaves the number of co-investments completed open at a day it may have been bought by', async () => {
    const propose = (asOf: string) =>
      h
        .http()
        .post('/api/v1/approved-statistics')
        .set('authorization', h.as('ir.one'))
        .set('idempotency-key', randomUUID())
        .send({ name: 'co_investments_completed', asOf, expiresAt: '2026-12-31' });
    // Five were bought by the end of 2024: EV-002, EV-003, EV-004, EV-006 and EV-007. EV-009 was
    // bought after it, EV-001 and EV-008 are each on a wall and never count, and of EV-005
    // nobody says.
    const { body } = await propose('2024-12-31').expect(422);
    expect(problemDetails.parse(body).detail).toBe(
      'Co-investments completed as of Dec 31, 2024 cannot be stated: 5 are on record by that date, and it would be 6 if every position with no investment date on record had been bought by then. Give those dates first.',
    );
    // At the end of March the record holds them all, whenever they were bought.
    const stated = approvedStatistic.parse((await propose(Q1).expect(201)).body);
    expect(stated).toMatchObject({ value: '7', state: 'Proposed' });
  });
});

describe('a pool read from outside a wall', () => {
  it('counts only the positions its reader sees, in what it leaves open too', async () => {
    const pools = async (who: string) => {
      const { grid, summary, vehicles, sponsors } = await everything(AS_OF, who);
      const said = ({ count, coverage }: (typeof summary)['active']) => ({
        positions: count,
        withoutPayments: coverage?.withoutPayments ?? 0,
      });
      return {
        seen: grid.length,
        all: said(summary.totals),
        active: said(summary.active),
        vehicle: said(vehicles.find((v) => v.name === ONE)!.metrics),
        sponsor: said(sponsors.find((s) => s.name === GROWTH)!.metrics),
      };
    };
    // EV-005 has payments missing as well, in the other vehicle and with another manager.
    expect(await pools(INSIDE)).toEqual({
      seen: 10,
      all: { positions: 10, withoutPayments: 2 },
      active: { positions: 8, withoutPayments: 2 },
      vehicle: { positions: 4, withoutPayments: 1 },
      sponsor: { positions: 8, withoutPayments: 1 },
    });
    expect(await pools(OUTSIDE)).toEqual({
      seen: 9,
      all: { positions: 9, withoutPayments: 1 },
      active: { positions: 7, withoutPayments: 1 },
      vehicle: { positions: 3, withoutPayments: 0 },
      sponsor: { positions: 7, withoutPayments: 0 },
    });
  });
});

describe("a client's share of a vehicle", () => {
  const shares = async (client: string, who: string) =>
    clientList.parse(await get('/clients', AS_OF, who)).items.find((c) => c.name === client)!;

  it('says which positions leave it open, and what its share of the others comes to', async () => {
    const pension = await shares(PENSION, INSIDE);
    const one = pension.vehicles.find((v) => v.vehicleName === ONE)!;
    // 0.6 of 33.1 is worked out; 0.6 of what was paid in is not, with one cost unknown. Of the
    // three others it is 0.6 of 24.5, 1.3 and 30.6.
    expect(one).toMatchObject({
      nav: '19860000',
      invested: null,
      distributions: null,
      grossMoic: null,
      positions: 4,
      coverage: {
        withoutValue: 0,
        withoutPayments: 1,
        withoutDistributions: 0,
        multiplesOver: {
          count: 3,
          invested: '14700000',
          distributions: '780000',
          nav: '18360000',
          grossMoic: '1.3020408163',
        },
      },
    });
    expect(pension.totals).toMatchObject({ nav: '38260000', invested: null, grossMoic: null });
  });

  it('says nothing of a position to a reader outside its wall', async () => {
    const one = (await shares(PENSION, OUTSIDE)).vehicles.find((v) => v.vehicleName === ONE)!;
    expect(one).toMatchObject({
      invested: '14700000',
      distributions: '780000',
      nav: '18360000',
      grossMoic: '1.3020408163',
      positions: 3,
      coverage: { withoutPayments: 0, multiplesOver: null },
    });
  });
});

describe('the footnotes of the weekly report', () => {
  const notes = async (who: string): Promise<string[]> =>
    weeklyReport.parse(await get('/reports/weekly', AS_OF, who)).footnotes;

  it('say whose totals are stated, whose are not, and what nobody says was received', async () => {
    const inside = await notes(INSIDE);
    expect(inside).toContain(
      'Invested and distributions of EV-002, EV-003, EV-009 and INV-0001 are the totals of the latest schedule or capital account statement, with the payments recorded since.',
    );
    // 4,000,000 was paid into EV-004, and no source says what came back: its line shows neither
    // distributions nor a multiple, so no note may call its distributions stated.
    expect(inside).toContain(
      'What was invested in EV-004 is the total of the latest schedule or capital account statement, with the payments recorded since. What was received from it is not on record, so its distributions and its gross MOIC are not calculable this quarter.',
    );
    expect(inside).toContain(
      'A payment into EV-005 and EV-008 is not on record, so what was invested in them, their distributions and their gross MOIC are not calculable this quarter.',
    );
    expect(inside).toContain(
      'Without EV-004, EV-005, EV-008 and EV-009 the portfolio is 4 positions with $56.0M invested, $10.6M distributed, NAV of $67.4M and a gross MOIC of 1.39x.',
    );
  });

  it('say where an IRR runs to only where the report shows one', async () => {
    const until = 'An IRR runs to the date of the latest Locked valuation behind it, not to ';
    const saysSo = (list: readonly string[]): boolean => list.some((n) => n.startsWith(until));
    expect(saysSo(await notes(OUTSIDE))).toBe(true);
    // Of this reader's positions none has its payments dated, so none has a rate.
    const totalsAlone = await notes(APART);
    expect(totalsAlone.join(' ')).not.toContain(DATED);
    expect(saysSo(totalsAlone)).toBe(false);
  });

  it('name no position to a reader outside its wall, nor count it', async () => {
    const outside = await notes(OUTSIDE);
    expect(outside.join(' ')).not.toContain(WALLED);
    expect(outside).toContain(
      'A payment into EV-005 is not on record, so what was invested in it, its distributions and its gross MOIC are not calculable this quarter.',
    );
    expect(outside).toContain(
      'Without EV-004, EV-005 and EV-009 the portfolio is 4 positions with $56.0M invested, $10.6M distributed, NAV of $67.4M and a gross MOIC of 1.39x.',
    );
  });
});

describe('a sum by group', () => {
  it('says how many of its positions are in neither the value nor what was paid in', async () => {
    const { exposures, topPositions } = analyticsSummary.parse(
      await get('/analytics/summary', AS_OF, INSIDE),
    );
    const by = (cut: 'sector' | 'vehicle' | 'sponsor', label: string) =>
      exposures[cut].find((b) => b.label === label);
    // Vehicle I holds the walled position, a value nobody gives the cost of: 24.5 is what went
    // into the other three. Vehicle II holds another, and one of which only the cost is known.
    expect(by('vehicle', ONE)).toMatchObject({
      count: 4,
      invested: '24500000',
      nav: '33100000',
      withoutPayments: 1,
      withoutValue: 0,
    });
    expect(by('vehicle', TWO)).toMatchObject({
      count: 3,
      invested: '11000000',
      nav: '8000000',
      withoutPayments: 1,
      withoutValue: 1,
    });
    expect(by('vehicle', PROGRAM)).toMatchObject({ count: 1, withoutPayments: 0, withoutValue: 0 });
    expect(by('sector', 'Not recorded')).toMatchObject({
      count: 6,
      withoutPayments: 2,
      withoutValue: 1,
    });
    // A share is of the 77.9 the positions with a value come to: 36.8 and 14.4 of it. The one
    // without a value comes last, with neither.
    expect(topPositions).toHaveLength(8);
    expect([topPositions[0], topPositions[1], topPositions[7]]).toMatchObject([
      { nav: '36800000', navShare: '0.4724005135' },
      { nav: '14400000', navShare: '0.1848523748' },
      { nav: null, navShare: null },
    ]);
    // The pacing page takes its shares of the same NAV, and says the same of it.
    const { exposure } = pacingView.parse(await get('/analytics/pacing', AS_OF, INSIDE));
    expect(exposure).toMatchObject({ activePositions: 8, heldNav: '77900000', withoutValue: 1 });
  });

  it('is called in or out of its range only where positions that name no group could not change it', async () => {
    const cuts = async (who: string) =>
      new Map(
        pacingView
          .parse(await get('/analytics/pacing', AS_OF, who))
          .exposure.dimensions.map((cut) => [cut.dimension, cut]),
      );
    // EV-002 to EV-005 and EV-008 name neither a sector nor a geography: 26.7 of the 77.9 held.
    const inside = await cuts(INSIDE);
    const line = (dimension: 'sector' | 'geography', key: string) =>
      inside.get(dimension)?.lines.find((l) => l.key === key);
    for (const dimension of ['sector', 'geography'] as const)
      expect(inside.get(dimension)).toMatchObject({ outOfRange: 0, unplaced: '0.3427471117' });
    // Nothing is placed in healthcare, and that is not nothing held there.
    expect(line('sector', 'sector.healthcare')).toMatchObject({
      share: '0',
      low: '0.05',
      status: null,
      reason: 'unplaced',
    });
    // 18.5% of held NAV is, and 52.8% at most could be, against a floor of a half.
    expect(line('geography', 'geography.north_america')).toMatchObject({
      share: '0.1848523748',
      low: '0.5',
      status: null,
      reason: 'unplaced',
    });
    // The commitment to a fund names none because a fund has none: it is no part of the 26.7.
    expect(line('sector', 'fund_commitments')).toMatchObject({ reason: 'no_range' });
    // Outside its wall the value alone is in neither figure: 24.2 of 75.4.
    expect((await cuts(OUTSIDE)).get('sector')?.unplaced).toBe('0.3209549072');
  });
});

describe("a deal's fit with the portfolio", () => {
  let sponsors: Map<string, string>;
  /** The fit of a new co-investment deal with a manager, as one person reads it. */
  const fitWith = async (
    sponsor: string,
    who: string,
    more: { sector?: string; geography?: string } = {},
  ) => {
    const { id } = (
      await h
        .http()
        .post('/api/v1/opportunities')
        .set('authorization', h.as('deal.one'))
        .set('idempotency-key', randomUUID())
        .send({
          name: `Project ${sponsor}`,
          companyName: 'Trial Juniper Works',
          sponsorId: sponsors.get(sponsor),
          dealType: 'deal_type.co_invest_equity',
          receivedDate: '2025-06-02',
          targetCommitment: '7000000.00',
          ...more,
        })
        .expect(201)
    ).body as { id: string };
    return opportunityFit.parse(await get(`/opportunities/${id}/fit`, AS_OF, who));
  };
  beforeAll(async () => {
    const { items } = investmentPage.parse(await get('/investments?limit=200'));
    sponsors = new Map(items.map((p) => [p.sponsorName, p.sponsorId]));
  });

  it('says which positions with the manager leave its multiple open, and what the others come to', async () => {
    const { inputs } = await fitWith(GROWTH, INSIDE);
    const { sponsorPositions, sponsorMoic, sponsorCoverage } = inputs;
    expect({ sponsorPositions, sponsorMoic }).toEqual({ sponsorPositions: 8, sponsorMoic: null });
    // One has no value and one a value nobody gives the cost of: the manager's own page says so.
    const { items } = investmentPage.parse(await get('/investments?limit=200', AS_OF, INSIDE));
    const own = sponsorDetail.parse(
      await get(
        `/sponsors/${items.find((p) => p.sponsorName === GROWTH)!.sponsorId}`,
        AS_OF,
        INSIDE,
      ),
    );
    expect(sponsorCoverage).toEqual(own.metrics.coverage);
    expect(sponsorCoverage).toMatchObject({
      withoutValue: 1,
      withoutPayments: 1,
      multiplesOver: { count: 6, grossMoic: '1.4336065574' },
    });
  });

  it('counts the held positions that are in no share of NAV, and those that are in no median', async () => {
    // Paid into the held co-investments: 10.0, 8.0, 6.5, 4.0 and 7.0, so 7.0 in the middle, and
    // nobody says what went into the other two; one of the five has no value.
    expect((await fitWith(CAPITAL, INSIDE)).inputs).toMatchObject({
      medianPosition: '7000000',
      comparablePositions: 5,
      comparableMissing: 2,
      withoutValue: 1,
    });
    // Outside its wall the value alone is not counted.
    expect((await fitWith(CAPITAL, OUTSIDE)).inputs).toMatchObject({
      medianPosition: '7000000',
      comparablePositions: 5,
      comparableMissing: 1,
      withoutValue: 1,
    });
  });

  it('scores no room in a sector or a geography that positions with none on record may fill', async () => {
    const { inputs, measures } = await fitWith(CAPITAL, INSIDE, {
      sector: 'sector.healthcare',
      geography: 'geography.north_america',
    });
    expect(inputs).toMatchObject({
      sectorShare: '0',
      sectorUnplaced: '0.3427471117',
      geographyShare: '0.1848523748',
      geographyUnplaced: '0.3427471117',
    });
    for (const key of ['sector_room', 'geography_room'])
      expect(measures.find((m) => m.key === key)).toEqual({
        key,
        score: null,
        missing: 'unplaced_exposure',
      });
  });
});

describe('two positions of which nobody says what was received', () => {
  it('are named together in one footnote of the weekly report', async () => {
    // A later schedule of EV-003 gives what was paid in and leaves out what came back.
    await takeAndApprove(bookAs(h, OUTSIDE), [
      holding({
        investmentNumber: 'EV-003',
        company: 'Trial Cedar Logistics',
        vehicle: ONE,
        asOf: AS_OF,
        paidIn: '6500000.00',
      }),
    ]);
    const { footnotes } = weeklyReport.parse(await get('/reports/weekly'));
    expect(footnotes).toContain(
      'What was invested in EV-003 and EV-004 is the total of the latest schedule or capital account statement, with the payments recorded since. What was received from them is not on record, so their distributions and their gross MOIC are not calculable this quarter.',
    );
  });
});
