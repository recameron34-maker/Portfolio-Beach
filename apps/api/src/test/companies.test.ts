import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { D } from '@pb/calc';
import {
  analyticsSummary,
  companyDetail,
  companyList,
  documentPage,
  investmentDetail,
  investmentPage,
  opportunityDetail,
  watchlist,
} from '@pb/contracts';
import type { CompanyDetail, CompanyList, CompanyRow } from '@pb/contracts';
import {
  CLIENT,
  CLIENT_FUND,
  CO_INVEST,
  CO_INVEST_TWO,
  FUND_FOUR,
  PROGRAM,
  bookAs,
  eventsOf,
  rowsReader,
  takeAndApprove,
} from './book-kit.js';
import type { BookAs, GivenRow } from './book-kit.js';
import { startHarness } from './harness.js';
import type { Harness } from './harness.js';

/*
 * Companies across our vehicles and the funds that hold them (decision 0041, D27; docs/08 rule
 * 27.3): what is held directly adds up to the NAV of Home with our positions in funds, and what
 * we have through funds is an estimate that is in no NAV.
 */

const FUND_POSITION = 'deal_type.primary_fund';

const reader =
  (h: () => Harness) =>
  async (path: string, who = 'ops.one', status = 200): Promise<unknown> =>
    (await h().http().get(`/api/v1${path}`).set('authorization', h().as(who)).expect(status)).body;

const total = (values: readonly (string | null)[]): string =>
  values.reduce((sum, value) => sum.plus(D(value ?? '0')), D('0')).toString();

describe('companies over the made-up book', () => {
  let h: Harness;
  const read = reader(() => h);
  const list = async (who = 'deal.three', on = ''): Promise<CompanyList> =>
    companyList.parse(await read(`/companies${on}`, who));
  const detail = async (id: string, who = 'deal.three', on = ''): Promise<CompanyDetail> =>
    companyDetail.parse(await read(`/companies/${id}${on}`, who));
  const positions = async (who = 'deal.three', on = '?limit=200') =>
    investmentPage.parse(await read(`/investments${on}`, who)).items;
  const walled = () =>
    h.dataset.investments.find((i) => i.id === h.dataset.scenarios.walled_deal![0]!)!;
  beforeAll(async () => {
    h = await startHarness();
  });
  afterAll(async () => {
    await h.close();
  });

  it.each(['deal.three', 'viewer.one', 'ir.one'])(
    'adds up to the NAV of Home with our positions in funds, for %s',
    async (who) => {
      for (const asOf of ['2025-06-30', '2024-12-31', '2023-06-30']) {
        const { items, totals } = await list(who, `?asOf=${asOf}`);
        const home = analyticsSummary.parse(await read(`/analytics/summary?asOf=${asOf}`, who));
        const held = await positions(who, `?asOf=${asOf}&limit=200`);
        // Home gives no NAV while a position it holds has no value: then this is of the others.
        const open = held.filter((p) => p.isActive && p.nav === null).length;
        expect(totals.withoutValue, asOf).toBe(open);
        expect(home.totals.nav, asOf).toBe(open === 0 ? totals.nav : null);
        const inFunds = held.filter((p) => p.dealType === FUND_POSITION);
        expect(
          total([...items.map((c) => c.direct.value), ...inFunds.map((p) => p.nav)]),
          asOf,
        ).toBe(D(totals.nav ?? '0').toString());
        expect(totals.inFunds, asOf).toEqual({
          positions: inFunds.filter((p) => p.isActive).length,
          value: inFunds.some((p) => p.nav !== null) ? total(inFunds.map((p) => p.nav)) : null,
        });
        expect(totals.direct.value ?? '0').toBe(total(items.map((c) => c.direct.value)));
        expect(totals.direct.cost ?? '0').toBe(total(items.map((c) => c.direct.cost)));
        // Each share is rounded to ten places by itself.
        const shares = D(total(items.map((c) => c.direct.share)));
        expect(
          shares
            .minus(D(totals.direct.share ?? '0'))
            .abs()
            .lt('0.00000001'),
        ).toBe(true);
      }
    },
  );

  it('gives each company one row, with every position the reader may see counted in one of them', async () => {
    const { items } = await list();
    const held = await positions();
    expect(new Set(items.map((c) => c.id)).size).toBe(items.length);
    for (const company of items) {
      const own = held.filter((p) => p.companyName === company.name);
      const active = own.filter((p) => p.isActive);
      expect(company.direct, company.name).toMatchObject({
        held: active.length,
        sold: own.length - active.length,
        withoutValue: active.filter((p) => p.nav === null).length,
        vehicles: [...new Set(own.map((p) => p.vehicleName))]
          .sort()
          .map((name) => ({ name, holds: active.some((p) => p.vehicleName === name) })),
      });
    }
    const named = new Set(items.map((c) => c.name));
    for (const p of held) if (p.dealType !== FUND_POSITION) expect(named).toContain(p.companyName);
    const values = items.map((c) => c.direct.value);
    expect(values).toEqual(
      [...values].sort((a, b) =>
        a === null || b === null ? Number(a === null) - Number(b === null) : D(b).cmp(D(a)),
      ),
    );
  });

  it('says of a company what the watchlist says of the positions in it', async () => {
    const { items } = await list();
    const watched = watchlist.parse(await read('/monitoring/watchlist', 'deal.three'));
    expect(watched.items.length).toBeGreaterThan(0);
    for (const company of items) {
      const flags = watched.items
        .filter((p) => p.companyName === company.name)
        .flatMap((p) => p.flags);
      expect(company.flags, company.name).toEqual({
        bad: flags.filter((f) => f.severity === 'bad').length,
        watch: flags.filter((f) => f.severity === 'watch').length,
      });
    }
    const flagged = items.find((c) => c.flags.bad > 0)!;
    expect((await detail(flagged.id)).positions.flatMap((p) => p.flags)).toEqual(
      watched.items.filter((p) => p.companyName === flagged.name).flatMap((p) => p.flags),
    );
  });

  it('opens a company with the figures its positions show themselves', async () => {
    const { items } = await list();
    for (const company of items.filter((c) => c.direct.held > 0).slice(0, 6)) {
      const page = await detail(company.id);
      expect(page).toMatchObject(company);
      expect(page.positions.map((p) => p.companyName)).toEqual(
        page.positions.map(() => company.name),
      );
      const [first] = page.positions;
      const own = investmentDetail.parse(await read(`/investments/${first!.id}`, 'deal.three'));
      expect(first).toMatchObject({
        nav: own.nav,
        cost: own.stillAtCost?.amount,
        grossMoic: own.grossMoic,
        grossIrr: own.grossIrr,
      });
      if (page.positions.length > 1) continue;
      expect(page.figures).toEqual(own.operating);
      expect(page.quarters[0] ?? null).toEqual(
        own.operating === null
          ? null
          : expect.objectContaining({
              periodEnd: own.operating.periodEnd,
              revenueLtm: own.operating.revenueLtm,
              ebitdaYoy: own.operating.ebitdaYoy,
            }),
      );
      expect(page.metrics).toMatchObject({ nav: own.nav, tvpi: own.grossMoic });
      const last = page.values.at(-1)!;
      const then = await read(`/investments/${first!.id}?asOf=${last.periodEnd}`, 'deal.three');
      expect(last.value).toBe(investmentDetail.parse(then).nav);
    }
  });

  it('keeps a company held past a wall alone from whoever is outside it, in every sum (SEC-5.3)', async () => {
    const hidden = walled();
    const company = h.dataset.portfolioCompanies.find((c) => c.id === hidden.portfolioCompanyId)!;
    // The one position in it is behind the wall.
    expect(
      h.dataset.investments.filter((i) => i.portfolioCompanyId === company.id).map((i) => i.id),
    ).toEqual([hidden.id]);
    const inside = await list('deal.three');
    const outside = await list('viewer.one');
    const row = inside.items.find((c) => c.id === company.id)!;
    expect(outside.items.map((c) => c.id)).toEqual(
      inside.items.map((c) => c.id).filter((id) => id !== company.id),
    );
    expect(JSON.stringify(outside)).not.toContain(company.name);
    expect(outside.totals.direct.value).toBe(
      D(inside.totals.direct.value!).minus(D(row.direct.value!)).toString(),
    );
    expect(outside.totals.direct.companies).toBe(inside.totals.direct.companies - 1);
    // No fund is said to hold it either, and no count of holdings tells of it.
    const through = (rows: readonly CompanyRow[]): number =>
      rows.reduce((n, c) => n + c.through.funds.length + c.through.otherFunds.length, 0);
    expect(through(outside.items)).toBe(through(inside.items.filter((c) => c.id !== company.id)));
    await read(`/companies/${company.id}`, 'viewer.one', 404);
    await read(`/companies/${company.id}`, 'deal.three');
  });

  it('knows no company that is not on record, and lists none that stands for a fund', async () => {
    await read(`/companies/${randomUUID()}`, 'ops.one', 404);
    await read('/companies/7', 'ops.one', 404);
    await read('/companies?asOf=2025-02-30', 'ops.one', 400);
    await h.http().get('/api/v1/companies').expect(401);
    // Before anything was bought there is no company, and nothing to take a share of.
    expect(await list('deal.three', '?asOf=2001-01-01')).toMatchObject({
      totals: { nav: null, direct: { companies: 0, value: null, share: null } },
    });
  });

  it('records who opened a company, and nothing for the list', async () => {
    const [company] = (await list()).items;
    const before = (await eventsOf(h, company!.id)).length;
    await detail(company!.id);
    await list();
    const events = await eventsOf(h, company!.id);
    expect(events.slice(before)).toMatchObject([
      { action: 'company.read', entity: 'core.portfolio_company' },
    ]);
  });

  it('finds the documents of a company: those of its positions and of the deals about it', async () => {
    await h
      .http()
      .post('/api/v1/documents/index')
      .set('authorization', h.as('ops.one'))
      .set('idempotency-key', randomUUID())
      .expect(200);
    const every = documentPage.parse(await read('/documents?limit=200', 'deal.three')).items;
    const { items } = await list();
    const about = (id: string): Set<string> =>
      new Set([
        ...h.dataset.investments.filter((i) => i.portfolioCompanyId === id).map((i) => i.id),
        ...(h.dataset.opportunities ?? [])
          .filter((o) => o.portfolioCompanyId === id)
          .map((o) => o.id),
      ]);
    let found = 0;
    for (const { id, name } of items) {
      const own = about(id);
      const documents = documentPage.parse(
        await read(`/documents?companyId=${id}&limit=200`, 'deal.three'),
      ).items;
      expect(documents.map((d) => d.id).sort(), name).toEqual(
        every
          .filter((d) => own.has(d.investmentId ?? '') || own.has(d.opportunityId ?? ''))
          .map((d) => d.id)
          .sort(),
      );
      found += documents.length;
    }
    expect(found).toBeGreaterThan(0);
  });
});

/*
 * A small book, as of 2025-06-30 (in millions). The fund of our primary program closed at 1,000
 * and we have committed 20 to it, so 2% of what it holds is ours:
 *
 *   Trial Cedar Holdings   ours 12.0 (cost 10.0); the fund's 150 (cost 100): 3.0 through it
 *   Trial Fern Logistics   ours 6.0 and 7.0 in two vehicles (cost 5.0 each)
 *   Trial Oak Group        the fund's alone, 40 with no cost: 0.8 through it
 *   Trial Elm Foods        a client's own fund holds it: nothing of ours
 *   Trial Moss Dairies     sold, and paid
 */
const GROWTH = 'Example Growth Partners';
const CEDAR = 'Trial Cedar Holdings';
const FERN = 'Trial Fern Logistics';
const OAK = 'Trial Oak Group';
const ELM = 'Trial Elm Foods';
const MOSS = 'Trial Moss Dairies';
const Q1 = '2025-03-31';
const INSIDER = randomUUID();

const holding = (values: GivenRow['values']): GivenRow => ({
  kind: 'holding',
  values: { dealType: 'deal_type.co_invest_equity', sponsor: GROWTH, asOf: Q1, ...values },
});
const quarter = (values: GivenRow['values']): GivenRow => ({ kind: 'quarter', values });
const inFund = (values: GivenRow['values']): GivenRow => ({
  kind: 'fund_holding',
  values: { fund: FUND_FOUR, sponsor: GROWTH, ...values },
});

const book: readonly GivenRow[] = [
  { kind: 'vehicle', values: { vehicle: CO_INVEST, vehicleType: 'vehicle_type.co_invest' } },
  { kind: 'vehicle', values: { vehicle: CO_INVEST_TWO, vehicleType: 'vehicle_type.co_invest' } },
  { kind: 'vehicle', values: { vehicle: PROGRAM, vehicleType: 'vehicle_type.primary_program' } },
  {
    kind: 'fund',
    values: { fund: FUND_FOUR, sponsor: GROWTH, sizeFinal: '1000000000.00', currency: 'USD' },
  },
  holding({
    investmentNumber: 'CB-001',
    company: CEDAR,
    vehicle: CO_INVEST,
    entryDate: '2022-05-31',
    cost: '10000000.00',
    value: '12000000.00',
  }),
  holding({
    investmentNumber: 'CB-002',
    company: FERN,
    vehicle: CO_INVEST,
    entryDate: '2023-09-29',
    cost: '5000000.00',
    value: '6000000.00',
  }),
  holding({
    investmentNumber: 'CB-003',
    company: FERN,
    vehicle: CO_INVEST_TWO,
    entryDate: '2023-09-29',
    cost: '5000000.00',
    value: '7000000.00',
  }),
  holding({
    investmentNumber: 'CB-004',
    company: MOSS,
    vehicle: CO_INVEST_TWO,
    entryDate: '2021-03-31',
    exitDate: '2024-11-15',
    paidIn: '4000000.00',
    distributions: '9000000.00',
    value: '0.00',
  }),
  {
    kind: 'commitment',
    values: {
      vehicle: PROGRAM,
      fund: FUND_FOUR,
      sponsor: GROWTH,
      committed: '20000000.00',
      commitmentDate: '2023-01-15',
    },
  },
  {
    kind: 'commitment',
    values: {
      vehicle: PROGRAM,
      fund: CLIENT_FUND,
      sponsor: 'Sample Harvest Partners',
      client: CLIENT,
      committed: '10000000.00',
      commitmentDate: '2023-02-28',
    },
  },
  {
    kind: 'statement',
    values: {
      vehicle: PROGRAM,
      fund: FUND_FOUR,
      asOf: Q1,
      paidIn: '8000000.00',
      distributions: '0.00',
      unfunded: '12000000.00',
      value: '9500000.00',
    },
  },
  inFund({ company: CEDAR, asOf: Q1, cost: '100000000.00', value: '150000000.00' }),
  inFund({ company: OAK, asOf: Q1, value: '40000000.00', sector: 'sector.software' }),
  {
    kind: 'fund_holding',
    values: {
      fund: CLIENT_FUND,
      sponsor: 'Sample Harvest Partners',
      company: ELM,
      asOf: Q1,
      value: '70000000.00',
    },
  },
  quarter({
    investmentNumber: 'CB-002',
    periodEnd: '2024-03-31',
    revenueLtm: '80000000.00',
    ebitdaLtm: '16000000.00',
  }),
  quarter({
    investmentNumber: 'CB-002',
    periodEnd: Q1,
    revenueLtm: '100000000.00',
    ebitdaLtm: '20000000.00',
    netDebt: '70000000.00',
  }),
  // The other vehicle was sent the same quarter with another EBITDA.
  quarter({
    investmentNumber: 'CB-003',
    periodEnd: Q1,
    revenueLtm: '100000000.00',
    ebitdaLtm: '25000000.00',
  }),
];

describe('companies over a small book', () => {
  let h: Harness;
  let ops: BookAs;
  const read = reader(() => h);
  const list = async (who = 'ops.one', on = ''): Promise<CompanyList> =>
    companyList.parse(await read(`/companies${on}`, who));
  const row = async (name: string, who?: string, on?: string): Promise<CompanyRow | undefined> =>
    (await list(who, on)).items.find((c) => c.name === name);
  const page = async (name: string, who = 'ops.one', on = ''): Promise<CompanyDetail> =>
    companyDetail.parse(await read(`/companies/${(await row(name, who, on))!.id}${on}`, who));

  /** A deal names its company in its own words until it closes. */
  const deal = async (name: string, receivedDate: string, companyName: string): Promise<string> => {
    const { sponsors } = await page(CEDAR);
    const { body } = await h
      .http()
      .post('/api/v1/opportunities')
      .set('authorization', h.as('deal.one'))
      .set('idempotency-key', randomUUID())
      .send({
        name,
        companyName,
        sponsorId: sponsors[0]!.id,
        dealType: 'deal_type.co_invest_equity',
        receivedDate,
      })
      .expect(201);
    return opportunityDetail.parse(body).id;
  };
  const linkTo = async (company: string, dealId: string): Promise<unknown> =>
    h.runtime.db.query('update deal.opportunity set portfolio_company_id = $1 where id = $2', [
      company,
      dealId,
    ]);
  /** Puts records behind a wall that only the insider is inside of. */
  const wallOff = async (
    name: string,
    entity: 'investment' | 'opportunity',
    ids: readonly string[],
  ): Promise<void> => {
    const { db } = h.runtime;
    const [wall] = await db.query<{ id: string }>(
      'insert into core.wall (name) values ($1) returning id',
      [name],
    );
    await db.query('insert into core.wall_member (wall_id, user_id) values ($1, $2)', [
      wall!.id,
      INSIDER,
    ]);
    for (const id of ids)
      await db.query(
        'insert into core.walled_record (wall_id, entity, entity_id) values ($1, $2, $3)',
        [wall!.id, entity, id],
      );
  };

  beforeAll(async () => {
    h = await startHarness({
      emptyBook: true,
      bookReader: rowsReader,
      extraUsers: () => [
        {
          id: INSIDER,
          externalId: 'ops.inside',
          displayName: 'Test inside',
          email: 'inside@portfolio-beach.example',
          roles: ['operations' as const],
          clientIds: [],
        },
      ],
    });
    ops = bookAs(h, 'ops.one');
    await takeAndApprove(ops, book);
  });
  afterAll(async () => {
    await h.close();
  });

  it('lists every company once, the largest value held first, with its share of the NAV', async () => {
    const { items, totals, currency } = await list();
    expect(currency).toBe('USD');
    expect(items.map((c) => [c.name, c.direct.value, c.through.value])).toEqual([
      [FERN, '13000000', null],
      [CEDAR, '12000000', '3000000'],
      [OAK, null, '800000'],
      [ELM, null, null],
      [MOSS, null, null],
    ]);
    // 13.0 and 12.0 held directly, and 9.5 for the position in the fund.
    expect(totals.nav).toBe('34500000');
    expect(totals.inFunds).toEqual({ positions: 1, value: '9500000' });
    expect(totals.direct).toMatchObject({
      companies: 2,
      value: '25000000',
      withoutValue: 0,
      cost: '20000000',
      withoutCost: 0,
    });
    expect(D(totals.direct.share!).toFixed(6)).toBe('0.724638');
    expect(D(items[0]!.direct.share!).toFixed(6)).toBe('0.376812');
  });

  it('gives our part of what a fund holds by our commitment over its final size, in no NAV', async () => {
    const { totals } = await list();
    expect(totals.through).toEqual({
      companies: 2,
      funds: 1,
      estimated: 2,
      holdings: 2,
      value: '3800000',
    });
    const { funds, direct } = await page(CEDAR);
    expect(direct).toMatchObject({ value: '12000000', cost: '10000000', held: 1, sold: 0 });
    expect((await row(CEDAR))?.through.funds).toMatchObject([{ name: FUND_FOUR }]);
    expect(funds).toMatchObject([
      {
        name: FUND_FOUR,
        sponsor: { name: GROWTH },
        asOf: Q1,
        cost: '100000000.00',
        value: '150000000.00',
        statedOn: Q1,
        finalSize: { amount: '1000000000.00', currency: 'USD' },
        ours: {
          committed: [{ amount: '20000000', currency: 'USD' }],
          share: '0.02',
          cost: '2000000',
          value: '3000000',
          reason: null,
        },
      },
    ]);
    // A company only a fund holds: no cost stated, so none of ours, and its sector from its record.
    expect(await page(OAK)).toMatchObject({
      sector: 'sector.software',
      sponsors: [{ name: GROWTH }],
      direct: { held: 0, sold: 0, vehicles: [], value: null, cost: null, share: null },
      positions: [],
      quarters: [],
      values: [],
      funds: [{ ours: { cost: null, value: '800000' } }],
    });
  });

  it("does not call a client's own account ours, nor say what it committed (SEC-5.2)", async () => {
    for (const who of ['ops.one', 'viewer.one', 'ir.one']) {
      const elm = await page(ELM, who);
      expect(elm.through).toMatchObject({
        funds: [],
        estimated: 0,
        value: null,
        otherFunds: [{ name: CLIENT_FUND }],
      });
      expect(elm.funds).toMatchObject([
        {
          value: '70000000.00',
          ours: { committed: [], share: null, value: null, reason: 'no_commitment' },
        },
      ]);
      expect(JSON.stringify(elm)).not.toContain('10000000');
      expect(JSON.stringify(elm)).not.toContain(CLIENT);
    }
  });

  it('adds up one company in two vehicles, and shows a quarter that differs once for each', async () => {
    const fern = await page(FERN);
    expect(fern.direct).toMatchObject({
      held: 2,
      vehicles: [
        { name: CO_INVEST, holds: true },
        { name: CO_INVEST_TWO, holds: true },
      ],
      value: '13000000',
      cost: '10000000',
    });
    // Nobody stated what was paid in, so there is no multiple; the cost held is no such figure.
    expect(fern.metrics).toMatchObject({ nav: '13000000', invested: null, tvpi: null });
    // CB-003 is the larger, so its word on the quarter counts first; it has no year before to grow from.
    expect(fern.figures).toMatchObject({
      periodEnd: Q1,
      ebitdaLtm: '25000000.00',
      netDebtToEbitda: null,
    });
    expect(
      fern.quarters.map((q) => [
        q.periodEnd,
        q.investment.investmentNumber,
        q.ebitdaLtm,
        q.ebitdaYoy,
      ]),
    ).toEqual([
      [Q1, 'CB-003', '25000000.00', null],
      [Q1, 'CB-002', '20000000.00', '0.25'],
      ['2024-03-31', 'CB-002', '16000000.00', null],
    ]);
  });

  it('keeps a company that was sold, with nothing held and nothing in a sum', async () => {
    const moss = await page(MOSS);
    expect(moss.direct).toMatchObject({
      held: 0,
      sold: 1,
      vehicles: [{ name: CO_INVEST_TWO, holds: false }],
      value: null,
      cost: null,
    });
    expect(moss.positions).toMatchObject([{ isActive: false, cost: '0', flags: [] }]);
    // On a day it was still held it is a company like any other.
    expect((await row(MOSS, 'ops.one', '?asOf=2024-06-30'))?.direct).toMatchObject({
      held: 1,
      sold: 0,
    });
  });

  it('leaves the part open with its reason while an input is missing, and never takes the nearest', async () => {
    const reasonOf = async (on = ''): Promise<string | null> => {
      const [fund] = (await page(CEDAR, 'ops.one', on)).funds;
      return fund!.ours.reason;
    };
    // Before the fund's first report there is a link and no figure.
    expect(await reasonOf('?asOf=2024-12-31')).toBe('not_stated');
    expect((await list('ops.one', '?asOf=2024-12-31')).totals.through).toMatchObject({
      companies: 2,
      estimated: 0,
      value: null,
    });
    // Before we committed, the fund is another's.
    expect(await reasonOf('?asOf=2023-01-14')).toBe('no_commitment');
    // A later report that leaves the company out takes its older figure out of force.
    await takeAndApprove(ops, [inFund({ company: OAK, asOf: '2025-06-30', value: '41000000.00' })]);
    expect(await reasonOf()).toBe('no_longer_stated');
    const { totals } = await list();
    expect(totals.through).toMatchObject({ holdings: 2, estimated: 1, value: '820000' });
  });

  it('follows the cost that is left when a part was sold', async () => {
    const [cedar] = (await page(CEDAR)).positions;
    await ops.sell({
      investmentId: cedar!.id,
      sort: 'part',
      values: {
        soldOn: '2025-05-15',
        shareSold: '0.25',
        costSold: '2500000.00',
        received: '3500000.00',
        receivedOn: '2025-05-15',
        valueLeft: '9000000.00',
      },
    });
    expect((await row(CEDAR))?.direct).toMatchObject({ value: '9000000', cost: '7500000' });
  });

  it('opens a company nobody holds, with the deals about it, for whoever may know of them', async () => {
    const BIRCH = 'Trial Birch Foods';
    const { db } = h.runtime;
    await takeAndApprove(ops, [{ kind: 'company', values: { company: BIRCH } }]);
    const [company] = await db.query<{ id: string }>(
      'select id from core.portfolio_company where name = $1',
      [BIRCH],
    );
    const open = async (who = 'ops.one', status = 200): Promise<unknown> =>
      read(`/companies/${company!.id}`, who, status);
    expect(companyDetail.parse(await open())).toMatchObject({
      name: BIRCH,
      direct: { held: 0, sold: 0, value: null },
      through: { funds: [], otherFunds: [] },
      positions: [],
      funds: [],
      deals: [],
      values: [],
    });
    expect(await row(BIRCH)).toBeUndefined();

    await deal('Project Linden', '2025-05-02', 'trial birch  foods');
    const larch = await deal('Project Larch', '2025-06-02', BIRCH);
    await deal('Project Alder', '2025-06-03', 'Trial Birch Bakeries');
    expect(companyDetail.parse(await open()).deals).toMatchObject([
      { name: 'Project Larch', stage: 'Sourced', receivedDate: '2025-06-02' },
      { name: 'Project Linden', receivedDate: '2025-05-02' },
    ]);

    await wallOff('Project Tern', 'opportunity', [larch]);
    expect(companyDetail.parse(await open()).deals.map((d) => d.name)).toEqual(['Project Linden']);
    // All that is known of the company is behind the wall: outside it there is no such company.
    await linkTo(company!.id, larch);
    await open('ops.one', 404);
    expect(companyDetail.parse(await open('ops.inside')).deals).toHaveLength(2);
  });

  it('counts for each reader only the positions they may see, in a company two vehicles hold (SEC-5.3)', async () => {
    const hidden = (await page(FERN)).positions.find((p) => p.investmentNumber === 'CB-003')!;
    await wallOff('Project Shoal', 'investment', [hidden.id]);
    expect((await row(FERN, 'ops.inside'))?.direct).toMatchObject({ held: 2, value: '13000000' });
    const outside = await page(FERN);
    expect(outside.direct).toMatchObject({
      held: 1,
      value: '6000000',
      cost: '5000000',
      vehicles: [{ name: CO_INVEST }],
    });
    expect(outside.quarters.map((q) => q.investment.investmentNumber)).toEqual([
      'CB-002',
      'CB-002',
    ]);
    const said = JSON.stringify([outside, await list()]);
    for (const told of ['CB-003', '"7000000"', '"13000000"', '"25000000.00"'])
      expect(said).not.toContain(told);
    const [inside, out] = [await list('ops.inside'), await list()];
    expect(D(inside.totals.nav!).minus(D(out.totals.nav!)).toString()).toBe('7000000');
  });

  // Its page says "No position you can see": that we have none would be untrue here.
  it('shows of a company known through a deal in the open that deal alone, its positions past a wall (SEC-5.3)', async () => {
    const { id, positions } = await page(FERN, 'ops.inside');
    await wallOff(
      'Project Dune',
      'investment',
      positions.map((p) => p.id),
    );
    await read(`/companies/${id}`, 'ops.one', 404);
    await linkTo(id, await deal('Project Rowan', '2025-06-04', FERN));
    const outside = companyDetail.parse(await read(`/companies/${id}`, 'ops.one'));
    expect(outside).toMatchObject({
      direct: { held: 0, sold: 0, value: null, cost: null, vehicles: [] },
      positions: [],
      quarters: [],
      values: [],
      deals: [{ name: 'Project Rowan' }],
    });
    for (const { investmentNumber } of positions)
      expect(JSON.stringify(outside)).not.toContain(investmentNumber);
    expect(await row(FERN)).toBeUndefined();
    expect((await page(FERN, 'ops.inside')).direct).toMatchObject({ held: 2, value: '13000000' });
  });
});
