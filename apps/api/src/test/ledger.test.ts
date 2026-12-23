import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { D } from '@pb/calc';
import type { Decimal } from '@pb/calc';
import {
  analyticsSummary,
  cashFlowPage,
  investmentDetail,
  investmentPage,
  sponsorDetail,
  vehicleDetail,
  vehicleList,
} from '@pb/contracts';
import type { CashFlowPage, CashFlowRow, CashFlowTotals } from '@pb/contracts';
import { bookAs, eventsOf, rowsReader, takeAndApprove } from './book-kit.js';
import type { GivenRow } from './book-kit.js';
import { startHarness } from './harness.js';
import type { Harness } from './harness.js';

/*
 * The ledger (decision 0041, D27): every payment on record, newest first, each once, and totals
 * that come to the figure the position, the vehicle and Home show, to the cent.
 */

const reader =
  (h: () => Harness) =>
  async (path: string, who = 'ops.one', status = 200): Promise<unknown> =>
    (await h().http().get(`/api/v1${path}`).set('authorization', h().as(who)).expect(status)).body;

const query = (filters: Record<string, string | undefined>): string =>
  new URLSearchParams(
    Object.entries(filters).filter((f): f is [string, string] => f[1] !== undefined),
  ).toString();

const sum = (values: readonly string[]): Decimal =>
  values.reduce((total, value) => total.plus(D(value)), D('0'));

const PAID_IN = new Set(['flow_type.contribution']);
const COST = new Set(['flow_type.fee', 'flow_type.expense']);

/** The totals of a list worked out from its rows alone, the way a person would with a calculator. */
const addedUp = (rows: readonly CashFlowRow[]) => {
  const of = (belongs: (type: string) => boolean): string =>
    sum(rows.filter((r) => belongs(r.flowType)).map((r) => r.amount))
      .abs()
      .toString();
  return {
    count: rows.length,
    paidIn: of((type) => PAID_IN.has(type)),
    feesAndExpenses: of((type) => COST.has(type)),
    paidOut: of((type) => PAID_IN.has(type) || COST.has(type)),
    received: of((type) => !PAID_IN.has(type) && !COST.has(type)),
    net: sum(rows.map((r) => r.amount)).toString(),
  };
};

/** What the pages show, worked out from the totals: what is listed, less what no figure counts, with what is stated. */
const explained = (totals: CashFlowTotals, figure: 'paidIn' | 'received'): string => {
  const apart = sum(totals.apart.map((a) => a[figure]));
  return D(totals[figure])
    .minus(apart)
    .plus(D(totals.shown?.stated?.[figure] ?? '0'))
    .toString();
};

const ledgerOf = (read: ReturnType<typeof reader>) => {
  const page = async (
    filters: Record<string, string | undefined> = {},
    who?: string,
  ): Promise<CashFlowPage> => cashFlowPage.parse(await read(`/cash-flows?${query(filters)}`, who));
  const every = async (
    filters: Record<string, string | undefined> = {},
    who?: string,
    limit = '200',
  ): Promise<{ rows: CashFlowRow[]; totals: CashFlowTotals }> => {
    const first = await page({ ...filters, limit }, who);
    const rows = [...first.items];
    for (let next = first.nextCursor; next !== null;) {
      const more = await page({ ...filters, limit, cursor: next }, who);
      expect(more.totals).toBeNull();
      rows.push(...more.items);
      next = more.nextCursor;
    }
    return { rows, totals: first.totals! };
  };
  return { page, every };
};

describe('the ledger over the made-up book', () => {
  let h: Harness;
  const read = reader(() => h);
  const { page, every } = ledgerOf(read);
  const walled = (): string => h.dataset.scenarios.walled_deal![0]!;
  beforeAll(async () => {
    h = await startHarness();
  });
  afterAll(async () => {
    await h.close();
  });

  it('lists every payment once, newest first, whatever the length of a page', async () => {
    const { rows, totals } = await every({}, 'deal.three', '7');
    const onRecord = h.dataset.cashFlows.filter((f) => f.status === 'record_status.approved');
    expect(rows.map((r) => r.id).sort()).toEqual(onRecord.map((f) => f.id).sort());
    const order = rows.map((r) => `${r.date} ${r.id}`);
    expect(order).toEqual([...order].sort().reverse());
    expect(totals).toMatchObject(addedUp(rows));
  });

  it('gives each payment as it stands on record, with the notice it settled', async () => {
    const { rows } = await every({}, 'deal.three');
    const byId = new Map(rows.map((r) => [r.id, r]));
    for (const flow of h.dataset.cashFlows) {
      const row = byId.get(flow.id)!;
      expect(row).toMatchObject({ date: flow.flowDate, flowType: flow.flowType, currency: 'USD' });
      expect(D(row.amount).eq(D(flow.amount))).toBe(true);
      const notice = h.dataset.capitalNotices.find((n) => n.id === flow.sourceNoticeId);
      expect(row.notice).toEqual(
        notice === undefined
          ? null
          : { id: notice.id, noticeType: notice.noticeType, dueDate: notice.dueDate },
      );
      if (flow.investmentId === null) continue;
      const position = h.dataset.investments.find((i) => i.id === flow.investmentId)!;
      expect(row).toMatchObject({
        investmentId: position.id,
        investmentNumber: position.investmentNumber,
        vehicleId: position.vehicleId,
        sponsorId: position.sponsorId,
        clientName: null,
      });
    }
  });

  it('finds what it is narrowed to, and nothing else', async () => {
    const { rows } = await every({}, 'deal.three');
    const one = rows.find((r) => r.investmentId !== null && r.sponsorFundId !== null)!;
    const days = [...new Set(rows.map((r) => r.date))].sort();
    const [from, to] = [days[Math.floor(days.length / 3)]!, days[Math.floor(days.length / 2)]!];
    const words = `${one.vehicleName.split(' ').at(-1)!} ${one.sponsorName.split(' ')[0]!}`;
    const cases: [Record<string, string>, (r: CashFlowRow) => boolean][] = [
      [{ vehicleId: one.vehicleId }, (r) => r.vehicleId === one.vehicleId],
      [{ investmentId: one.investmentId! }, (r) => r.investmentId === one.investmentId],
      [{ sponsorFundId: one.sponsorFundId! }, (r) => r.sponsorFundId === one.sponsorFundId],
      [{ sponsorId: one.sponsorId }, (r) => r.sponsorId === one.sponsorId],
      [{ flowType: 'flow_type.interest' }, (r) => r.flowType === 'flow_type.interest'],
      [{ from }, (r) => r.date >= from],
      [{ to }, (r) => r.date <= to],
      [
        { from, to, sponsorId: one.sponsorId },
        (r) => r.date >= from && r.date <= to && r.sponsorId === one.sponsorId,
      ],
      [
        { q: words.toUpperCase() },
        (r) => {
          const names = [r.vehicleName, r.sponsorName, r.sponsorFundName, r.companyName]
            .join(' ')
            .toLowerCase();
          return words
            .toLowerCase()
            .split(' ')
            .every((word) => names.includes(word));
        },
      ],
      [{ q: 'no such name anywhere' }, () => false],
      [{ vehicleId: randomUUID() }, () => false],
    ];
    for (const [filters, belongs] of cases) {
      const found = await every(filters, 'deal.three', '50');
      const wanted = rows.filter(belongs);
      expect(found.rows, JSON.stringify(filters)).toEqual(wanted);
      expect(found.totals, JSON.stringify(filters)).toMatchObject(addedUp(wanted));
    }
  });

  it('adds up each type of payment, paid out and received apart', async () => {
    const { rows, totals } = await every({}, 'deal.three');
    const types = [...new Set(rows.map((r) => r.flowType))];
    expect(totals.types.map((t) => t.flowType).sort()).toEqual(types.sort());
    for (const { flowType, count, paidOut, received } of totals.types) {
      const own = rows.filter((r) => r.flowType === flowType);
      expect(count).toBe(own.length);
      expect(
        D(received)
          .minus(D(paidOut))
          .eq(sum(own.map((r) => r.amount))),
      ).toBe(true);
      expect([paidOut, received]).toContain('0');
    }
  });

  it('comes to what each position, vehicle and sponsor and Home show, to the cent, on any day', async () => {
    const { rows } = await every({}, 'deal.three');
    const { items } = investmentPage.parse(await read('/investments?limit=200', 'deal.three'));
    const vehicles = vehicleList.parse(await read('/vehicles', 'deal.three')).items;
    for (const day of [undefined, '2024-12-31', '2022-06-30']) {
      const asOf = day ?? h.dataset.asOf;
      const on = `?asOf=${asOf}`;
      const same = async (
        filters: Record<string, string>,
        figures: { invested: string | null; distributions: string | null },
      ): Promise<void> => {
        const { totals } = await page({ ...filters, to: day }, 'deal.three');
        const at = `${JSON.stringify(filters)} by ${asOf}`;
        if (figures.invested === null) {
          expect(totals!.shown, at).toBeNull();
          return;
        }
        expect(totals!.shown, at).toMatchObject({
          asOf,
          paidIn: figures.invested,
          received: figures.distributions,
          stated: null,
          missing: 0,
        });
        // Every payment of the made-up book is on record, so what is listed is the figure itself.
        expect(explained(totals!, 'paidIn'), at).toBe(figures.invested);
        expect(explained(totals!, 'received'), at).toBe(figures.distributions);
      };
      const home = analyticsSummary.parse(await read(`/analytics/summary${on}`, 'deal.three'));
      await same({}, home.totals);
      for (const { id } of vehicles)
        await same(
          { vehicleId: id },
          vehicleDetail.parse(await read(`/vehicles/${id}${on}`, 'deal.three')).metrics,
        );
      for (const sponsorId of new Set(items.map((p) => p.sponsorId)))
        await same(
          { sponsorId },
          sponsorDetail.parse(await read(`/sponsors/${sponsorId}${on}`, 'deal.three')).metrics,
        );
      for (const p of items.filter((i) => i.entryDate <= asOf))
        await same(
          { investmentId: p.id },
          investmentDetail.parse(await read(`/investments/${p.id}${on}`, 'deal.three')),
        );
    }
    // The commitments of the made-up book have no investment: their payments are listed and counted apart.
    const unheld = rows.filter((r) => r.investmentId === null);
    expect(unheld.length).toBeGreaterThan(0);
    const { totals } = await page({}, 'deal.three');
    expect(totals!.apart).toEqual([{ why: 'no_investment', ...addedUp(unheld) }]);
  });

  it('says nothing of the figures when the list is narrowed by what no page shows a figure of', async () => {
    for (const filters of [
      { flowType: 'flow_type.contribution' },
      { from: '2023-01-01' },
      { q: 'sample' },
    ])
      expect((await page(filters)).totals!.shown).toBeNull();
  });

  it('keeps a walled position, and what was paid for it, from whoever may not see it (SEC-5.3)', async () => {
    const inside = await every({}, 'deal.three');
    const outside = await every({}, 'viewer.one');
    const hidden = inside.rows.filter((r) => r.investmentId === walled());
    expect(hidden.length).toBeGreaterThan(0);
    expect(outside.rows).toEqual(
      inside.rows
        .filter((r) => r.investmentId !== walled())
        // Where a payment came from stands on the rows of a file, which a viewer does not read.
        .map((r) => expect.objectContaining({ id: r.id, amount: r.amount }) as CashFlowRow),
    );
    expect(outside.totals).toMatchObject(addedUp(outside.rows));
    for (const filters of [{ investmentId: walled() }, { vehicleId: hidden[0]!.vehicleId }]) {
      const { rows, totals } = await every(filters, 'viewer.one');
      expect(rows.map((r) => r.investmentId)).not.toContain(walled());
      expect(totals).toMatchObject(addedUp(rows));
    }
  });

  it('refuses a cursor or a filter that is not one', async () => {
    for (const bad of ['cursor=abc', 'from=2025-02-30', 'vehicleId=7', 'limit=0', 'other=1'])
      await read(`/cash-flows?${bad}`, 'ops.one', 400);
    await h.http().get('/api/v1/cash-flows').expect(401);
  });
});

/*
 * One book with every way docs/08 section 18 knows payments by, as of 2025-06-30 (in millions):
 *
 *   Sample Beach Co-Invest I
 *     LB-001  every payment on record   10.0 in (4.0 before the day it was entered), 0.1 fee, 2.0 back
 *     LB-002  totals only                8.0 in, 1.0 back
 *     LB-003  totals, then payments      6.0 in; 0.5 in and 0.3 back since
 *     LB-004  totals past the payments   5.0 in, of which 2.0 is on record
 *   Sample Beach Co-Invest II
 *     LB-005  a value alone              payments missing
 *     LB-006  received not stated        4.0 in
 *   Trial Beach Primary Program
 *     a pooled commitment by statement   31.5 called, 9.25 back; 1.5 called since
 *     a client's own commitment          5.0 and 3.0 paid
 */
const ONE = 'Sample Beach Co-Invest I';
const TWO = 'Sample Beach Co-Invest II';
const PROGRAM = 'Trial Beach Primary Program';
const GROWTH = 'Example Growth Partners';
const FUND = 'Example Growth Partners IV';
const CLIENT_FUND = 'Sample Harvest Fund II';
const PENSION = 'Example Pension Plan';
const Q1 = '2025-03-31';
const IN = 'flow_type.contribution';
const BACK = 'flow_type.distribution';

const holding = (values: GivenRow['values']): GivenRow => ({
  kind: 'holding',
  values: { dealType: 'deal_type.co_invest_equity', sponsor: GROWTH, asOf: Q1, ...values },
});
const paid = (values: GivenRow['values']): GivenRow => ({ kind: 'cash_flow', values });
const statedBook: readonly GivenRow[] = [
  { kind: 'vehicle', values: { vehicle: ONE, vehicleType: 'vehicle_type.co_invest' } },
  { kind: 'vehicle', values: { vehicle: TWO, vehicleType: 'vehicle_type.co_invest' } },
  { kind: 'vehicle', values: { vehicle: PROGRAM, vehicleType: 'vehicle_type.primary_program' } },
  holding({
    investmentNumber: 'LB-001',
    company: 'Trial Alder Holdings',
    vehicle: ONE,
    entryDate: '2023-04-01',
    value: '14400000.00',
  }),
  paid({ investmentNumber: 'LB-001', flowType: IN, date: '2023-03-20', amount: '4000000.00' }),
  paid({ investmentNumber: 'LB-001', flowType: IN, date: '2023-04-01', amount: '6000000.00' }),
  paid({
    investmentNumber: 'LB-001',
    flowType: 'flow_type.fee',
    date: '2023-04-01',
    amount: '100000.00',
    note: 'The fee of the closing.',
  }),
  paid({ investmentNumber: 'LB-001', flowType: BACK, date: '2024-05-01', amount: '2000000.00' }),
  holding({
    investmentNumber: 'LB-002',
    company: 'Trial Birch Clinics',
    vehicle: ONE,
    entryDate: '2022-11-02',
    paidIn: '8000000.00',
    distributions: '1000000.00',
    value: '9000000.00',
  }),
  holding({
    investmentNumber: 'LB-003',
    company: 'Trial Cedar Logistics',
    vehicle: ONE,
    entryDate: '2023-01-15',
    paidIn: '6000000.00',
    distributions: '0.00',
    value: '7000000.00',
  }),
  paid({ investmentNumber: 'LB-003', flowType: IN, date: '2025-05-15', amount: '500000.00' }),
  paid({ investmentNumber: 'LB-003', flowType: BACK, date: '2025-06-10', amount: '300000.00' }),
  holding({
    investmentNumber: 'LB-004',
    company: 'Trial Dune Foods',
    vehicle: ONE,
    entryDate: '2023-06-01',
    paidIn: '5000000.00',
    distributions: '0.00',
    value: '5500000.00',
  }),
  paid({ investmentNumber: 'LB-004', flowType: IN, date: '2023-06-01', amount: '2000000.00' }),
  holding({
    investmentNumber: 'LB-005',
    company: 'Trial Elm Software',
    vehicle: TWO,
    value: '3000000.00',
  }),
  holding({
    investmentNumber: 'LB-006',
    company: 'Trial Fern Care',
    vehicle: TWO,
    entryDate: '2023-06-01',
    paidIn: '4000000.00',
    value: '5000000.00',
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
      unfunded: '8500000.00',
      value: '36800000.00',
    },
  },
  paid({ vehicle: PROGRAM, fund: FUND, flowType: IN, date: '2025-05-20', amount: '1500000.00' }),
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
];

describe('the ledger over a book with stated totals', () => {
  let h: Harness;
  const read = reader(() => h);
  const { page, every } = ledgerOf(read);
  /** Every vehicle by its name. */
  const vehicles = new Map<string, string>();
  const book = () => bookAs(h, 'ops.one');
  beforeAll(async () => {
    h = await startHarness({ emptyBook: true, bookReader: rowsReader });
    await takeAndApprove(book(), statedBook);
    for (const { id, name } of vehicleList.parse(await read('/vehicles')).items)
      vehicles.set(name, id);
  }, 120_000);
  afterAll(async () => {
    await h.close();
  });
  const totalsOf = async (
    filters: Record<string, string | undefined>,
    who?: string,
  ): Promise<CashFlowTotals> => (await page(filters, who)).totals!;

  it('says by how much the stated totals go past the payments listed, and comes to the figures shown', async () => {
    const totals = await totalsOf({ vehicleId: vehicles.get(ONE) });
    expect(totals).toMatchObject({
      count: 7,
      paidIn: '12500000',
      received: '2300000',
      feesAndExpenses: '100000',
      paidOut: '12600000',
      net: '-10300000',
      apart: [],
      shown: {
        investments: 4,
        paidIn: '29500000',
        received: '3300000',
        stated: { investments: 3, paidIn: '17000000', received: '1000000' },
        missing: 0,
      },
    });
    const { metrics } = vehicleDetail.parse(await read(`/vehicles/${vehicles.get(ONE)!}`));
    expect([explained(totals, 'paidIn'), explained(totals, 'received')]).toEqual([
      metrics.invested,
      metrics.distributions,
    ]);
    expect(totals.shown).toMatchObject({
      paidIn: metrics.invested,
      received: metrics.distributions,
    });
  });

  it('gives no figure where a page gives none: a payment missing, or never said to be received', async () => {
    const { metrics } = vehicleDetail.parse(await read(`/vehicles/${vehicles.get(TWO)!}`));
    expect([metrics.invested, metrics.distributions]).toEqual([null, null]);
    expect((await totalsOf({ vehicleId: vehicles.get(TWO) })).shown).toMatchObject({
      investments: 2,
      paidIn: null,
      received: null,
      stated: { investments: 1, paidIn: '4000000', received: null },
      missing: 1,
    });
    const home = analyticsSummary.parse(await read('/analytics/summary'));
    expect((await totalsOf({})).shown).toMatchObject({
      paidIn: home.totals.invested,
      received: home.totals.distributions,
      missing: 1,
    });
  });

  it('counts a payment of a fund commitment in the position that carries it', async () => {
    const { items } = investmentPage.parse(await read('/investments?limit=200'));
    const position = items.find((p) => p.sponsorFundName === FUND)!;
    const { rows, totals } = await every({ investmentId: position.id });
    expect(rows).toMatchObject([
      {
        amount: '-1500000',
        sponsorFundName: FUND,
        companyName: null,
        investmentNumber: position.investmentNumber,
      },
    ]);
    const detail = investmentDetail.parse(await read(`/investments/${position.id}`));
    expect(totals.shown).toMatchObject({
      paidIn: detail.invested,
      received: detail.distributions,
    });
    expect(detail.invested).toBe('33000000');
  });

  it("lists what was paid for a client's own commitment apart, for whoever reads the client (SEC-5.2)", async () => {
    const all = await every({ vehicleId: vehicles.get(PROGRAM) });
    const own = all.rows.filter((r) => r.clientName !== null);
    expect(own.map((r) => [r.clientName, r.sponsorFundName, r.amount, r.investmentId])).toEqual([
      [PENSION, CLIENT_FUND, '-3000000', null],
      [PENSION, CLIENT_FUND, '-5000000', null],
    ]);
    expect(all.totals.apart).toEqual([{ why: 'client_account', ...addedUp(own) }]);
    const viewer = await every({ vehicleId: vehicles.get(PROGRAM) }, 'viewer.one');
    expect(viewer.rows.map((r) => r.clientName)).toEqual([null]);
    expect(viewer.totals).toMatchObject({ count: 1, paidIn: '1500000', apart: [] });
    expect(viewer.totals.shown).toEqual(all.totals.shown);
  });

  it('writes down that a list with a payment for a client was read (SEC-11.1)', async () => {
    const reads = async (request: string): Promise<number> => {
      const [row] = await h.runtime.db.query<{ n: number }>(
        "select count(*)::int as n from audit.event where action = 'commitment.read' and request_id = $1",
        [request],
      );
      return row!.n;
    };
    const list = (request: string, filters: string) =>
      h
        .http()
        .get(`/api/v1/cash-flows?${filters}`)
        .set('authorization', h.as('ops.one'))
        .set('x-request-id', request)
        .expect(200);
    await list('req-ledger-client', `vehicleId=${vehicles.get(PROGRAM)!}`);
    await list('req-ledger-none', `vehicleId=${vehicles.get(ONE)!}`);
    expect([await reads('req-ledger-client'), await reads('req-ledger-none')]).toEqual([1, 0]);
  });

  it('counts apart what no figure of the day counts yet', async () => {
    // By 2023-03-25 the first payment of LB-001 was made and nobody had entered it: no page has it.
    const early = await totalsOf({ vehicleId: vehicles.get(ONE), to: '2023-03-25' });
    expect(early).toMatchObject({
      paidIn: '4000000',
      apart: [{ why: 'after_the_day', count: 1, paidIn: '4000000' }],
    });
    expect(early.shown).toMatchObject({ asOf: '2023-03-25', investments: 2 });
    // One dated after today, as a notice settled before its due date books it.
    const { items } = investmentPage.parse(await read('/investments?limit=200'));
    const { id } = items.find((p) => p.investmentNumber === 'LB-001')!;
    const flowId = randomUUID();
    await h.runtime.db.query(
      `insert into mon.cash_flow (id, investment_id, flow_date, flow_type, amount, status)
       values ($1, $2, '2025-07-15', $3, -250000, 'record_status.approved')`,
      [flowId, id, IN],
    );
    const { rows, totals } = await every({ investmentId: id });
    expect(rows[0]).toMatchObject({ id: flowId, date: '2025-07-15', source: null });
    expect(totals.apart).toMatchObject([
      { why: 'after_the_day', count: 1, paidIn: '250000', net: '-250000' },
    ]);
    expect(explained(totals, 'paidIn')).toBe('10000000');
    expect(totals.shown).toMatchObject({ paidIn: '10000000', received: '2000000' });
    await h.runtime.db.query(
      "update mon.cash_flow set status = 'record_status.superseded' where id = $1",
      [flowId],
    );
  });

  it('says where each payment came from, and takes one out by the form that corrects it', async () => {
    const filters = { vehicleId: vehicles.get(ONE) };
    const before = await every(filters);
    const fee = before.rows.find((r) => r.flowType === 'flow_type.fee')!;
    expect(fee).toMatchObject({ note: 'The fee of the closing.' });
    expect(fee.source).toMatch(/^holdings\.xlsx, row \d+ of Sheet 1$/);
    const values = { date: fee.date, investmentNumber: fee.investmentNumber };
    await book().enter({
      kind: 'cash_flow',
      recordId: fee.id,
      values: { ...values, flowType: fee.flowType, amount: '120000.00' },
      reason: 'The fee note says 120,000.',
    });
    const corrected = (await every(filters)).rows.find((r) => r.id === fee.id)!;
    expect(corrected).toMatchObject({ amount: '-120000' });
    expect(corrected.source).toMatch(/^Entered in the /);
    await book().enter({
      kind: 'cash_flow',
      recordId: fee.id,
      values: { ...values, flowType: fee.flowType, amount: '0' },
      reason: 'It was paid by the sponsor, not by us.',
    });
    const after = await every(filters);
    expect(after.rows.map((r) => r.id)).toEqual(
      before.rows.map((r) => r.id).filter((id) => id !== fee.id),
    );
    expect(after.totals).toMatchObject({ count: 6, feesAndExpenses: '0', net: '-10200000' });
    expect((await eventsOf(h, fee.id)).map((e) => [e.action, e.reason])).toEqual([
      ['cash_flow.create', 'taken in from holdings.xlsx'],
      ['cash_flow.update', 'The fee note says 120,000.'],
      ['cash_flow.supersede', 'It was paid by the sponsor, not by us.'],
    ]);
  });
});
